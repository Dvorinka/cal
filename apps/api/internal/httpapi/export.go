package httpapi

// Export/restore plus the subscribable ICS feed of the user's own entries.
// The ICS feed is authenticated by a read-only token, so the URL can live in a
// calendar app without exposing full API access.

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"cal/apps/api/internal/ical"
	"cal/apps/api/internal/store"

	"github.com/gin-gonic/gin"
)

const (
	exportManifestName = "cal-export.json"
	// Uploads cap at 20 MB each; a zip export of a heavy account is still
	// bounded well under this.
	maxRestoreBytes = 512 << 20
)

// export sends the user's backup as JSON, or with ?format=zip as an archive
// that also carries every upload binary under files/<stored-name>.
func (s *Server) export(c *gin.Context) {
	user := currentUser(c)
	payload, err := s.store.Backup(c.Request.Context(), user.ID)
	if err != nil {
		log.Printf("export: %v", err)
		c.String(http.StatusInternalServerError, "failed to export")
		return
	}
	payload.User = &user
	if c.Query("format") != "zip" {
		c.Header("Content-Disposition", `attachment; filename="cal-export.json"`)
		c.JSON(http.StatusOK, payload)
		return
	}
	// A row whose binary is missing on disk stays in the manifest (restore
	// counts it as skipped) but gets no archive member.
	c.Header("Content-Disposition", `attachment; filename="cal-export.zip"`)
	c.Header("Content-Type", "application/zip")
	zw := zip.NewWriter(c.Writer)
	defer func() { _ = zw.Close() }()
	manifest, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return
	}
	if w, err := zw.Create(exportManifestName); err == nil {
		_, _ = w.Write(manifest)
	}
	dir := filepath.Join(s.dataDir, "uploads", user.ID)
	for _, f := range payload.Files {
		if !reSafeName.MatchString(f.Name) {
			continue
		}
		src, err := os.Open(filepath.Join(dir, f.Name))
		if err != nil {
			continue
		}
		if w, err := zw.Create("files/" + f.Name); err == nil {
			_, _ = io.Copy(w, src)
		}
		_ = src.Close()
	}
}

// restoreJSON accepts an export, plain JSON or zip, and merges it. ?dry=1
// reports what would be merged without writing anything.
func (s *Server) restoreJSON(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxRestoreBytes)
	// Spool to a temp file — zip needs io.ReaderAt anyway, and big archives
	// shouldn't sit in RAM. Lives only for this request.
	tmp, err := os.CreateTemp("", "cal-restore-*")
	if err != nil {
		c.String(http.StatusInternalServerError, "restore failed")
		return
	}
	defer func() { _ = tmp.Close(); _ = os.Remove(tmp.Name()) }()
	size, err := io.Copy(tmp, c.Request.Body)
	if err != nil {
		c.String(http.StatusRequestEntityTooLarge, "file too large")
		return
	}
	body, binaries, ok := parseExportPayload(tmp, size)
	if !ok {
		c.String(http.StatusBadRequest, "expected a Cal export file")
		return
	}
	userID := currentUser(c).ID
	ctx := c.Request.Context()
	if c.Query("dry") == "1" {
		counts, err := s.store.RestorePreview(ctx, userID, body)
		if err != nil {
			c.String(http.StatusInternalServerError, "preview failed")
			return
		}
		out := gin.H{"dryRun": true}
		for key, count := range counts {
			out[key] = count
		}
		c.JSON(http.StatusOK, out)
		return
	}
	// Files need their binary in the archive and a free disk name; manifest
	// rows without one are skipped, never restored dangling.
	total := len(body.Files)
	body.Files = s.writeRestoredFiles(ctx, userID, body.Files, binaries)
	counts, err := s.store.Restore(ctx, userID, body)
	if err != nil {
		log.Printf("restore: %v", err)
		c.String(http.StatusInternalServerError, "restore failed")
		return
	}
	out := gin.H{"filesSkipped": total - counts["files"]}
	for key, count := range counts {
		out[key] = count
	}
	c.JSON(http.StatusOK, out)
}

// parseExportPayload decodes a restore body — plain JSON or the zip archive —
// into the manifest plus the binaries map (zip restores only). Reads the
// spooled file; zip binaries stay lazily attached until the caller closes it.
func parseExportPayload(f *os.File, size int64) (store.Backup, map[string]*zip.File, bool) {
	var body store.Backup
	var binaries map[string]*zip.File
	head := make([]byte, 4)
	_, _ = f.ReadAt(head, 0)
	if bytes.Equal(head, []byte("PK\x03\x04")) {
		zr, zerr := zip.NewReader(f, size)
		if zerr != nil {
			return body, nil, false
		}
		binaries = map[string]*zip.File{}
		var manifest []byte
		for _, zf := range zr.File {
			switch {
			case zf.Name == exportManifestName:
				if rc, oerr := zf.Open(); oerr == nil {
					manifest, _ = io.ReadAll(io.LimitReader(rc, 64<<20))
					_ = rc.Close()
				}
			case strings.HasPrefix(zf.Name, "files/"):
				binaries[strings.TrimPrefix(zf.Name, "files/")] = zf
			}
		}
		if manifest == nil || json.Unmarshal(manifest, &body) != nil {
			return body, nil, false
		}
	} else {
		if _, err := f.Seek(0, io.SeekStart); err != nil {
			return body, nil, false
		}
		if json.NewDecoder(f).Decode(&body) != nil {
			return body, nil, false
		}
	}
	if len(body.Workspaces)+len(body.Boards)+len(body.Entries)+len(body.TimeEntries)+len(body.Files) == 0 {
		return body, nil, false
	}
	if len(body.Entries) > 50000 || len(body.TimeEntries) > 100000 {
		return body, nil, false
	}
	return body, binaries, true
}

// writeRestoredFiles unpacks archive binaries to the uploads dir and returns
// the rows worth inserting (binary written, name free).
func (s *Server) writeRestoredFiles(ctx context.Context, userID string, files []store.File, binaries map[string]*zip.File) []store.File {
	dir := filepath.Join(s.dataDir, "uploads", userID)
	kept := make([]store.File, 0, len(files))
	for _, f := range files {
		if !reSafeName.MatchString(f.Name) {
			continue
		}
		// A row or binary already occupying the name wins — additive restore.
		if _, err := s.store.FileByName(ctx, userID, f.Name); err == nil {
			continue
		}
		// The row insert skips on global id-conflict (e.g. restoring one
		// account's export into another account on the same instance) — don't
		// write an unreachable binary in that case.
		if taken, err := s.store.FileIDExists(ctx, f.ID); err != nil || taken {
			continue
		}
		dst := filepath.Join(dir, f.Name)
		if _, err := os.Stat(dst); err == nil {
			continue
		}
		// Content dedup: an identical binary already on disk gets a hardlink —
		// zero extra bytes, works even for JSON exports that carry no binaries.
		if f.Sha256 != "" {
			if dup, err := s.store.FileByHash(ctx, userID, f.Sha256); err == nil {
				if os.Link(filepath.Join(dir, dup.Name), dst) == nil {
					kept = append(kept, f)
				}
				continue
			}
		}
		zf, ok := binaries[f.Name]
		if !ok {
			continue
		}
		rc, err := zf.Open()
		if err != nil {
			continue
		}
		if err := os.MkdirAll(dir, 0o700); err != nil {
			_ = rc.Close()
			continue
		}
		out, err := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err == nil {
			_, err = io.Copy(out, io.LimitReader(rc, maxUploadBytes+1))
			_ = out.Close()
		}
		_ = rc.Close()
		if err != nil {
			_ = os.Remove(dst)
			continue
		}
		kept = append(kept, f)
	}
	return kept
}

func (s *Server) exportICS(c *gin.Context) {
	user, err := s.store.UserByWidgetToken(c.Request.Context(), c.Query("token"))
	if err != nil {
		c.String(http.StatusUnauthorized, "invalid token")
		return
	}
	settings, _ := s.store.Settings(c.Request.Context(), user.ID)
	loc := time.Local
	if l, err := time.LoadLocation(settings.Timezone); err == nil {
		loc = l
	}
	entries, err := s.store.ListEntries(c.Request.Context(), user.ID, "", "", "")
	if err != nil {
		c.String(http.StatusInternalServerError, "failed")
		return
	}
	events := make([]ical.Event, 0, len(entries))
	for _, e := range entries {
		if e.Type == "note" {
			continue
		}
		events = append(events, entryToEvent(e, loc))
	}
	c.Data(http.StatusOK, "text/calendar; charset=utf-8", []byte(ical.EncodeCalendar(events)))
}

func entryToEvent(e store.Entry, loc *time.Location) ical.Event {
	ev := ical.Event{
		UID:         "cal-" + e.ID,
		Summary:     e.Title,
		Description: e.Content,
		URL:         e.LinkURL,
		Completed:   e.Type == "task" && e.Completed,
		TZ:          loc,
	}
	day, err := time.Parse(time.DateOnly, e.Date)
	if err != nil {
		return ev
	}
	if e.StartTime == nil || *e.StartTime == "" {
		ev.AllDay = true
		ev.Start = day
	} else {
		if t, err := time.ParseInLocation("2006-01-02 15:04", e.Date+" "+*e.StartTime, loc); err == nil {
			ev.Start = t
		}
		if e.EndTime != nil {
			if t, err := time.ParseInLocation("2006-01-02 15:04", e.Date+" "+*e.EndTime, loc); err == nil {
				ev.End = t
			}
		}
	}
	switch e.Recur {
	case "daily":
		ev.Recurrence = &ical.RRule{Freq: "DAILY"}
	case "weekly":
		ev.Recurrence = &ical.RRule{Freq: "WEEKLY"}
	case "monthly":
		ev.Recurrence = &ical.RRule{Freq: "MONTHLY"}
	case "yearly":
		ev.Recurrence = &ical.RRule{Freq: "YEARLY"}
	}
	return ev
}
