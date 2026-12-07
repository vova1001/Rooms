package service

import (
	"testing"
	"time"

	m "backend/api_server/model"
)

func TestFreeEventIntervals(t *testing.T) {
	dayStart := time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC)
	dayEnd := dayStart.AddDate(0, 0, 1)
	busy := []m.EventTimeRange{
		{StartsAt: dayStart.Add(10 * time.Hour), EndsAt: dayStart.Add(12 * time.Hour)},
		{StartsAt: dayStart.Add(11 * time.Hour), EndsAt: dayStart.Add(13 * time.Hour)},
		{StartsAt: dayStart.Add(15 * time.Hour), EndsAt: dayStart.Add(16 * time.Hour)},
	}

	free := freeEventIntervals(dayStart, dayEnd, busy)
	expected := []m.EventTimeRange{
		{StartsAt: dayStart, EndsAt: dayStart.Add(10 * time.Hour)},
		{StartsAt: dayStart.Add(13 * time.Hour), EndsAt: dayStart.Add(15 * time.Hour)},
		{StartsAt: dayStart.Add(16 * time.Hour), EndsAt: dayEnd},
	}
	if len(free) != len(expected) {
		t.Fatalf("expected %d free intervals, got %d", len(expected), len(free))
	}
	for i := range expected {
		if !free[i].StartsAt.Equal(expected[i].StartsAt) || !free[i].EndsAt.Equal(expected[i].EndsAt) {
			t.Fatalf("unexpected free interval %d: %+v", i, free[i])
		}
	}
}

func TestFreeEventIntervalsWithoutEvents(t *testing.T) {
	dayStart := time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC)
	free := freeEventIntervals(dayStart, dayStart.AddDate(0, 0, 1), nil)
	if len(free) != 1 {
		t.Fatalf("expected one free interval, got %d", len(free))
	}
	if !free[0].StartsAt.Equal(dayStart) || !free[0].EndsAt.Equal(dayStart.AddDate(0, 0, 1)) {
		t.Fatalf("unexpected free interval: %+v", free[0])
	}
}
