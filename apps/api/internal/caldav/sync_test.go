package caldav

import (
	"testing"
	"time"

	"cal/apps/api/internal/ical"
	"cal/apps/api/internal/store"
)

func TestMultiDayEntryRoundTrip(t *testing.T) {
	endDate := "2026-11-22"
	entry := store.Entry{Title: "Retreat", Type: "event", Date: "2026-11-20", EndDate: &endDate}
	events, err := ical.Parse(encodeEntry(entry, "retreat-1", time.UTC))
	if err != nil || len(events) != 1 {
		t.Fatalf("parse encoded all-day event: %v %#v", err, events)
	}
	roundTripped := entryFrom(events[0])
	if roundTripped.EndDate == nil || *roundTripped.EndDate != endDate {
		t.Fatalf("all-day endDate = %#v, want %s", roundTripped.EndDate, endDate)
	}

	start, end := "22:00", "02:00"
	overnightEnd := "2026-11-21"
	entry = store.Entry{Title: "Overnight", Type: "event", Date: "2026-11-20", EndDate: &overnightEnd, StartTime: &start, EndTime: &end}
	events, err = ical.Parse(encodeEntry(entry, "overnight-1", time.UTC))
	if err != nil || len(events) != 1 {
		t.Fatalf("parse encoded overnight event: %v %#v", err, events)
	}
	roundTripped = entryFrom(events[0])
	if roundTripped.EndDate == nil || *roundTripped.EndDate != overnightEnd {
		t.Fatalf("overnight endDate = %#v, want %s", roundTripped.EndDate, overnightEnd)
	}
	if roundTripped.StartTime == nil || *roundTripped.StartTime != start || roundTripped.EndTime == nil || *roundTripped.EndTime != end {
		t.Fatalf("overnight times = %#v/%#v", roundTripped.StartTime, roundTripped.EndTime)
	}
}
