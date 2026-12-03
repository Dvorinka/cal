package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"cal/apps/api/internal/store"
)

// An export restored into an empty account of a fresh server brings back the
// board structure, workspace and time log, not just the entries.
func TestBackupRoundTrip(t *testing.T) {
	src, session := newTestServer(t)
	id := func(body string) string {
		t.Helper()
		var v struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal([]byte(body), &v); err != nil || v.ID == "" {
			t.Fatalf("no id in %s", body)
		}
		return v.ID
	}

	ws := id(doJSON(t, src, http.MethodPost, "/api/workspaces", `{"name":"Home"}`, session))
	board := id(doJSON(t, src, http.MethodPost, "/api/boards", `{"name":"B","template":"kanban"}`, session))
	var view struct {
		Columns []store.BoardColumn `json:"columns"`
	}
	if err := json.Unmarshal([]byte(doJSON(t, src, http.MethodGet, "/api/boards/"+board+"/view", "", session)), &view); err != nil {
		t.Fatal(err)
	}
	blocker := id(doJSON(t, src, http.MethodPost, "/api/entries", `{"title":"first","type":"task","date":"2026-01-05"}`, session))
	card := id(doJSON(t, src, http.MethodPost, "/api/entries",
		`{"title":"card","type":"task","date":"2026-01-05","workspaceId":"`+ws+`","boardId":"`+board+
			`","columnId":"`+view.Columns[0].ID+`","blockedBy":"`+blocker+`"}`, session))
	doJSONStatus(t, src, http.MethodPost, "/api/time/log",
		`{"entryId":"`+card+`","startAt":"2026-01-05T09:00:00Z","endAt":"2026-01-05T10:00:00Z","billable":true,"rate":50,"projectId":"`+board+`"}`, session)
	exported := doJSON(t, src, http.MethodGet, "/api/export", "", session)

	// A subtest gets its own database, standing in for a fresh install.
	t.Run("restore", func(t *testing.T) { restoreInto(t, exported, card) })
}

func restoreInto(t *testing.T, exported, card string) {
	dst, other := newTestServer(t)
	preview := doJSON(t, dst, http.MethodPost, "/api/restore?dry=1", exported, other)
	if !strings.Contains(preview, `"boards":{"total":1,"new":1,"existing":0}`) {
		t.Fatalf("preview: %s", preview)
	}
	doJSON(t, dst, http.MethodPost, "/api/restore", exported, other)

	var before, after store.Backup
	if err := json.Unmarshal([]byte(exported), &before); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal([]byte(doJSON(t, dst, http.MethodGet, "/api/export", "", other)), &after); err != nil {
		t.Fatal(err)
	}
	same := func(name string, a, b any) {
		t.Helper()
		x, _ := json.Marshal(a)
		y, _ := json.Marshal(b)
		if string(x) != string(y) {
			t.Fatalf("%s differ:\n%s\n%s", name, x, y)
		}
	}
	same("workspaces", before.Workspaces, after.Workspaces)
	same("boards", before.Boards, after.Boards)
	same("columns", before.Columns, after.Columns)
	same("time entries", before.TimeEntries, after.TimeEntries)
	if len(before.TimeEntries) != 1 || len(after.Entries) != 2 {
		t.Fatalf("time=%d entries=%d", len(before.TimeEntries), len(after.Entries))
	}
	for _, e := range after.Entries {
		if e.ID == card && (e.BoardID == nil || e.ColumnID == nil || e.WorkspaceID == nil || e.BlockedBy == nil) {
			t.Fatalf("card lost its links: %+v", e)
		}
	}
}

// Uploads that a browser could run as a page are sent as downloads.
func TestUploadedHTMLIsDownloadOnly(t *testing.T) {
	if inlineExt[".html"] || inlineExt[".svg"] || inlineExt[".js"] || !inlineExt[".png"] {
		t.Fatal("unsafe inline types")
	}
}
