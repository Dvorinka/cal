package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"

	"cal/apps/api/internal/store"
)

func TestValidSettingsCalendarDensity(t *testing.T) {
	base := store.Settings{Country: "US", Theme: "system", WeekStart: "monday"}
	for _, density := range []string{"", "standard", "comfortable", "compact"} {
		base.CalendarDensity = density
		if !validSettings(base) {
			t.Fatalf("validSettings rejected density %q", density)
		}
	}
	base.CalendarDensity = "dense"
	if validSettings(base) {
		t.Fatal("validSettings accepted an unknown density")
	}
}

func TestSettingsCalendarDensityRoundTrip(t *testing.T) {
	srv, session := newTestServer(t)
	raw := doJSON(t, srv, http.MethodGet, "/api/settings", "", session)
	var settings map[string]any
	if err := json.Unmarshal([]byte(raw), &settings); err != nil {
		t.Fatalf("settings parse: %v: %s", err, raw)
	}
	if settings["calendarDensity"] != "standard" {
		t.Fatalf("default calendarDensity = %v, want standard", settings["calendarDensity"])
	}

	settings["calendarDensity"] = "compact"
	body, err := json.Marshal(settings)
	if err != nil {
		t.Fatal(err)
	}
	updated := doJSON(t, srv, http.MethodPut, "/api/settings", string(body), session)
	var out map[string]any
	if err := json.Unmarshal([]byte(updated), &out); err != nil {
		t.Fatalf("updated settings parse: %v: %s", err, updated)
	}
	if out["calendarDensity"] != "compact" {
		t.Fatalf("updated calendarDensity = %v, want compact: %s", out["calendarDensity"], updated)
	}

	again := doJSON(t, srv, http.MethodGet, "/api/settings", "", session)
	if err := json.Unmarshal([]byte(again), &out); err != nil {
		t.Fatalf("reloaded settings parse: %v: %s", err, again)
	}
	if out["calendarDensity"] != "compact" {
		t.Fatalf("reloaded calendarDensity = %v, want compact", out["calendarDensity"])
	}
}
