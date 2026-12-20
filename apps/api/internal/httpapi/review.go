package httpapi

// Weekly review: a computed digest of the last 7 days — done count, slipped
// tasks, notes written, busiest day, and the completion streak.

import (
	"context"
	"net/http"
	"sort"
	"time"

	"cal/apps/api/internal/store"

	"github.com/gin-gonic/gin"
)

func (s *Server) weeklyReview(c *gin.Context) {
	userID := currentUser(c).ID
	out, err := s.weekReview(c.Request.Context(), userID)
	if err != nil {
		c.String(http.StatusInternalServerError, "failed")
		return
	}
	c.JSON(http.StatusOK, out)
}

// weekReview computes the digest — shared by the HTTP route and MCP tool.
func (s *Server) weekReview(ctx context.Context, userID string) (gin.H, error) {
	now := time.Now()
	from := now.AddDate(0, 0, -6).Format(time.DateOnly)
	to := now.Format(time.DateOnly)
	entries, err := s.store.ListEntries(ctx, userID, from, to, "")
	if err != nil {
		return nil, err
	}
	// Slipped tasks may predate the window — look back further for open tasks.
	older, err := s.store.ListEntries(ctx, userID, "", from, "")
	if err != nil {
		return nil, err
	}

	done := 0
	slipped := 0
	notes := 0
	events := 0
	perDay := map[string]int{}
	// Streak: consecutive days (ending today or yesterday) with ≥1 completion.
	completedDays := map[string]bool{}
	for _, e := range entries {
		if e.Type == "note" {
			notes++
		}
		if e.Type == "event" {
			events++
		}
		if e.Type == "task" && e.Completed {
			done++
			perDay[e.Date]++
			completedDays[e.Date] = true
		}
	}
	for _, e := range older {
		if e.Type == "task" && !e.Completed && e.Date < to {
			slipped++
		}
	}
	people, err := s.store.ListPeople(ctx, userID)
	if err != nil {
		return nil, err
	}
	peopleDates := countPersonDatesInRange(people, from, to)
	streak := 0
	for d := now; ; d = d.AddDate(0, 0, -1) {
		key := d.Format(time.DateOnly)
		if completedDays[key] {
			streak++
			continue
		}
		// Today may legitimately have none yet — don't break on it.
		if key == to {
			continue
		}
		break
	}
	busiest, busiestCount := "", 0
	for day, n := range perDay {
		if n > busiestCount {
			busiest, busiestCount = day, n
		}
	}
	return gin.H{
		"from":         from,
		"to":           to,
		"tasksDone":    done,
		"tasksSlipped": slipped,
		"notesWritten": notes,
		"events":       events,
		"peopleDates":  peopleDates,
		"streak":       streak,
		"busiestDay":   busiest,
		"busiestCount": busiestCount,
		"perDay":       perDay,
	}, nil
}

// countPersonDatesInRange expands birthdays and named yearly dates into the
// inclusive review window. Feb 29 falls back to Feb 28 outside leap years,
// matching the calendar and reminder surfaces.
func countPersonDatesInRange(people []store.Person, from, to string) int {
	start, err := time.Parse(time.DateOnly, from)
	if err != nil {
		return 0
	}
	end, err := time.Parse(time.DateOnly, to)
	if err != nil {
		return 0
	}
	count := 0
	add := func(raw string) {
		day, err := time.Parse(time.DateOnly, raw)
		if err != nil {
			return
		}
		for year := start.Year(); year <= end.Year(); year++ {
			occ := time.Date(year, day.Month(), day.Day(), 0, 0, 0, 0, time.UTC)
			if occ.Month() != day.Month() {
				occ = time.Date(year, day.Month(), day.Day()-1, 0, 0, 0, 0, time.UTC)
			}
			if !occ.Before(start) && !occ.After(end) {
				count++
			}
		}
	}
	for _, person := range people {
		if person.Birthday != nil {
			add(*person.Birthday)
		}
		for _, date := range person.Dates {
			add(date.Date)
		}
	}
	return count
}

// habitStreaks returns current streaks for recurring tasks tagged "habit".
// A streak counts consecutive periods (day/week/month/year) where at least
// one occurrence was completed.
func (s *Server) habitStreaks(c *gin.Context) {
	out, err := s.habitStreakList(c.Request.Context(), currentUser(c).ID)
	if err != nil {
		c.String(http.StatusInternalServerError, "failed")
		return
	}
	c.JSON(http.StatusOK, out)
}

type habit struct {
	ID       string  `json:"id"`
	Title    string  `json:"title"`
	Recur    string  `json:"recur"`
	SeriesID *string `json:"seriesId,omitempty"`
	Streak   int     `json:"streak"`
	LastDone string  `json:"lastDone,omitempty"`
}

// habitStreakList computes streaks — shared by the HTTP route and MCP tool.
func (s *Server) habitStreakList(ctx context.Context, userID string) ([]habit, error) {
	entries, err := s.store.ListEntries(ctx, userID, "", "", "")
	if err != nil {
		return nil, err
	}

	// Series rows keep one identity across series-scoped title/recurrence
	// edits. Pre-series rows fall back to the historical title+rule grouping.
	keyFor := func(e store.Entry) string {
		if e.SeriesID != nil && *e.SeriesID != "" {
			return "series:" + *e.SeriesID
		}
		return "legacy:" + e.Title + "\x00" + e.Recur
	}
	type group struct {
		rows []store.Entry
		done map[string]bool
	}
	groups := map[string]*group{}
	for _, e := range entries {
		if e.Type != "task" {
			continue
		}
		key := keyFor(e)
		if groups[key] == nil {
			groups[key] = &group{done: map[string]bool{}}
		}
		groups[key].rows = append(groups[key].rows, e)
		if e.Completed {
			groups[key].done[e.Date] = true
		}
	}

	out := []habit{}
	for _, g := range groups {
		var representative *store.Entry
		var legacy *store.Entry
		hasSeriesMetadata := false
		for i := range g.rows {
			row := &g.rows[i]
			if row.SeriesID != nil {
				hasSeriesMetadata = true
			}
			if row.SeriesRole == "head" {
				representative = row
				break
			}
			if legacy == nil && row.Recur != "none" {
				legacy = row
			}
		}
		if representative == nil {
			// Ended/deleted series no longer have a live habit to check off.
			// Rows imported before series metadata still use the legacy path.
			if hasSeriesMetadata {
				continue
			}
			representative = legacy
		}
		if representative == nil || representative.Recur == "none" || !hasTag(representative.Tags, "habit") {
			continue
		}

		streak := 0
		lastDone := ""
		d := time.Now()
		step := recurStep(representative.Recur)
		for i := 0; i < 400; i++ {
			day := d.Format(time.DateOnly)
			if g.done[day] {
				streak++
				if lastDone == "" {
					lastDone = day
				}
			} else if streak == 0 && day == time.Now().Format(time.DateOnly) {
				// Today unfinished doesn't break the streak.
			} else {
				break
			}
			d = d.AddDate(step.years, step.months, step.days)
		}
		out = append(out, habit{
			ID: representative.ID, Title: representative.Title, Recur: representative.Recur,
			SeriesID: representative.SeriesID, Streak: streak, LastDone: lastDone,
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Streak > out[j].Streak })
	return out, nil
}

type step struct{ years, months, days int }

func recurStep(recur string) step {
	switch recur {
	case "daily":
		return step{days: -1}
	case "weekly":
		return step{days: -7}
	case "monthly":
		return step{months: -1}
	case "yearly":
		return step{years: -1}
	}
	return step{days: -1}
}

func hasTag(tags []string, want string) bool {
	for _, t := range tags {
		if t == want {
			return true
		}
	}
	return false
}

// activityMap returns date → entry count for the last N days — the Today
// page renders it as a contributions-style heatmap.
func (s *Server) activityMap(c *gin.Context) {
	rows, err := s.store.Activity(c.Request.Context(), currentUser(c).ID, 120)
	if err != nil {
		c.String(http.StatusInternalServerError, "failed")
		return
	}
	c.JSON(http.StatusOK, rows)
}
