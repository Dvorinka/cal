package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"

	"cal/apps/api/internal/store"
)

// The next occurrence of a recurring task keeps its reminder, workspace and
// board. A card completed from a done column restarts in an open one.
func TestRecurringTaskKeepsSettings(t *testing.T) {
	srv, session := newTestServer(t)
	decode := func(body string, v any) {
		t.Helper()
		if err := json.Unmarshal([]byte(body), v); err != nil {
			t.Fatalf("decode %s: %v", body, err)
		}
	}
	type ref struct {
		ID string `json:"id"`
	}

	var ws, board ref
	decode(doJSON(t, srv, http.MethodPost, "/api/workspaces", `{"name":"Home"}`, session), &ws)
	decode(doJSON(t, srv, http.MethodPost, "/api/boards", `{"name":"B","template":"kanban"}`, session), &board)
	var view struct {
		Columns []ref `json:"columns"`
	}
	decode(doJSON(t, srv, http.MethodGet, "/api/boards/"+board.ID+"/view", "", session), &view)
	first, done := view.Columns[0].ID, view.Columns[len(view.Columns)-1].ID

	for _, tc := range []struct {
		title, from string
		drag        bool
		want        string
	}{
		{title: "checked off", from: view.Columns[1].ID, want: view.Columns[1].ID},
		{title: "dragged to done", from: view.Columns[1].ID, drag: true, want: first},
	} {
		var card ref
		decode(doJSON(t, srv, http.MethodPost, "/api/entries",
			`{"title":"`+tc.title+`","type":"task","date":"2026-01-05","startTime":"09:00","recur":"weekly","remind":30,"workspaceId":"`+
				ws.ID+`","boardId":"`+board.ID+`","columnId":"`+tc.from+`"}`, session), &card)
		if tc.drag {
			doJSONStatus(t, srv, http.MethodPost, "/api/cards/"+card.ID+"/move", `{"columnId":"`+done+`","position":1}`, session)
		} else {
			doJSON(t, srv, http.MethodPatch, "/api/entries/"+card.ID, `{"completed":true}`, session)
		}

		var all []store.Entry
		decode(doJSON(t, srv, http.MethodGet, "/api/entries", "", session), &all)
		var next *store.Entry
		for i := range all {
			if all[i].Title == tc.title && all[i].Date == "2026-01-12" {
				next = &all[i]
			}
		}
		if next == nil {
			t.Fatalf("%s: no next occurrence", tc.title)
		}
		str := func(p *string) string {
			if p == nil {
				return ""
			}
			return *p
		}
		if next.Remind == nil || *next.Remind != 30 || str(next.WorkspaceID) != ws.ID ||
			str(next.BoardID) != board.ID || str(next.ColumnID) != tc.want || next.Position == nil {
			t.Fatalf("%s: next occurrence lost settings: %+v (column %q, want %q)", tc.title, *next, str(next.ColumnID), tc.want)
		}
	}
}
