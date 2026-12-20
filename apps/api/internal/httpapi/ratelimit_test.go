package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"cal/apps/api/internal/calendar"
)

func exerciseAuthRateLimit(t *testing.T, remoteAddr string) []int {
	t.Helper()
	_, _, st, _ := newTestServerWithStore(t)
	router := New(st, calendar.NewHolidayCache())
	statuses := make([]int, 0, 9)
	for i := 1; i <= 9; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/auth/login", strings.NewReader(`{"email":"not-an-email","password":"x"}`))
		req.RemoteAddr = remoteAddr
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Forwarded-For", fmt.Sprintf("198.51.100.%d", i))
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		statuses = append(statuses, rec.Code)
	}
	return statuses
}

func TestAuthRateLimitIgnoresUntrustedForwardedFor(t *testing.T) {
	statuses := exerciseAuthRateLimit(t, "203.0.113.10:4567")
	for i, status := range statuses[:8] {
		if status == http.StatusTooManyRequests {
			t.Fatalf("request %d limited too early: %v", i+1, statuses)
		}
	}
	if statuses[8] != http.StatusTooManyRequests {
		t.Fatalf("spoofed X-Forwarded-For bypassed the auth rate limit: %v", statuses)
	}
}

func TestAuthRateLimitTrustsLoopbackForwardedFor(t *testing.T) {
	statuses := exerciseAuthRateLimit(t, "127.0.0.1:4567")
	for i, status := range statuses {
		if status == http.StatusTooManyRequests {
			t.Fatalf("request %d unexpectedly limited behind trusted loopback proxy: %v", i+1, statuses)
		}
	}
}
