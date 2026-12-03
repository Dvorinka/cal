package httpapi

// File attachments: POST /api/files stores under DATA_DIR/uploads/<user>/,
// GET /api/files/<name> serves only the caller's own files. Notes reference
// them as ![name](/api/files/<name>) in markdown.

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/gin-gonic/gin"
)

const maxUploadBytes = 20 << 20 // 20 MB

// inlineExt lists the upload types the browser may display. Anything else,
// HTML, SVG and scripts above all, is forced to download.
var inlineExt = map[string]bool{".png": true, ".jpg": true, ".jpeg": true, ".gif": true, ".webp": true, ".avif": true, ".pdf": true, ".txt": true}

var reSafeName = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,80}$`)

func (s *Server) uploadFile(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxUploadBytes)
	header, err := c.FormFile("file")
	if err != nil {
		c.String(http.StatusBadRequest, "file required (max 20 MB)")
		return
	}

	ext := strings.ToLower(filepath.Ext(header.Filename))
	if len(ext) > 10 {
		ext = ext[:10]
	}
	// Generated name only — never trust the client-supplied filename for a path.
	buf := make([]byte, 16)
	_, _ = rand.Read(buf)
	name := hex.EncodeToString(buf) + ext

	dir := filepath.Join(s.dataDir, "uploads", currentUser(c).ID)
	dst := filepath.Join(dir, name)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		c.String(http.StatusInternalServerError, "storage unavailable")
		return
	}
	if err := c.SaveUploadedFile(header, dst); err != nil {
		c.String(http.StatusInternalServerError, "save failed")
		return
	}
	mime := header.Header.Get("Content-Type")
	if mime == "" {
		mime = "application/octet-stream"
	}
	sha := sha256File(dst)
	// Dedup: an identical binary already stored for this user wins — drop the
	// fresh copy, keep the original row.
	if sha != "" {
		if dup, err := s.store.FileByHash(c.Request.Context(), currentUser(c).ID, sha); err == nil {
			_ = os.Remove(dst)
			c.JSON(http.StatusOK, gin.H{
				"id":       dup.ID,
				"url":      "/api/files/" + dup.Name,
				"name":     header.Filename,
				"markdown": "![" + header.Filename + "](/api/files/" + dup.Name + ")",
				"deduped":  true,
			})
			return
		}
	}
	rec, err := s.store.CreateFile(c.Request.Context(), currentUser(c).ID, name, header.Filename, mime, header.Size, sha, splitTags(c.PostForm("tags")), nilIfEmptyStr(c.PostForm("workspaceId")))
	if err != nil {
		c.String(http.StatusInternalServerError, "record failed")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"id":       rec.ID,
		"url":      "/api/files/" + name,
		"name":     header.Filename,
		"markdown": "![" + header.Filename + "](/api/files/" + name + ")",
	})
}

// sha256File hashes a stored binary; "" on error (hash is best-effort).
func sha256File(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return ""
	}
	return hex.EncodeToString(h.Sum(nil))
}

// listFiles returns the caller's uploads, newest first.
func (s *Server) listFiles(c *gin.Context) {
	files, err := s.store.ListFiles(c.Request.Context(), currentUser(c).ID)
	if err != nil {
		c.String(http.StatusInternalServerError, "failed")
		return
	}
	c.JSON(http.StatusOK, files)
}

// deleteFile removes the row then the disk file.
func (s *Server) deleteFile(c *gin.Context) {
	userID := currentUser(c).ID
	name, err := s.store.DeleteFile(c.Request.Context(), userID, c.Param("id"))
	if err != nil {
		c.String(http.StatusNotFound, "not found")
		return
	}
	_ = os.Remove(filepath.Join(s.dataDir, "uploads", userID, name))
	c.Status(http.StatusNoContent)
}

func (s *Server) serveFile(c *gin.Context) {
	name := c.Param("name")
	if !reSafeName.MatchString(name) {
		c.String(http.StatusNotFound, "not found")
		return
	}
	if !inlineExt[strings.ToLower(filepath.Ext(name))] {
		c.Header("Content-Disposition", "attachment")
	}
	c.File(filepath.Join(s.dataDir, "uploads", currentUser(c).ID, name))
}
