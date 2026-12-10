package service

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	m "backend/api_server/model"

	"github.com/google/uuid"
)

func (s *PartService) CreateEvent(ctx context.Context, req m.CreateEventReq) (m.Event, error) {
	if err := prepareEvent(&req); err != nil {
		return m.Event{}, err
	}
	return s.repo.CreateEvent(ctx, req)
}

func (s *PartService) UpdateEvent(ctx context.Context, eventID, ownerID uuid.UUID, req m.CreateEventReq) (m.Event, error) {
	if err := prepareEvent(&req); err != nil {
		return m.Event{}, err
	}
	return s.repo.UpdateEvent(ctx, eventID, ownerID, req)
}

func (s *PartService) DeleteEvent(ctx context.Context, eventID, ownerID uuid.UUID) error {
	return s.repo.DeleteEvent(ctx, eventID, ownerID)
}

func prepareEvent(req *m.CreateEventReq) error {
	req.Title = strings.TrimSpace(req.Title)
	req.Description = strings.TrimSpace(req.Description)

	if n := utf8.RuneCountInString(req.Title); n == 0 || n > 200 {
		return fmt.Errorf("%w: title must be 1-200 characters", ErrValidation)
	}
	if utf8.RuneCountInString(req.Description) > 2000 {
		return fmt.Errorf("%w: description must be at most 2000 characters", ErrValidation)
	}
	if req.StartsAt.IsZero() {
		return fmt.Errorf("%w: starts_at is required", ErrValidation)
	}
	if req.StartsAt.Before(time.Now()) {
		return fmt.Errorf("%w: starts_at must be in the future", ErrValidation)
	}
	if req.DurationMinutes <= 0 {
		return fmt.Errorf("%w: duration_minutes must be greater than 0", ErrValidation)
	}
	if req.DurationMinutes > 12*60 {
		return fmt.Errorf("%w: event can last at most 12 hours", ErrValidation)
	}
	req.EndsAt = req.StartsAt.Add(time.Duration(req.DurationMinutes) * time.Minute)

	if req.IsFree {
		req.PriceMinor = 0
	} else if req.PriceMinor <= 0 || req.PriceMinor > 100_000_000 {
		return fmt.Errorf("%w: price_minor must be between 1 and 100000000 for a paid event", ErrValidation)
	}

	if req.Capacity < 0 || req.Capacity > 1000 {
		return fmt.Errorf("%w: capacity must be between 0 and 1000 (0 = unlimited)", ErrValidation)
	}

	req.StartsAt = req.StartsAt.UTC()
	req.EndsAt = req.EndsAt.UTC()
	return nil
}

func (s *PartService) GetRoomAvailability(ctx context.Context, roomID uuid.UUID, date, timeZone string) ([]m.EventTimeRange, error) {
	if timeZone == "" {
		timeZone = "UTC"
	}
	loc, err := time.LoadLocation(timeZone)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid time_zone", ErrValidation)
	}
	dayStart, err := time.ParseInLocation("2006-01-02", date, loc)
	if err != nil {
		return nil, fmt.Errorf("%w: date must be YYYY-MM-DD", ErrValidation)
	}
	dayEnd := dayStart.AddDate(0, 0, 1)

	busy, err := s.repo.GetRoomBusyIntervals(ctx, roomID, dayStart, dayEnd)
	if err != nil {
		return nil, err
	}
	for i := range busy {
		if busy[i].StartsAt.Before(dayStart) {
			busy[i].StartsAt = dayStart
		}
		if busy[i].EndsAt.After(dayEnd) {
			busy[i].EndsAt = dayEnd
		}
		busy[i].StartsAt = busy[i].StartsAt.UTC()
		busy[i].EndsAt = busy[i].EndsAt.UTC()
	}

	return freeEventIntervals(dayStart, dayEnd, busy), nil
}

func freeEventIntervals(dayStart, dayEnd time.Time, busy []m.EventTimeRange) []m.EventTimeRange {
	free := make([]m.EventTimeRange, 0)
	cursor := dayStart
	for _, interval := range busy {
		if interval.EndsAt.After(cursor) && interval.StartsAt.After(cursor) {
			free = append(free, m.EventTimeRange{StartsAt: cursor.UTC(), EndsAt: interval.StartsAt.UTC()})
		}
		if interval.EndsAt.After(cursor) {
			cursor = interval.EndsAt
		}
	}
	if cursor.Before(dayEnd) {
		free = append(free, m.EventTimeRange{StartsAt: cursor.UTC(), EndsAt: dayEnd.UTC()})
	}
	return free
}

func (s *PartService) ListEvents(ctx context.Context, date, timeZone, roomID string) ([]m.EventItem, error) {
	if timeZone == "" {
		timeZone = "UTC"
	}
	loc, err := time.LoadLocation(timeZone)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid time_zone", ErrValidation)
	}

	dayStart, err := time.ParseInLocation("2006-01-02", date, loc)
	if err != nil {
		return nil, fmt.Errorf("%w: date must be YYYY-MM-DD", ErrValidation)
	}
	dayEnd := dayStart.AddDate(0, 0, 1)

	var room uuid.NullUUID
	if roomID != "" {
		id, err := uuid.Parse(roomID)
		if err != nil {
			return nil, fmt.Errorf("%w: invalid room_id", ErrValidation)
		}
		room = uuid.NullUUID{UUID: id, Valid: true}
	}

	return s.repo.ListEvents(ctx, dayStart, dayEnd, room)
}

func (s *PartService) JoinEvent(ctx context.Context, eventID, userID uuid.UUID) (m.Booking, error) {
	return s.repo.JoinEvent(ctx, eventID, userID)
}

func (s *PartService) GetUserBookings(ctx context.Context, userID uuid.UUID) ([]m.MyBooking, error) {
	return s.repo.GetUserBookings(ctx, userID)
}

func (s *PartService) GetOwnerEvents(ctx context.Context, ownerID uuid.UUID, roomID string) ([]m.OwnerEvent, error) {
	var room uuid.NullUUID
	if roomID != "" {
		id, err := uuid.Parse(roomID)
		if err != nil {
			return nil, fmt.Errorf("%w: invalid room_id", ErrValidation)
		}
		room = uuid.NullUUID{UUID: id, Valid: true}
	}
	return s.repo.GetOwnerEvents(ctx, ownerID, room)
}

func (s *PartService) CancelBooking(ctx context.Context, bookingID, userID uuid.UUID) error {
	return s.repo.CancelBooking(ctx, bookingID, userID)
}

func (s *PartService) DecideBooking(ctx context.Context, bookingID, ownerID uuid.UUID, status string) (m.Booking, error) {
	if status != "confirmed" && status != "rejected" {
		return m.Booking{}, fmt.Errorf("%w: status must be confirmed or rejected", ErrValidation)
	}
	return s.repo.DecideBooking(ctx, bookingID, ownerID, status)
}
