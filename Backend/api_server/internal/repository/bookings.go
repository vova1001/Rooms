package repository

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	m "backend/api_server/model"

	"github.com/google/uuid"
)

var (
	ErrEventNotFound = errors.New("event not found")
	ErrEventStarted  = errors.New("event already started")
	ErrEventFull     = errors.New("event is full")
	ErrAlreadyBooked = errors.New("already booked")

	ErrBookingNotFound = errors.New("booking not found")
	ErrBookingDecided  = errors.New("booking already decided")
)

func (r *PartRepo) JoinEvent(ctx context.Context, eventID, userID uuid.UUID) (m.Booking, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return m.Booking{}, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	var title, currency string
	var startsAt time.Time
	var capacity int
	var priceMinor int64
	var ownerID uuid.UUID
	err = tx.QueryRowContext(ctx, `
		SELECT title, starts_at, capacity, creator_id, price_minor, currency
		FROM events
		WHERE id = $1 AND status = 'active'
		FOR UPDATE`, eventID,
	).Scan(&title, &startsAt, &capacity, &ownerID, &priceMinor, &currency)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return m.Booking{}, ErrEventNotFound
		}
		return m.Booking{}, fmt.Errorf("lock event: %w", err)
	}

	if !startsAt.After(time.Now()) {
		return m.Booking{}, ErrEventStarted
	}

	if capacity > 0 {
		var confirmed int
		err = tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM bookings
			WHERE event_id = $1 AND status = 'confirmed'`, eventID,
		).Scan(&confirmed)
		if err != nil {
			return m.Booking{}, fmt.Errorf("count bookings: %w", err)
		}
		if confirmed >= capacity {
			return m.Booking{}, ErrEventFull
		}
	}

	bookingStatus := "pending"
	if priceMinor > 0 {
		bookingStatus = "confirmed"
	}

	var b m.Booking
	err = tx.QueryRowContext(ctx, `
		INSERT INTO bookings (event_id, user_id, status)
		VALUES ($1, $2, $3)
		ON CONFLICT (event_id, user_id) DO NOTHING
		RETURNING id, event_id, user_id, status, created_at, updated_at`, eventID, userID, bookingStatus,
	).Scan(&b.ID, &b.EventID, &b.UserID, &b.Status, &b.CreatedAt, &b.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return m.Booking{}, ErrAlreadyBooked
		}
		return m.Booking{}, fmt.Errorf("insert booking: %w", err)
	}

	notificationType := "booking_request"
	notificationText := "Новая заявка на событие «" + title + "»"
	if priceMinor > 0 {
		var username string
		if err = tx.QueryRowContext(ctx, `SELECT username FROM users WHERE id = $1`, userID).Scan(&username); err != nil {
			return m.Booking{}, fmt.Errorf("get buyer username: %w", err)
		}
		if err = savePayment(ctx, tx, b.ID, ownerID, priceMinor, currency); err != nil {
			return m.Booking{}, err
		}
		notificationType = "booking_purchased"
		notificationText = username + " купил проход на событие «" + title + "»"
	}

	_, err = tx.ExecContext(ctx, `
		INSERT INTO notifications (user_id, booking_id, type, text)
		VALUES ($1, $2, $3, $4)`,
		ownerID, b.ID, notificationType, notificationText,
	)
	if err != nil {
		return m.Booking{}, fmt.Errorf("insert notification: %w", err)
	}

	if err = tx.Commit(); err != nil {
		return m.Booking{}, fmt.Errorf("commit: %w", err)
	}
	return b, nil
}

func (r *PartRepo) GetUserBookings(ctx context.Context, userID uuid.UUID) ([]m.MyBooking, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT b.id, b.event_id, b.user_id, b.status, b.created_at, b.updated_at,
		       e.id, e.title, e.description, e.starts_at, e.ends_at,
		       e.price_minor, e.currency, e.capacity,
		       r.id, r.name, r.is_private,
		       (SELECT COUNT(*) FROM bookings c WHERE c.event_id = e.id AND c.status = 'confirmed')
		FROM bookings b
		JOIN events e ON e.id = b.event_id
		JOIN rooms r ON r.id = e.room_id
		WHERE b.user_id = $1
		ORDER BY b.created_at DESC`, userID,
	)
	if err != nil {
		return nil, fmt.Errorf("get user bookings: %w", err)
	}
	defer rows.Close()

	bookings := make([]m.MyBooking, 0)
	for rows.Next() {
		var b m.MyBooking
		var isPrivate bool
		if err := rows.Scan(&b.ID, &b.EventID, &b.UserID, &b.Status, &b.CreatedAt, &b.UpdatedAt,
			&b.Event.ID, &b.Event.Title, &b.Event.Description, &b.Event.StartsAt, &b.Event.EndsAt,
			&b.Event.PriceMinor, &b.Event.Currency, &b.Event.Capacity,
			&b.Event.Room.ID, &b.Event.Room.Name, &isPrivate,
			&b.Event.ParticipantsCount); err != nil {
			return nil, fmt.Errorf("scan booking: %w", err)
		}

		b.Event.IsFree = b.Event.PriceMinor == 0
		b.Event.IsFull = b.Event.Capacity > 0 && b.Event.ParticipantsCount >= b.Event.Capacity
		b.Event.Room.Visibility = "open"
		if isPrivate {
			b.Event.Room.Visibility = "closed"
		}
		bookings = append(bookings, b)
	}
	return bookings, rows.Err()
}

func (r *PartRepo) DecideBooking(ctx context.Context, bookingID, ownerID uuid.UUID, status string) (m.Booking, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return m.Booking{}, fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	var eventID, userID uuid.UUID
	var currentStatus, title string
	var capacity int
	var startsAt time.Time
	err = tx.QueryRowContext(ctx, `
		SELECT b.event_id, b.user_id, b.status, e.title, e.capacity, e.starts_at
		FROM bookings b
		JOIN events e ON e.id = b.event_id
		JOIN rooms r ON r.id = e.room_id
		WHERE b.id = $1 AND r.owner_id = $2 AND e.status = 'active'
		FOR UPDATE OF b, e`, bookingID, ownerID,
	).Scan(&eventID, &userID, &currentStatus, &title, &capacity, &startsAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return m.Booking{}, ErrBookingNotFound
		}
		return m.Booking{}, fmt.Errorf("lock booking: %w", err)
	}

	if currentStatus != "pending" {
		return m.Booking{}, ErrBookingDecided
	}
	if !startsAt.After(time.Now()) {
		return m.Booking{}, ErrEventStarted
	}

	if status == "confirmed" && capacity > 0 {
		var confirmed int
		err = tx.QueryRowContext(ctx, `
			SELECT COUNT(*) FROM bookings
			WHERE event_id = $1 AND status = 'confirmed'`, eventID,
		).Scan(&confirmed)
		if err != nil {
			return m.Booking{}, fmt.Errorf("count bookings: %w", err)
		}
		if confirmed >= capacity {
			return m.Booking{}, ErrEventFull
		}
	}

	var b m.Booking
	err = tx.QueryRowContext(ctx, `
		UPDATE bookings
		SET status = $2, updated_at = NOW()
		WHERE id = $1
		RETURNING id, event_id, user_id, status, created_at, updated_at`, bookingID, status,
	).Scan(&b.ID, &b.EventID, &b.UserID, &b.Status, &b.CreatedAt, &b.UpdatedAt)
	if err != nil {
		return m.Booking{}, fmt.Errorf("update booking: %w", err)
	}

	text := "Заявка на событие «" + title + "» отклонена"
	if status == "confirmed" {
		text = "Заявка на событие «" + title + "» принята"
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO notifications (user_id, booking_id, type, text)
		VALUES ($1, $2, $3, $4)`,
		userID, b.ID, "booking_"+status, text,
	)
	if err != nil {
		return m.Booking{}, fmt.Errorf("insert notification: %w", err)
	}

	if err = tx.Commit(); err != nil {
		return m.Booking{}, fmt.Errorf("commit: %w", err)
	}
	return b, nil
}
