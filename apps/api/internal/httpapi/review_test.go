package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"cal/apps/api/internal/store"
)

func TestCountPersonDatesInRange(t *testing.T) {
	leap := "2000-02-29"
	people := []store.Person{
		{ID: "1", Name: "Ben", Birthday: &leap},
		{ID: "2", Name: "Ana", Dates: []store.PersonDate{{Label: "anniversary", Date: "2010-03-02"}}},
	}
	if got := countPersonDatesInRange(people, "2027-02-28", "2027-03-02"); got != 2 {
		t.Fatalf("countPersonDatesInRange leap window = %d, want 2", got)
	}
	if got := countPersonDatesInRange(people, "2028-02-28", "2028-02-28"); got != 0 {
		t.Fatalf("countPersonDatesInRange before leap day = %d, want 0", got)
	}
	if got := countPersonDatesInRange(people, "2028-02-29", "2028-02-29"); got != 1 {
		t.Fatalf("countPersonDatesInRange leap day = %d, want 1", got)
	}
}

func TestWeeklyReviewIncludesEventsAndPeopleDates(t *testing.T) {
	srv, session := newTestServer(t)
	yesterday := time.Now().AddDate(0, 0, -1)
	today := time.Now().Format(time.DateOnly)
	yesterdayISO := yesterday.Format(time.DateOnly)
	doJSON(t, srv, http.MethodPost, "/api/entries", `{"title":"Dentist","type":"event","date":"`+yesterdayISO+`","startTime":"09:00","endTime":"09:30"}`, session)
	doJSON(t, srv, http.MethodPost, "/api/entries", `{"title":"Journal","type":"note","date":"`+today+`"}`, session)
	birthdayYear := 1990
	if yesterday.Month() == time.February && yesterday.Day() == 29 {
		birthdayYear = 2000
	}
	birthday := fmt.Sprintf("%04d-%02d-%02d", birthdayYear, yesterday.Month(), yesterday.Day())
	doJSON(t, srv, http.MethodPost, "/api/people", `{"name":"Ana","birthday":"`+birthday+`"}`, session)

	raw := doJSON(t, srv, http.MethodGet, "/api/review/week", "", session)
	var review struct {
		Events       int `json:"events"`
		PeopleDates  int `json:"peopleDates"`
		NotesWritten int `json:"notesWritten"`
	}
	if err := json.Unmarshal([]byte(raw), &review); err != nil {
		t.Fatalf("review parse: %v: %s", err, raw)
	}
	if review.Events != 1 || review.PeopleDates != 1 || review.NotesWritten != 1 {
		t.Fatalf("unexpected review counts: %+v raw %s", review, raw)
	}
}

func TestHabitStreakFollowsSeriesAcrossRename(t *testing.T) {
	srv, session := newTestServer(t)
	yesterday := time.Now().AddDate(0, 0, -1).Format(time.DateOnly)
	today := time.Now().Format(time.DateOnly)
	status, body := doJSONStatus(t, srv, http.MethodPost, "/api/entries",
		`{"title":"Stretch","type":"task","date":"`+yesterday+`","recur":"daily","tags":["habit"]}`, session)
	if status != http.StatusCreated {
		t.Fatalf("create habit: %d %s", status, body)
	}
	var created seriesTestEntry
	if err := json.Unmarshal([]byte(body), &created); err != nil {
		t.Fatalf("decode habit: %v", err)
	}
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+created.ID, `{"completed":true}`, session)
	if status != http.StatusOK {
		t.Fatalf("complete habit: %d %s", status, body)
	}

	entries := decodeSeriesEntries(t, doJSON(t, srv, http.MethodGet, "/api/entries", "", session))
	head := findSeriesEntry(entries, func(e seriesTestEntry) bool { return e.SeriesRole == "head" && e.Date == today })
	if head == nil {
		t.Fatalf("habit head missing: %#v", entries)
	}
	status, body = doJSONStatus(t, srv, http.MethodPatch, "/api/entries/"+head.ID,
		`{"title":"Stretch renamed","recurScope":"series"}`, session)
	if status != http.StatusOK {
		t.Fatalf("rename habit series: %d %s", status, body)
	}

	raw := doJSON(t, srv, http.MethodGet, "/api/habits", "", session)
	var habits []struct {
		ID       string `json:"id"`
		Title    string `json:"title"`
		SeriesID string `json:"seriesId"`
		Streak   int    `json:"streak"`
		LastDone string `json:"lastDone"`
	}
	if err := json.Unmarshal([]byte(raw), &habits); err != nil {
		t.Fatalf("decode habits: %v: %s", err, raw)
	}
	if len(habits) != 1 {
		t.Fatalf("habits = %#v, want one", habits)
	}
	got := habits[0]
	if got.ID != head.ID || got.Title != "Stretch renamed" || got.SeriesID != created.SeriesID || got.Streak != 1 || got.LastDone != yesterday {
		t.Fatalf("habit did not follow series across rename: %#v", got)
	}
}
