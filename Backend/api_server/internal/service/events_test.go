package service

import (
	"errors"
	"testing"
	"time"

	m "backend/api_server/model"
)

func TestPrepareEventDuration(t *testing.T) {
	tests := []struct {
		name    string
		minutes int
	}{
		{name: "minimum", minutes: 1},
		{name: "hour and a half", minutes: 90},
		{name: "maximum", minutes: 720},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			startsAt := time.Now().UTC().Add(2 * time.Hour).Truncate(time.Second)
			req := m.CreateEventReq{
				Title:           "  Event  ",
				Description:     "  Description  ",
				StartsAt:        startsAt,
				DurationMinutes: test.minutes,
				IsFree:          true,
				PriceMinor:      100,
				Capacity:        10,
			}

			if err := prepareEvent(&req); err != nil {
				t.Fatal(err)
			}
			expectedEnd := startsAt.Add(time.Duration(test.minutes) * time.Minute)
			if !req.EndsAt.Equal(expectedEnd) {
				t.Fatalf("expected ends_at %s, got %s", expectedEnd, req.EndsAt)
			}
			if req.Title != "Event" || req.Description != "Description" {
				t.Fatalf("event text was not trimmed: %+v", req)
			}
			if req.PriceMinor != 0 {
				t.Fatalf("expected free event price 0, got %d", req.PriceMinor)
			}
		})
	}
}

func TestPrepareEventDurationValidation(t *testing.T) {
	for _, minutes := range []int{-1, 0, 721} {
		req := m.CreateEventReq{
			Title:           "Event",
			StartsAt:        time.Now().UTC().Add(2 * time.Hour),
			DurationMinutes: minutes,
			IsFree:          true,
		}

		if err := prepareEvent(&req); !errors.Is(err, ErrValidation) {
			t.Fatalf("duration %d: expected ErrValidation, got %v", minutes, err)
		}
	}
}
