package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"cal/apps/api/internal/store"
)

func TestLegacyCollectionsExportPreviewRestore(t *testing.T) {
	srv, session, st, dataDir := newTestServerWithStore(t)

	boardRaw := doJSON(t, srv, http.MethodPost, "/api/boards", `{"name":"Roadmap","color":"amber"}`, session)
	var board struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(boardRaw), &board); err != nil || board.ID == "" {
		t.Fatalf("create board: %s", boardRaw)
	}
	columnRaw := doJSON(t, srv, http.MethodPost, "/api/boards/"+board.ID+"/columns", `{"name":"Next"}`, session)
	var column struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(columnRaw), &column); err != nil || column.ID == "" {
		t.Fatalf("create column: %s", columnRaw)
	}
	entryRaw := doJSON(t, srv, http.MethodPost, "/api/entries", `{"title":"Ship export","type":"task","date":"2026-03-10","boardId":"`+board.ID+`","columnId":"`+column.ID+`"}`, session)
	var entry struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(entryRaw), &entry); err != nil || entry.ID == "" {
		t.Fatalf("create entry: %s", entryRaw)
	}
	timeRaw := doJSON(t, srv, http.MethodPost, "/api/time/log", `{"entryId":"`+entry.ID+`","note":"deep work","startAt":"2026-03-10T09:00:00Z","endAt":"2026-03-10T10:30:00Z","projectId":"`+board.ID+`","tags":["legacy"]}`, session)
	var timeEntry struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(timeRaw), &timeEntry); err != nil || timeEntry.ID == "" {
		t.Fatalf("create time entry: %s", timeRaw)
	}
	mailRaw := doJSON(t, srv, http.MethodPost, "/api/mail/accounts", `{"name":"Personal","email":"me@example.com","imapHost":"imap.example.com","smtpHost":"smtp.example.com","password":"correct horse battery staple"}`, session)
	var mail struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(mailRaw), &mail); err != nil || mail.ID == "" {
		t.Fatalf("create mail account: %s", mailRaw)
	}
	shareRaw := doJSON(t, srv, http.MethodPost, "/api/boards/"+board.ID+"/share", `{"on":true,"edit":true}`, session)
	var share struct {
		Token string `json:"shareToken"`
	}
	if err := json.Unmarshal([]byte(shareRaw), &share); err != nil || share.Token == "" {
		t.Fatalf("share board: %s", shareRaw)
	}

	reportRaw := doJSON(t, srv, http.MethodGet, "/api/legacy/report", "", session)
	var report struct {
		Boards       int  `json:"boards"`
		BoardColumns int  `json:"boardColumns"`
		TimeEntries  int  `json:"timeEntries"`
		MailAccounts int  `json:"mailAccounts"`
		Tags         int  `json:"tags"`
		HasLegacy    bool `json:"hasLegacyData"`
	}
	if err := json.Unmarshal([]byte(reportRaw), &report); err != nil {
		t.Fatalf("legacy report parse: %v: %s", err, reportRaw)
	}
	if report.Boards != 1 || report.BoardColumns != 1 || report.TimeEntries != 1 || report.MailAccounts != 1 || report.Tags != 1 || !report.HasLegacy {
		t.Fatalf("unexpected legacy report: %s", reportRaw)
	}

	exported := doJSON(t, srv, http.MethodGet, "/api/export", "", session)
	for _, key := range []string{`"boards"`, `"boardColumns"`, `"timeEntries"`, `"mailAccounts"`} {
		if !strings.Contains(exported, key) {
			t.Fatalf("export missing %s: %d bytes", key, len(exported))
		}
	}
	if strings.Contains(exported, "correct horse battery staple") || strings.Contains(exported, "passwordEnc") || strings.Contains(exported, "password_enc") {
		t.Fatal("export must not carry mail passwords or ciphertext")
	}

	// Nightly backups use the same restore-compatible manifest.
	if err := writeBackups(context.Background(), st, dataDir); err != nil {
		t.Fatalf("write backup: %v", err)
	}
	matches, err := filepath.Glob(filepath.Join(dataDir, "backups", "cal-*.json"))
	if err != nil || len(matches) != 1 {
		t.Fatalf("backup files: %v %v", matches, err)
	}
	rawBackup, err := os.ReadFile(matches[0])
	if err != nil {
		t.Fatalf("read backup: %v", err)
	}
	var backup struct {
		Boards       []json.RawMessage `json:"boards"`
		BoardColumns []json.RawMessage `json:"boardColumns"`
		TimeEntries  []json.RawMessage `json:"timeEntries"`
		MailAccounts []json.RawMessage `json:"mailAccounts"`
	}
	if err := json.Unmarshal(rawBackup, &backup); err != nil {
		t.Fatalf("parse backup: %v", err)
	}
	if len(backup.Boards) != 1 || len(backup.BoardColumns) != 1 || len(backup.TimeEntries) != 1 || len(backup.MailAccounts) != 1 {
		t.Fatalf("backup legacy counts: boards=%d columns=%d time=%d mail=%d", len(backup.Boards), len(backup.BoardColumns), len(backup.TimeEntries), len(backup.MailAccounts))
	}
	if strings.Contains(string(rawBackup), "correct horse battery staple") {
		t.Fatal("backup must not carry mail passwords")
	}

	previewRaw := doJSON(t, srv, http.MethodPost, "/api/restore?dry=1", exported, session)
	var preview struct {
		Boards       struct{ Total, Existing int } `json:"boards"`
		BoardColumns struct{ Total, Existing int } `json:"boardColumns"`
		TimeEntries  struct{ Total, Existing int } `json:"timeEntries"`
		MailAccounts struct {
			Total            int `json:"total"`
			Imported         int `json:"imported"`
			RequiresPassword int `json:"requiresPassword"`
		} `json:"mailAccounts"`
	}
	if err := json.Unmarshal([]byte(previewRaw), &preview); err != nil {
		t.Fatalf("preview parse: %v: %s", err, previewRaw)
	}
	if preview.Boards.Total != 1 || preview.Boards.Existing != 1 ||
		preview.BoardColumns.Total != 1 || preview.BoardColumns.Existing != 1 ||
		preview.TimeEntries.Total != 1 || preview.TimeEntries.Existing != 1 ||
		preview.MailAccounts.Total != 1 || preview.MailAccounts.Imported != 0 || preview.MailAccounts.RequiresPassword != 1 {
		t.Fatalf("unexpected preview: %s", previewRaw)
	}

	// A copied board cannot steal a live share token. Restore the structure
	// copy while the original token is still active; the copy must go in with
	// sharing disabled rather than failing the whole restore.
	var conflictPayload map[string]any
	if err := json.Unmarshal([]byte(exported), &conflictPayload); err != nil {
		t.Fatalf("export parse for conflict copy: %v", err)
	}
	conflictBoards, ok := conflictPayload["boards"].([]any)
	if !ok || len(conflictBoards) != 1 {
		t.Fatalf("export boards missing: %d bytes", len(exported))
	}
	conflictBoard, ok := conflictBoards[0].(map[string]any)
	if !ok {
		t.Fatal("export board is not an object")
	}
	conflictBoard["id"] = "77777777-7777-7777-7777-777777777777"
	conflictColumns, ok := conflictPayload["boardColumns"].([]any)
	if !ok || len(conflictColumns) != 1 {
		t.Fatalf("export board columns missing: %d bytes", len(exported))
	}
	conflictColumn, ok := conflictColumns[0].(map[string]any)
	if !ok {
		t.Fatal("export board column is not an object")
	}
	conflictColumn["id"] = "88888888-8888-8888-8888-888888888888"
	conflictColumn["boardId"] = "77777777-7777-7777-7777-777777777777"
	conflictBody, err := json.Marshal(conflictPayload)
	if err != nil {
		t.Fatalf("encode conflict copy: %v", err)
	}
	conflictRestore := doJSON(t, srv, http.MethodPost, "/api/restore", string(conflictBody), session)
	if !strings.Contains(conflictRestore, `"boards":1`) || !strings.Contains(conflictRestore, `"boardColumns":1`) {
		t.Fatalf("conflict copy restore counts: %s", conflictRestore)
	}

	// Restore a copy of the card under a fresh entry id: the original row still
	// exists, and additive restore intentionally never rewrites existing rows.
	var payload map[string]any
	if err := json.Unmarshal([]byte(exported), &payload); err != nil {
		t.Fatalf("export parse: %v", err)
	}
	entries, ok := payload["entries"].([]any)
	if !ok || len(entries) == 0 {
		t.Fatalf("export entries missing: %d bytes", len(exported))
	}
	card, ok := entries[0].(map[string]any)
	if !ok {
		t.Fatal("export entry is not an object")
	}
	card["id"] = "66666666-6666-6666-6666-666666666666"
	mutated, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("encode mutated export: %v", err)
	}

	if code, _ := doJSONStatus(t, srv, http.MethodDelete, "/api/time/log/"+timeEntry.ID, "", session); code != http.StatusNoContent {
		t.Fatalf("delete time entry: %d", code)
	}
	if code, _ := doJSONStatus(t, srv, http.MethodDelete, "/api/mail/accounts/"+mail.ID, "", session); code != http.StatusNoContent {
		t.Fatalf("delete mail account: %d", code)
	}
	if code, _ := doJSONStatus(t, srv, http.MethodDelete, "/api/boards/"+board.ID, "", session); code != http.StatusNoContent {
		t.Fatalf("delete board: %d", code)
	}
	if code, body := doJSONStatus(t, srv, http.MethodGet, "/api/shared/boards/"+share.Token, "", ""); code != http.StatusNotFound {
		t.Fatalf("copied board must not keep a conflicting share token: %d %s", code, body)
	}

	restored := doJSON(t, srv, http.MethodPost, "/api/restore", string(mutated), session)
	if !strings.Contains(restored, `"boards":1`) || !strings.Contains(restored, `"boardColumns":1`) ||
		!strings.Contains(restored, `"timeEntries":1`) || !strings.Contains(restored, `"mailAccountsRequirePassword":1`) {
		t.Fatalf("restore counts: %s", restored)
	}

	view := doJSON(t, srv, http.MethodGet, "/api/boards/"+board.ID+"/view", "", session)
	if !strings.Contains(view, "66666666-6666-6666-6666-666666666666") || !strings.Contains(view, column.ID) {
		t.Fatalf("restored card placement missing: %s", view)
	}
	shared := doJSON(t, srv, http.MethodGet, "/api/shared/boards/"+share.Token, "", "")
	if !strings.Contains(shared, `"edit":true`) || !strings.Contains(shared, "Ship export") {
		t.Fatalf("restored board share link missing write access or card: %s", shared)
	}
	log := doJSON(t, srv, http.MethodGet, "/api/time/log?from=2026-03-01&to=2026-03-31", "", session)
	if !strings.Contains(log, "deep work") || !strings.Contains(log, board.ID) {
		t.Fatalf("restored time entry missing project link: %s", log)
	}
	accounts := doJSON(t, srv, http.MethodGet, "/api/mail/accounts", "", session)
	if strings.Contains(accounts, "me@example.com") {
		t.Fatalf("metadata-only mail account must not restore without a password: %s", accounts)
	}
}

func TestRestoreRejectsMalformedUUIDsBeforeWriting(t *testing.T) {
	srv, session, _, _ := newTestServerWithStore(t)
	payload := `{
		"entries": [
			{"id":"55555555-5555-5555-5555-555555555555","title":"valid import","type":"task","date":"2026-03-10"},
			{"id":"not-a-uuid","title":"bad import","type":"task","date":"2026-03-10"}
		]
	}`
	code, body := doJSONStatus(t, srv, http.MethodPost, "/api/restore", payload, session)
	if code != http.StatusBadRequest {
		t.Fatalf("malformed restore status = %d, want 400: %s", code, body)
	}
	entries := doJSON(t, srv, http.MethodGet, "/api/entries?from=2026-03-01&to=2026-03-31", "", session)
	if strings.Contains(entries, "valid import") || strings.Contains(entries, "bad import") {
		t.Fatalf("malformed restore wrote partial entries: %s", entries)
	}
}

func TestRestoreUUIDValidationIncludesSeriesIDs(t *testing.T) {
	bad := "not-a-uuid"
	payload := exportPayload{Entries: []store.Entry{{
		ID:       "55555555-5555-5555-5555-555555555555",
		SeriesID: &bad,
	}}}
	if !hasInvalidRestoreUUID(payload) {
		t.Fatal("malformed series id accepted")
	}
}

func TestRestoreSeriesValidationRejectsInvalidShapes(t *testing.T) {
	validID := "55555555-5555-5555-5555-555555555555"
	badRole := exportPayload{Entries: []store.Entry{{ID: validID, SeriesID: &validID, SeriesRole: "bogus"}}}
	if !hasInvalidRestoreSeries(badRole) {
		t.Fatal("unknown series role accepted")
	}
	missingID := exportPayload{Entries: []store.Entry{{ID: validID, SeriesRole: "head"}}}
	if !hasInvalidRestoreSeries(missingID) {
		t.Fatal("series head without series id accepted")
	}
	legacy := exportPayload{Entries: []store.Entry{{ID: validID}}}
	if hasInvalidRestoreSeries(legacy) {
		t.Fatal("pre-series export rejected")
	}
}
