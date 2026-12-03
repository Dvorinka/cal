package httpapi

// Calendar file import, and rotation of the token behind the subscribable
// calendar feed (/api/feed.ics).

import (
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"cal/apps/api/internal/ical"
	"cal/apps/api/internal/store"

	"github.com/gin-gonic/gin"
)

// importICS accepts a raw .ics body and converts each VEVENT into an entry.
// Imported events keep their date/times and become non-completable "event"
// entries; recurring rules flatten to their occurrences within ±1 year.
func (s *Server) importICS(c *gin.Context) {
	body, err := io.ReadAll(io.LimitReader(c.Request.Body, 4<<20))
	if err != nil {
		c.String(http.StatusBadRequest, "empty body")
		return
	}
	events, err := ical.Parse(string(body))
	if err != nil || len(events) == 0 {
		c.String(http.StatusBadRequest, "no events found in file")
		return
	}
	now := time.Now()
	flat := ical.Expand(events, now.AddDate(-1, 0, 0), now.AddDate(1, 0, 0))
	user := currentUser(c)
	created := 0
	for _, e := range flat {
		input := store.EntryInput{
			Title:   e.Summary,
			Type:    "event",
			Content: strings.TrimSpace(e.Description + "\n" + e.Location),
			Date:    e.Start.Format("2006-01-02"),
		}
		if !e.AllDay {
			input.StartTime = e.Start.Format("15:04")
			input.EndTime = e.End.Format("15:04")
		}
		if e.AlarmMin != nil {
			input.Remind = e.AlarmMin
		}
		if input.Title = strings.TrimSpace(input.Title); input.Title == "" {
			input.Title = "Untitled event"
		}
		if _, err := s.store.CreateEntry(c.Request.Context(), user.ID, input); err != nil {
			log.Printf("import: %v", err)
			continue
		}
		created++
	}
	c.JSON(http.StatusOK, gin.H{"imported": created})
}

func (s *Server) rotateWidgetToken(c *gin.Context) {
	token, err := s.store.RegenerateWidgetToken(c.Request.Context(), currentUser(c).ID)
	if err != nil {
		c.String(http.StatusInternalServerError, "failed")
		return
	}
	c.JSON(http.StatusOK, gin.H{"widgetToken": token})
}
