package httpapi

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"cal/apps/api/internal/ical"
	"cal/apps/api/internal/store"
)

// Regression: entryCols gained link_meta_at while four call sites kept
// hand-rolled scans missing it — create/update/board-cards/trash all 500'd.
// Every path below selects entryCols; the scan must stay in lockstep.
func TestEntryScanParity(t *testing.T) {
	srv, session := newTestServer(t)

	// Create — INSERT ... RETURNING entryCols.
	created := doJSON(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Ship it","type":"task","date":"2026-01-05","linkUrl":"https://example.com"}`, session)
	var e struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(created), &e); err != nil || e.ID == "" {
		t.Fatalf("create entry: %s", created)
	}

	// Update — UPDATE ... RETURNING entryCols.
	updated := doJSON(t, srv, http.MethodPatch, "/api/entries/"+e.ID,
		`{"title":"Ship it v2","completed":true}`, session)
	if !strings.Contains(updated, "Ship it v2") {
		t.Fatalf("update entry: %s", updated)
	}

	// Board cards — SELECT entryCols WHERE board_id.
	board := doJSON(t, srv, http.MethodPost, "/api/boards", `{"name":"B","template":"kanban"}`, session)
	var b struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(board), &b); err != nil || b.ID == "" {
		t.Fatalf("create board: %s", board)
	}
	doJSON(t, srv, http.MethodPatch, "/api/entries/"+e.ID, `{"boardId":"`+b.ID+`"}`, session)
	view := doJSON(t, srv, http.MethodGet, "/api/boards/"+b.ID+"/view", "", session)
	if !strings.Contains(view, "Ship it v2") {
		t.Fatalf("board view: %s", view)
	}

	// Trash — SELECT entryCols WHERE deleted_at.
	doJSON(t, srv, http.MethodDelete, "/api/entries/"+e.ID, "", session)
	trash := doJSON(t, srv, http.MethodGet, "/api/trash", "", session)
	if !strings.Contains(trash, "Ship it v2") {
		t.Fatalf("trash list: %s", trash)
	}
}

func TestDashboardCountsOverdueTasks(t *testing.T) {
	srv, session := newTestServer(t)
	yesterday := time.Now().AddDate(0, 0, -1).Format("2006-01-02")
	tomorrow := time.Now().AddDate(0, 0, 1).Format("2006-01-02")
	doJSON(t, srv, http.MethodPost, "/api/entries", `{"title":"late","type":"task","date":"`+yesterday+`"}`, session)
	doJSON(t, srv, http.MethodPost, "/api/entries", `{"title":"future","type":"task","date":"`+tomorrow+`"}`, session)

	raw := doJSON(t, srv, http.MethodGet, "/api/dashboard", "", session)
	var dash struct {
		OverdueTasks int `json:"overdueTasks"`
	}
	if err := json.Unmarshal([]byte(raw), &dash); err != nil {
		t.Fatalf("dashboard parse: %v: %s", err, raw)
	}
	if dash.OverdueTasks != 1 {
		t.Fatalf("overdueTasks = %d, want 1: %s", dash.OverdueTasks, raw)
	}
}

// The editor always posts recur "none", including for notes and events.
// Treating that as a recurrence rule rejected every non-task create with 400.
func TestValidEntryRecurNone(t *testing.T) {
	cases := []struct {
		name  string
		input store.EntryInput
		ok    bool
	}{
		{name: "note none", input: store.EntryInput{Title: "test", Type: "note", Date: "2026-11-15", Recur: "none"}, ok: true},
		{name: "event none", input: store.EntryInput{Title: "Meet", Type: "event", Date: "2026-11-15", Recur: "none"}, ok: true},
		{name: "link none", input: store.EntryInput{Title: "Ref", Type: "link", Date: "2026-11-15", Recur: "none"}, ok: true},
		{name: "task none", input: store.EntryInput{Title: "Do", Type: "task", Date: "2026-11-15", Recur: "none"}, ok: true},
		{name: "note omitted", input: store.EntryInput{Title: "test", Type: "note", Date: "2026-11-15"}, ok: true},
		{name: "task daily", input: store.EntryInput{Title: "Do", Type: "task", Date: "2026-11-15", Recur: "daily"}, ok: true},
		{name: "note daily", input: store.EntryInput{Title: "test", Type: "note", Date: "2026-11-15", Recur: "daily"}, ok: false},
		{name: "task hourly", input: store.EntryInput{Title: "Do", Type: "task", Date: "2026-11-15", Recur: "hourly"}, ok: false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := validEntry(tc.input); got != tc.ok {
				t.Fatalf("validEntry() = %v, want %v", got, tc.ok)
			}
		})
	}
}

func TestCreateNoteAndEventWithRecurNone(t *testing.T) {
	srv, session := newTestServer(t)
	note := `{"title":"test","type":"note","date":"2026-11-15","startTime":"","endTime":"","color":"sky","tags":[],"blockedBy":"","content":"","linkUrl":"","recur":"none","remind":null,"workspaceId":""}`
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries", note, session)
	if status != http.StatusCreated || !strings.Contains(body, `"type":"note"`) {
		t.Fatalf("create note: %d %s", status, body)
	}
	event := `{"title":"Standup","type":"event","date":"2026-11-15","startTime":"09:00","endTime":"09:30","color":"sky","tags":[],"recur":"none","workspaceId":"","blockedBy":""}`
	status, body = doJSONStatus(t, srv, http.MethodPost, "/api/entries", event, session)
	if status != http.StatusCreated || !strings.Contains(body, `"type":"event"`) {
		t.Fatalf("create event: %d %s", status, body)
	}
	status, body = doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"nope","type":"note","date":"2026-11-15","recur":"daily"}`, session)
	if status != http.StatusBadRequest {
		t.Fatalf("daily note: %d %s", status, body)
	}
}

func TestMultiDayEventsValidateAndOverlapRange(t *testing.T) {
	srv, session := newTestServer(t)

	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Offsite","type":"event","date":"2026-11-15","endDate":"2026-11-17"}`, session)
	if status != http.StatusCreated || !strings.Contains(body, `"endDate":"2026-11-17"`) {
		t.Fatalf("create multi-day event: %d %s", status, body)
	}
	var created struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(body), &created); err != nil || created.ID == "" {
		t.Fatalf("parse created event: %s", body)
	}

	middle := doJSON(t, srv, http.MethodGet, "/api/entries?from=2026-11-16&to=2026-11-16", "", session)
	if !strings.Contains(middle, "Offsite") {
		t.Fatalf("middle day range omitted overlapping event: %s", middle)
	}
	after := doJSON(t, srv, http.MethodGet, "/api/entries?from=2026-11-18&to=2026-11-18", "", session)
	if strings.Contains(after, "Offsite") {
		t.Fatalf("range after end included event: %s", after)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"endDate":"2026-11-18","remind":null}`, session)
	if status != http.StatusOK || !strings.Contains(body, `"endDate":"2026-11-18"`) {
		t.Fatalf("change endDate with editor-shaped patch: %d %s", status, body)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"endDate":""}`, session)
	if status != http.StatusOK || strings.Contains(body, `"endDate"`) {
		t.Fatalf("clear endDate: %d %s", status, body)
	}

	cases := []struct {
		name string
		json string
	}{
		{"note", `{"title":"bad","type":"note","date":"2026-11-15","endDate":"2026-11-16"}`},
		{"before start", `{"title":"bad","type":"event","date":"2026-11-15","endDate":"2026-11-14"}`},
		{"timed missing end", `{"title":"bad","type":"event","date":"2026-11-15","endDate":"2026-11-16","startTime":"22:00"}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			status, body = doJSONStatus(t, srv, http.MethodPost, "/api/entries", tc.json, session)
			if status != http.StatusBadRequest {
				t.Fatalf("status = %d, want 400: %s", status, body)
			}
		})
	}

	status, body = doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Overnight","type":"event","date":"2026-11-15","endDate":"2026-11-16","startTime":"22:00","endTime":"02:00"}`, session)
	if status != http.StatusCreated {
		t.Fatalf("overnight event: %d %s", status, body)
	}
}

func TestPatchEntryReminder(t *testing.T) {
	srv, session := newTestServer(t)
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Reminder patch","type":"event","date":"2026-11-15","startTime":"09:00","endTime":"09:30","remind":30}`, session)
	if status != http.StatusCreated {
		t.Fatalf("create reminder event: %d %s", status, body)
	}
	var created struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(body), &created); err != nil || created.ID == "" {
		t.Fatalf("parse created event: %s", body)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"remind":15}`, session)
	if status != http.StatusOK || !strings.Contains(body, `"remind":15`) {
		t.Fatalf("change reminder: %d %s", status, body)
	}
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"remind":null}`, session)
	if status != http.StatusOK || strings.Contains(body, `"remind"`) {
		t.Fatalf("clear reminder: %d %s", status, body)
	}
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"remind":10081}`, session)
	if status != http.StatusBadRequest {
		t.Fatalf("out-of-range reminder: %d %s", status, body)
	}
}

func TestEntryToEventMultiDayICSRoundTrip(t *testing.T) {
	endDate := "2026-11-22"
	allDay := entryToEvent(store.Entry{Title: "Retreat", Type: "event", Date: "2026-11-20", EndDate: &endDate}, time.UTC)
	if !allDay.AllDay || allDay.End.Format(time.DateOnly) != "2026-11-23" {
		t.Fatalf("all-day export end = %s, want exclusive 2026-11-23", allDay.End.Format(time.DateOnly))
	}
	parsed, err := ical.Parse(ical.EncodeEvent(allDay))
	if err != nil || len(parsed) != 1 {
		t.Fatalf("parse encoded all-day event: %v %#v", err, parsed)
	}
	if got := ical.InclusiveEnd(parsed[0]).Format(time.DateOnly); got != endDate {
		t.Fatalf("all-day inclusive round trip = %s, want %s", got, endDate)
	}

	overnightEnd := "2026-11-21"
	start, end := "22:00", "02:00"
	overnight := entryToEvent(store.Entry{Title: "Overnight", Type: "event", Date: "2026-11-20", EndDate: &overnightEnd, StartTime: &start, EndTime: &end}, time.UTC)
	parsed, err = ical.Parse(ical.EncodeEvent(overnight))
	if err != nil || len(parsed) != 1 {
		t.Fatalf("parse encoded overnight event: %v %#v", err, parsed)
	}
	if got := ical.InclusiveEnd(parsed[0]).Format(time.DateOnly); got != overnightEnd {
		t.Fatalf("overnight inclusive round trip = %s, want %s", got, overnightEnd)
	}
	if parsed[0].End.Format("15:04") != end {
		t.Fatalf("overnight end time = %s, want %s", parsed[0].End.Format("15:04"), end)
	}
}

func TestImportICSPreservesMultiDayEvents(t *testing.T) {
	srv, session := newTestServer(t)
	ics := "BEGIN:VCALENDAR\r\n" +
		"BEGIN:VEVENT\r\nUID:multi-1\r\nSUMMARY:Retreat\r\nDTSTART;VALUE=DATE:20261120\r\nDTEND;VALUE=DATE:20261123\r\nEND:VEVENT\r\n" +
		"BEGIN:VEVENT\r\nUID:overnight-1\r\nSUMMARY:Overnight\r\nDTSTART:20261120T220000Z\r\nDTEND:20261121T020000Z\r\nEND:VEVENT\r\n" +
		"END:VCALENDAR\r\n"
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/import", ics, session)
	if status != http.StatusOK || !strings.Contains(body, `"imported":2`) {
		t.Fatalf("import ics: %d %s", status, body)
	}
	entries := doJSON(t, srv, http.MethodGet, "/api/entries?from=2026-11-21&to=2026-11-21", "", session)
	if !strings.Contains(entries, "Retreat") || !strings.Contains(entries, `"endDate":"2026-11-22"`) {
		t.Fatalf("all-day import did not keep inclusive endDate: %s", entries)
	}
	if !strings.Contains(entries, "Overnight") || !strings.Contains(entries, `"endDate":"2026-11-21"`) {
		t.Fatalf("overnight import did not keep endDate: %s", entries)
	}
}

type seriesTestEntry struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	Date       string `json:"date"`
	Recur      string `json:"recur"`
	SeriesID   string `json:"seriesId"`
	SeriesRole string `json:"seriesRole"`
	Completed  bool   `json:"completed"`
	StartTime  string `json:"startTime"`
	Remind     *int   `json:"remind"`
}

func decodeSeriesEntries(t *testing.T, raw string) []seriesTestEntry {
	t.Helper()
	var entries []seriesTestEntry
	if err := json.Unmarshal([]byte(raw), &entries); err != nil {
		t.Fatalf("decode entries: %v: %s", err, raw)
	}
	return entries
}

func findSeriesEntry(entries []seriesTestEntry, want func(seriesTestEntry) bool) *seriesTestEntry {
	for i := range entries {
		if want(entries[i]) {
			return &entries[i]
		}
	}
	return nil
}

func TestRecurringCompletionKeepsOneSeriesHead(t *testing.T) {
	srv, session := newTestServer(t)
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Water plants","type":"task","date":"2026-01-05","recur":"weekly"}`, session)
	if status != http.StatusCreated {
		t.Fatalf("create recurring task: %d %s", status, body)
	}
	var created seriesTestEntry
	if err := json.Unmarshal([]byte(body), &created); err != nil {
		t.Fatalf("decode created: %v", err)
	}
	if created.SeriesID == "" || created.SeriesRole != "head" {
		t.Fatalf("created series metadata = %#v", created)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"completed":true}`, session)
	if status != http.StatusOK {
		t.Fatalf("complete recurring task: %d %s", status, body)
	}
	var completed seriesTestEntry
	if err := json.Unmarshal([]byte(body), &completed); err != nil {
		t.Fatalf("decode completed: %v", err)
	}
	if completed.SeriesRole != "member" {
		t.Fatalf("completed role = %q, want member: %s", completed.SeriesRole, body)
	}

	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	next := findSeriesEntry(entries, func(e seriesTestEntry) bool { return e.ID != created.ID && e.Title == "Water plants" })
	if next == nil || next.Date != "2026-01-12" || next.SeriesRole != "head" || next.SeriesID != created.SeriesID {
		t.Fatalf("next occurrence missing or wrong: %#v in %#v", next, entries)
	}

	// Repeating the same completion must not duplicate the series.
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"completed":true}`, session)
	if status != http.StatusOK {
		t.Fatalf("repeat completion: %d %s", status, body)
	}
	entries = decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	count := 0
	for _, e := range entries {
		if e.Title == "Water plants" {
			count++
		}
	}
	if count != 2 {
		t.Fatalf("repeat completion duplicated occurrences, count=%d: %#v", count, entries)
	}
}

func TestRecurringOccurrenceEditDetachesAndSeriesContinues(t *testing.T) {
	srv, session := newTestServer(t)
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Series task","type":"task","date":"2026-01-05","startTime":"09:00","endTime":"09:30","remind":15,"recur":"weekly","tags":["habit"]}`, session)
	if status != http.StatusCreated {
		t.Fatalf("create recurring task: %d %s", status, body)
	}
	var created seriesTestEntry
	if err := json.Unmarshal([]byte(body), &created); err != nil {
		t.Fatalf("decode created: %v", err)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID,
		`{"title":"Special appointment","type":"task","date":"2026-01-07","endDate":"","startTime":"09:00","endTime":"","color":"slate","tags":["habit"],"content":"","linkUrl":"","recur":"weekly","recurScope":"occurrence","remind":15,"workspaceId":"","blockedBy":""}`, session)
	if status != http.StatusOK {
		t.Fatalf("occurrence edit: %d %s", status, body)
	}
	var detached seriesTestEntry
	if err := json.Unmarshal([]byte(body), &detached); err != nil {
		t.Fatalf("decode detached: %v", err)
	}
	if detached.SeriesRole != "detached" || detached.Recur != "none" || detached.SeriesID != created.SeriesID {
		t.Fatalf("detached occurrence wrong: %#v", detached)
	}

	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	continuation := findSeriesEntry(entries, func(e seriesTestEntry) bool {
		return e.ID != created.ID && e.SeriesID == created.SeriesID && e.SeriesRole == "head"
	})
	if continuation == nil || continuation.Title != "Series task" || continuation.Date != "2026-01-12" {
		t.Fatalf("continuation missing or wrong: %#v in %#v", continuation, entries)
	}
	if continuation.StartTime != "09:00" || continuation.Remind == nil || *continuation.Remind != 15 {
		t.Fatalf("continuation did not inherit series template: %#v", continuation)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+continuation.ID, `{"completed":true}`, session)
	if status != http.StatusOK {
		t.Fatalf("complete continuation: %d %s", status, body)
	}
	entries = decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	following := findSeriesEntry(entries, func(e seriesTestEntry) bool { return e.Date == "2026-01-19" && e.SeriesRole == "head" })
	if following == nil || following.Title != "Series task" {
		t.Fatalf("series did not continue after continuation: %#v", entries)
	}
}

func TestRecurringSeriesEditShapesFutureOccurrences(t *testing.T) {
	srv, session := newTestServer(t)
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Standup prep","type":"task","date":"2026-01-05","recur":"daily"}`, session)
	if status != http.StatusCreated {
		t.Fatalf("create recurring task: %d %s", status, body)
	}
	var created seriesTestEntry
	if err := json.Unmarshal([]byte(body), &created); err != nil {
		t.Fatalf("decode created: %v", err)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID,
		`{"title":"Prepare standup","startTime":"08:45","endTime":"09:00","recurScope":"series"}`, session)
	if status != http.StatusOK {
		t.Fatalf("series edit: %d %s", status, body)
	}
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"completed":true}`, session)
	if status != http.StatusOK {
		t.Fatalf("complete edited head: %d %s", status, body)
	}
	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	next := findSeriesEntry(entries, func(e seriesTestEntry) bool { return e.ID != created.ID && e.SeriesRole == "head" })
	if next == nil || next.Title != "Prepare standup" || next.Date != "2026-01-06" || next.StartTime != "08:45" {
		t.Fatalf("series edit did not shape next occurrence: %#v in %#v", next, entries)
	}
}

func TestCompletedLegacyRecurringRowDoesNotSpawnOnEdit(t *testing.T) {
	srv, session := newTestServer(t)
	payload := `{"entries":[{"id":"55555555-5555-5555-5555-555555555555","title":"Legacy done","type":"task","date":"2026-01-05","recur":"daily","completed":true}]}`
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/restore", payload, session)
	if status != http.StatusOK || !strings.Contains(body, `"restored":1`) {
		t.Fatalf("restore completed legacy row: %d %s", status, body)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/55555555-5555-5555-5555-555555555555",
		`{"title":"Corrected legacy done","recur":"daily","recurScope":"occurrence"}`, session)
	if status != http.StatusOK {
		t.Fatalf("edit completed legacy row: %d %s", status, body)
	}
	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	if len(entries) != 1 || entries[0].Title != "Corrected legacy done" || entries[0].SeriesID != "" {
		t.Fatalf("completed legacy edit spawned or series-tagged history: %#v", entries)
	}
}

func TestRevisionRestoreCannotReseriesDetachedOccurrence(t *testing.T) {
	srv, session := newTestServer(t)
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Revision series","type":"task","date":"2026-01-05","recur":"daily"}`, session)
	if status != http.StatusCreated {
		t.Fatalf("create recurring task: %d %s", status, body)
	}
	var created seriesTestEntry
	if err := json.Unmarshal([]byte(body), &created); err != nil {
		t.Fatalf("decode created: %v", err)
	}
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID,
		`{"title":"Detached revision","recur":"daily","recurScope":"occurrence"}`, session)
	if status != http.StatusOK {
		t.Fatalf("detach occurrence: %d %s", status, body)
	}

	revisionsRaw := doJSON(t, srv, http.MethodGet, "/api/entries/"+created.ID+"/revisions", "", session)
	var revisions []struct {
		ID    string `json:"id"`
		Recur string `json:"recur"`
	}
	if err := json.Unmarshal([]byte(revisionsRaw), &revisions); err != nil || len(revisions) == 0 {
		t.Fatalf("decode revisions: %v %s", err, revisionsRaw)
	}
	if revisions[0].Recur != "daily" {
		t.Fatalf("pre-detach revision missing recurrence: %#v", revisions)
	}
	status, body = doJSONStatus(t, srv, http.MethodPost, "/api/entries/"+created.ID+"/restore/"+revisions[0].ID, `{}`, session)
	if status != http.StatusNoContent {
		t.Fatalf("restore pre-detach revision: %d %s", status, body)
	}

	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	restored := findSeriesEntry(entries, func(e seriesTestEntry) bool { return e.ID == created.ID })
	if restored == nil || restored.SeriesRole != "detached" || restored.Recur != "none" {
		t.Fatalf("revision restore re-serialized detached occurrence: %#v in %#v", restored, entries)
	}
	heads := 0
	for _, entry := range entries {
		if entry.SeriesID == created.SeriesID && entry.SeriesRole == "head" {
			heads++
		}
	}
	if heads != 1 {
		t.Fatalf("revision restore split series into %d heads: %#v", heads, entries)
	}
}

func TestEndingRecurringSeriesLeavesOneOffDetached(t *testing.T) {
	srv, session := newTestServer(t)
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Endable series","type":"task","date":"2026-01-05","recur":"daily"}`, session)
	if status != http.StatusCreated {
		t.Fatalf("create recurring task: %d %s", status, body)
	}
	var created seriesTestEntry
	if err := json.Unmarshal([]byte(body), &created); err != nil {
		t.Fatalf("decode created: %v", err)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"recur":"none","recurScope":"series"}`, session)
	if status != http.StatusOK {
		t.Fatalf("end series: %d %s", status, body)
	}
	var ended seriesTestEntry
	if err := json.Unmarshal([]byte(body), &ended); err != nil {
		t.Fatalf("decode ended: %v", err)
	}
	if ended.SeriesRole != "detached" || ended.Recur != "none" || ended.SeriesID != created.SeriesID {
		t.Fatalf("ended series occurrence wrong: %#v", ended)
	}
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"completed":true}`, session)
	if status != http.StatusOK {
		t.Fatalf("complete detached end: %d %s", status, body)
	}
	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	if len(entries) != 1 {
		t.Fatalf("completing ended series spawned occurrences: %#v", entries)
	}
}

func TestCompletedSeriesHistoryCannotChangeRecurrence(t *testing.T) {
	srv, session := newTestServer(t)
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"History guard","type":"task","date":"2026-01-05","recur":"daily"}`, session)
	if status != http.StatusCreated {
		t.Fatalf("create recurring task: %d %s", status, body)
	}
	var created seriesTestEntry
	if err := json.Unmarshal([]byte(body), &created); err != nil {
		t.Fatalf("decode created: %v", err)
	}
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"completed":true}`, session)
	if status != http.StatusOK {
		t.Fatalf("complete recurring task: %d %s", status, body)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"recur":"weekly"}`, session)
	if status != http.StatusBadRequest {
		t.Fatalf("member recurrence edit status = %d, want 400: %s", status, body)
	}
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"title":"Corrected history","recur":"daily"}`, session)
	if status != http.StatusOK {
		t.Fatalf("member factual correction: %d %s", status, body)
	}
	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	head := findSeriesEntry(entries, func(e seriesTestEntry) bool { return e.SeriesRole == "head" })
	if head == nil || head.Title != "History guard" || head.Recur != "daily" {
		t.Fatalf("history correction leaked into series head: %#v", entries)
	}
}

func TestSkipRecurringOccurrenceAndRestoreAsDetached(t *testing.T) {
	srv, session := newTestServer(t)
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Daily review","type":"task","date":"2026-01-05","recur":"daily"}`, session)
	if status != http.StatusCreated {
		t.Fatalf("create recurring task: %d %s", status, body)
	}
	var created seriesTestEntry
	if err := json.Unmarshal([]byte(body), &created); err != nil {
		t.Fatalf("decode created: %v", err)
	}

	status, body = doJSONStatus(t, srv, http.MethodPost, "/api/entries/"+created.ID+"/skip", `{}`, session)
	if status != http.StatusCreated {
		t.Fatalf("skip occurrence: %d %s", status, body)
	}
	var next seriesTestEntry
	if err := json.Unmarshal([]byte(body), &next); err != nil {
		t.Fatalf("decode skip next: %v", err)
	}
	if next.Date != "2026-01-06" || next.SeriesRole != "head" || next.SeriesID != created.SeriesID {
		t.Fatalf("skip continuation wrong: %#v", next)
	}

	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	if findSeriesEntry(entries, func(e seriesTestEntry) bool { return e.ID == created.ID }) != nil {
		t.Fatalf("skipped occurrence still visible: %#v", entries)
	}
	trash := doJSON(t, srv, http.MethodGet, "/api/trash", "", session)
	if !strings.Contains(trash, created.ID) {
		t.Fatalf("skipped occurrence missing from trash: %s", trash)
	}

	status, body = doJSONStatus(t, srv, http.MethodPost, "/api/trash/"+created.ID+"/restore", `{}`, session)
	if status != http.StatusNoContent {
		t.Fatalf("restore skipped occurrence: %d %s", status, body)
	}
	entries = decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	restored := findSeriesEntry(entries, func(e seriesTestEntry) bool { return e.ID == created.ID })
	if restored == nil || restored.SeriesRole != "detached" || restored.Recur != "none" {
		t.Fatalf("restored skip should be detached: %#v in %#v", restored, entries)
	}
	heads := 0
	for _, e := range entries {
		if e.SeriesID == created.SeriesID && e.SeriesRole == "head" {
			heads++
		}
	}
	if heads != 1 {
		t.Fatalf("restore created %d series heads: %#v", heads, entries)
	}
}

func TestLegacyRecurringEntryBootstrapsSeriesOnCompletion(t *testing.T) {
	srv, session := newTestServer(t)
	payload := `{"entries":[{"id":"55555555-5555-5555-5555-555555555555","title":"Legacy recurring","type":"task","date":"2026-01-05","recur":"daily"}]}`
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/restore", payload, session)
	if status != http.StatusOK || !strings.Contains(body, `"restored":1`) {
		t.Fatalf("restore legacy recurring row: %d %s", status, body)
	}

	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/55555555-5555-5555-5555-555555555555", `{"completed":true}`, session)
	if status != http.StatusOK {
		t.Fatalf("complete legacy recurring row: %d %s", status, body)
	}
	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	if len(entries) != 2 {
		t.Fatalf("legacy completion entries: %#v", entries)
	}
	var old, next *seriesTestEntry
	for i := range entries {
		if entries[i].ID == "55555555-5555-5555-5555-555555555555" {
			old = &entries[i]
		} else {
			next = &entries[i]
		}
	}
	if old == nil || next == nil || old.SeriesID == "" || old.SeriesID != next.SeriesID {
		t.Fatalf("legacy rows did not share a bootstrapped series: %#v", entries)
	}
	if old.SeriesRole != "member" || next.SeriesRole != "head" || next.Date != "2026-01-06" || next.Recur != "daily" {
		t.Fatalf("legacy series bootstrap wrong: %#v", entries)
	}
}

func TestSeriesMetadataSurvivesExportRestore(t *testing.T) {
	srv, session := newTestServer(t)
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Portable series","type":"task","date":"2026-01-05","startTime":"08:30","recur":"weekly","remind":10}`, session)
	if status != http.StatusCreated {
		t.Fatalf("create recurring task: %d %s", status, body)
	}
	var created seriesTestEntry
	if err := json.Unmarshal([]byte(body), &created); err != nil {
		t.Fatalf("decode created: %v", err)
	}
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"completed":true}`, session)
	if status != http.StatusOK {
		t.Fatalf("complete recurring task: %d %s", status, body)
	}

	exportedRaw := doJSON(t, srv, http.MethodGet, "/api/export", "", session)
	var exported struct {
		Entries []seriesTestEntry `json:"entries"`
	}
	if err := json.Unmarshal([]byte(exportedRaw), &exported); err != nil {
		t.Fatalf("decode export: %v", err)
	}
	if len(exported.Entries) != 2 {
		t.Fatalf("export series entries = %#v", exported.Entries)
	}
	roles := map[string]bool{}
	for _, entry := range exported.Entries {
		if entry.SeriesID != created.SeriesID {
			t.Fatalf("export lost series id: %#v", exported.Entries)
		}
		roles[entry.SeriesRole] = true
	}
	if !roles["member"] || !roles["head"] {
		t.Fatalf("export lost series roles: %#v", exported.Entries)
	}

	status, body = doJSONStatus(t, srv, http.MethodPost, "/api/auth/register", `{"email":"restore-series@cal.local","password":"test-pass-123"}`, "")
	if status != http.StatusCreated && status != http.StatusOK {
		t.Fatalf("register restore user: %d %s", status, body)
	}
	var reg struct {
		Session string `json:"session"`
	}
	if err := json.Unmarshal([]byte(body), &reg); err != nil || reg.Session == "" {
		t.Fatalf("decode restore user: %s", body)
	}
	// Entry ids are globally unique in one database. Give the imported rows
	// fresh ids, as they would have on another instance, while keeping the
	// shared series id intact.
	mutatedExport := exportedRaw
	sourceEntries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	replacementIDs := []string{
		"66666666-6666-6666-6666-666666666666",
		"77777777-7777-7777-7777-777777777777",
	}
	if len(sourceEntries) != len(replacementIDs) {
		t.Fatalf("source series entries: %#v", sourceEntries)
	}
	for i, entry := range sourceEntries {
		mutatedExport = strings.ReplaceAll(mutatedExport, entry.ID, replacementIDs[i])
	}
	status, body = doJSONStatus(t, srv, http.MethodPost, "/api/restore", mutatedExport, reg.Session)
	if status != http.StatusOK || !strings.Contains(body, `"restored":2`) {
		t.Fatalf("restore series export: %d %s", status, body)
	}

	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", reg.Session))
	if len(entries) != 2 {
		t.Fatalf("restored series entries: %#v", entries)
	}
	roles = map[string]bool{}
	for _, entry := range entries {
		if entry.SeriesID != created.SeriesID || entry.Recur != "weekly" {
			t.Fatalf("restore lost series metadata: %#v", entries)
		}
		roles[entry.SeriesRole] = true
	}
	if !roles["member"] || !roles["head"] {
		t.Fatalf("restored series roles wrong: %#v", entries)
	}
}

func TestEntryToEventSuppressesRecurrenceOutsideSeriesHead(t *testing.T) {
	recur := "weekly"
	head := entryToEvent(store.Entry{Title: "Head", Type: "task", Date: "2026-01-05", Recur: recur, SeriesRole: "head"}, time.UTC)
	if head.Recurrence == nil {
		t.Fatal("series head lost RRULE")
	}
	for _, role := range []string{"member", "detached"} {
		event := entryToEvent(store.Entry{Title: role, Type: "task", Date: "2026-01-05", Recur: recur, SeriesRole: role}, time.UTC)
		if event.Recurrence != nil {
			t.Fatalf("%s occurrence exported RRULE", role)
		}
	}
}
