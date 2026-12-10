package repository

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	m "backend/api_server/model"

	"github.com/google/uuid"
	"github.com/lib/pq"
)

var (
	ErrRoomNotFound = errors.New("room not found")
	ErrEventOverlap = errors.New("event overlaps another event")
)

func hasEventOverlap(ctx context.Context, tx *sql.Tx, roomID uuid.UUID, eventID uuid.NullUUID, startsAt, endsAt time.Time) (bool, error) {
	var overlap bool
	err := tx.QueryRowContext(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM events
			WHERE room_id = $1
			  AND status = 'active'
			  AND ($2::uuid IS NULL OR id <> $2)
			  AND starts_at < $4
			  AND ends_at > $3
		)`, roomID, eventID, startsAt, endsAt).Scan(&overlap)
	return overlap, err
}

func (r *PartRepo) CreateEvent(ctx context.Context, req m.CreateEventReq) (m.Event, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return m.Event{}, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	var roomID uuid.UUID
	err = tx.QueryRowContext(ctx, `
		SELECT id FROM rooms
		WHERE id = $1 AND owner_id = $2
		FOR UPDATE`, req.RoomID, req.CreatorID).Scan(&roomID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return m.Event{}, ErrRoomNotFound
		}
		return m.Event{}, fmt.Errorf("lock room: %w", err)
	}

	overlap, err := hasEventOverlap(ctx, tx, roomID, uuid.NullUUID{}, req.StartsAt, req.EndsAt)
	if err != nil {
		return m.Event{}, fmt.Errorf("check event overlap: %w", err)
	}
	if overlap {
		return m.Event{}, ErrEventOverlap
	}

	var ev m.Event
	err = tx.QueryRowContext(ctx, `
		INSERT INTO events (room_id, creator_id, title, description, starts_at, ends_at, price_minor, capacity)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id, room_id, creator_id, title, description, starts_at, ends_at, price_minor, currency, capacity, status, created_at`,
		roomID, req.CreatorID, req.Title, req.Description, req.StartsAt, req.EndsAt, req.PriceMinor, req.Capacity,
	).Scan(&ev.ID, &ev.RoomID, &ev.CreatorID, &ev.Title, &ev.Description,
		&ev.StartsAt, &ev.EndsAt, &ev.PriceMinor, &ev.Currency, &ev.Capacity, &ev.Status, &ev.CreatedAt)
	if err != nil {
		return m.Event{}, fmt.Errorf("create event: %w", err)
	}

	if err = tx.Commit(); err != nil {
		return m.Event{}, fmt.Errorf("commit: %w", err)
	}
	ev.IsFree = ev.PriceMinor == 0
	return ev, nil
}

func (r *PartRepo) UpdateEvent(ctx context.Context, eventID, ownerID uuid.UUID, req m.CreateEventReq) (m.Event, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return m.Event{}, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	var roomID uuid.UUID
	var startsAt time.Time
	err = tx.QueryRowContext(ctx, `
		SELECT e.room_id, e.starts_at
		FROM events e
		JOIN rooms r ON r.id = e.room_id
		WHERE e.id = $1 AND r.owner_id = $2 AND e.status = 'active'
		FOR UPDATE OF r, e`, eventID, ownerID).Scan(&roomID, &startsAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return m.Event{}, ErrEventNotFound
		}
		return m.Event{}, fmt.Errorf("lock event: %w", err)
	}
	if !startsAt.After(time.Now()) {
		return m.Event{}, ErrEventStarted
	}

	overlap, err := hasEventOverlap(ctx, tx, roomID, uuid.NullUUID{UUID: eventID, Valid: true}, req.StartsAt, req.EndsAt)
	if err != nil {
		return m.Event{}, fmt.Errorf("check event overlap: %w", err)
	}
	if overlap {
		return m.Event{}, ErrEventOverlap
	}

	var ev m.Event
	err = tx.QueryRowContext(ctx, `
		UPDATE events
		SET title = $2, description = $3, starts_at = $4, ends_at = $5, price_minor = $6, capacity = $7
		WHERE id = $1
		RETURNING id, room_id, creator_id, title, description, starts_at, ends_at, price_minor, currency, capacity, status, created_at`,
		eventID, req.Title, req.Description, req.StartsAt, req.EndsAt, req.PriceMinor, req.Capacity,
	).Scan(&ev.ID, &ev.RoomID, &ev.CreatorID, &ev.Title, &ev.Description,
		&ev.StartsAt, &ev.EndsAt, &ev.PriceMinor, &ev.Currency, &ev.Capacity, &ev.Status, &ev.CreatedAt)
	if err != nil {
		return m.Event{}, fmt.Errorf("update event: %w", err)
	}

	if err = tx.Commit(); err != nil {
		return m.Event{}, fmt.Errorf("commit: %w", err)
	}
	ev.IsFree = ev.PriceMinor == 0
	return ev, nil
}

func (r *PartRepo) DeleteEvent(ctx context.Context, eventID, ownerID uuid.UUID) error {
	res, err := r.db.ExecContext(ctx, `
		DELETE FROM events e
		USING rooms r
		WHERE e.id = $1 AND r.id = e.room_id AND r.owner_id = $2`, eventID, ownerID)
	if err != nil {
		return fmt.Errorf("delete event: %w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrEventNotFound
	}
	return nil
}

func (r *PartRepo) GetRoomBusyIntervals(ctx context.Context, roomID uuid.UUID, dayStart, dayEnd time.Time) ([]m.EventTimeRange, error) {
	var exists bool
	if err := r.db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM rooms WHERE id = $1)`, roomID).Scan(&exists); err != nil {
		return nil, fmt.Errorf("check room: %w", err)
	}
	if !exists {
		return nil, ErrRoomNotFound
	}

	rows, err := r.db.QueryContext(ctx, `
		SELECT starts_at, ends_at
		FROM events
		WHERE room_id = $1
		  AND status = 'active'
		  AND starts_at < $3
		  AND ends_at > $2
		ORDER BY starts_at`, roomID, dayStart, dayEnd)
	if err != nil {
		return nil, fmt.Errorf("get room busy intervals: %w", err)
	}
	defer rows.Close()

	intervals := make([]m.EventTimeRange, 0)
	for rows.Next() {
		var interval m.EventTimeRange
		if err := rows.Scan(&interval.StartsAt, &interval.EndsAt); err != nil {
			return nil, fmt.Errorf("scan room busy interval: %w", err)
		}
		intervals = append(intervals, interval)
	}
	return intervals, rows.Err()
}

func (r *PartRepo) ListEvents(ctx context.Context, dayStart, dayEnd time.Time, roomID uuid.NullUUID) ([]m.EventItem, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT e.id, e.title, e.description, e.starts_at, e.ends_at,
		       e.price_minor, e.currency, e.capacity,
		       r.id, r.name, r.is_private,
		       (SELECT COUNT(*) FROM bookings b WHERE b.event_id = e.id AND b.status = 'confirmed')
		FROM events e
		JOIN rooms r ON r.id = e.room_id
		WHERE e.status = 'active'
		  AND e.starts_at > NOW()
		  AND e.starts_at < $2 AND e.ends_at > $1
		  AND ($3::uuid IS NULL OR e.room_id = $3)
		ORDER BY e.starts_at`,
		dayStart, dayEnd, roomID,
	)
	if err != nil {
		return nil, fmt.Errorf("list events: %w", err)
	}
	defer rows.Close()

	events := make([]m.EventItem, 0)
	for rows.Next() {
		var ev m.EventItem
		var isPrivate bool
		if err := rows.Scan(&ev.ID, &ev.Title, &ev.Description, &ev.StartsAt, &ev.EndsAt,
			&ev.PriceMinor, &ev.Currency, &ev.Capacity,
			&ev.Room.ID, &ev.Room.Name, &isPrivate,
			&ev.ParticipantsCount); err != nil {
			return nil, fmt.Errorf("scan event: %w", err)
		}

		ev.IsFree = ev.PriceMinor == 0
		ev.IsFull = ev.Capacity > 0 && ev.ParticipantsCount >= ev.Capacity
		ev.Room.Visibility = "open"
		if isPrivate {
			ev.Room.Visibility = "closed"
		}
		events = append(events, ev)
	}
	return events, rows.Err()
}

func (r *PartRepo) GetOwnerEvents(ctx context.Context, ownerID uuid.UUID, roomID uuid.NullUUID) ([]m.OwnerEvent, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT e.id, e.title, e.description, e.starts_at, e.ends_at,
		       e.price_minor, e.currency, e.capacity, e.status,
		       r.id, r.name, r.is_private,
		       (SELECT COUNT(*) FROM bookings b WHERE b.event_id = e.id AND b.status = 'confirmed')
		FROM events e
		JOIN rooms r ON r.id = e.room_id
		WHERE r.owner_id = $1
		  AND ($2::uuid IS NULL OR e.room_id = $2)
		ORDER BY e.starts_at DESC`, ownerID, roomID,
	)
	if err != nil {
		return nil, fmt.Errorf("get owner events: %w", err)
	}
	defer rows.Close()

	events := make([]m.OwnerEvent, 0)
	eventIDs := make([]uuid.UUID, 0)
	for rows.Next() {
		var ev m.OwnerEvent
		var isPrivate bool
		if err := rows.Scan(&ev.ID, &ev.Title, &ev.Description, &ev.StartsAt, &ev.EndsAt,
			&ev.PriceMinor, &ev.Currency, &ev.Capacity, &ev.Status,
			&ev.Room.ID, &ev.Room.Name, &isPrivate,
			&ev.ParticipantsCount); err != nil {
			return nil, fmt.Errorf("scan owner event: %w", err)
		}
		ev.IsFree = ev.PriceMinor == 0
		ev.IsFull = ev.Capacity > 0 && ev.ParticipantsCount >= ev.Capacity
		ev.Room.Visibility = "open"
		if isPrivate {
			ev.Room.Visibility = "closed"
		}
		ev.Bookings = make([]m.BookingRequest, 0)

		events = append(events, ev)
		eventIDs = append(eventIDs, ev.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("owner events rows: %w", err)
	}
	if len(events) == 0 {
		return events, nil
	}

	rows, err = r.db.QueryContext(ctx, `
		SELECT b.id, b.event_id, b.user_id, b.status, b.created_at, b.updated_at,
		       u.username, COALESCE(u.avatar, '')
		FROM bookings b
		JOIN users u ON u.id = b.user_id
		WHERE b.event_id = ANY($1)
		ORDER BY b.created_at`, pq.Array(eventIDs),
	)
	if err != nil {
		return nil, fmt.Errorf("get owner bookings: %w", err)
	}
	defer rows.Close()

	bookingsByEvent := make(map[uuid.UUID][]m.BookingRequest)
	for rows.Next() {
		var br m.BookingRequest
		if err := rows.Scan(&br.ID, &br.EventID, &br.UserID, &br.Status, &br.CreatedAt, &br.UpdatedAt,
			&br.Username, &br.Avatar); err != nil {
			return nil, fmt.Errorf("scan owner booking: %w", err)
		}
		bookingsByEvent[br.EventID] = append(bookingsByEvent[br.EventID], br)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("owner bookings rows: %w", err)
	}

	for i := range events {
		if bs, ok := bookingsByEvent[events[i].ID]; ok {
			events[i].Bookings = bs
		}
	}
	return events, nil
}
