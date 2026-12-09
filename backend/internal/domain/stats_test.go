package domain

import (
	"testing"
	"time"
)

func TestStatsDayBoundary(t *testing.T) {
	for _, c := range []struct{ now, closed, next string }{
		{"2026-03-10T13:59:59Z", "2026-03-09", "2026-03-10T14:00:00Z"}, // 16:59:59 in Moscow
		{"2026-03-10T14:00:00Z", "2026-03-10", "2026-03-11T14:00:00Z"}, // 17:00:00
		{"2026-03-10T22:30:00Z", "2026-03-10", "2026-03-11T14:00:00Z"}, // already the 11th in Moscow
	} {
		now, err := time.Parse(time.RFC3339, c.now)
		if err != nil {
			t.Fatal(err)
		}
		if got := StatsClosedDay(now).Format(time.DateOnly); got != c.closed {
			t.Errorf("StatsClosedDay(%s) = %s, want %s", c.now, got, c.closed)
		}
		if got := NextStatsCut(now).UTC().Format(time.RFC3339); got != c.next {
			t.Errorf("NextStatsCut(%s) = %s, want %s", c.now, got, c.next)
		}
	}
}
