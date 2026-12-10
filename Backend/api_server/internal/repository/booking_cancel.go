package repository

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
)

var ErrPaidBookingCancellation = errors.New("paid booking cannot be cancelled")

func (r *PartRepo) CancelBooking(ctx context.Context, bookingID, userID uuid.UUID) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()

	var ownerID uuid.UUID
	var startsAt time.Time
	var priceMinor int64
	var title, username string
	err = tx.QueryRowContext(ctx, `
		SELECT e.creator_id, e.starts_at, e.price_minor, e.title, u.username
		FROM bookings b
		JOIN events e ON e.id = b.event_id
		JOIN users u ON u.id = b.user_id
		WHERE b.id = $1 AND b.user_id = $2 AND e.status = 'active'
		FOR UPDATE OF b, e`, bookingID, userID,
	).Scan(&ownerID, &startsAt, &priceMinor, &title, &username)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrBookingNotFound
		}
		return fmt.Errorf("lock booking: %w", err)
	}
	if !startsAt.After(time.Now()) {
		return ErrEventStarted
	}
	if priceMinor > 0 {
		return ErrPaidBookingCancellation
	}

	if _, err = tx.ExecContext(ctx, `DELETE FROM bookings WHERE id = $1`, bookingID); err != nil {
		return fmt.Errorf("delete booking: %w", err)
	}
	_, err = tx.ExecContext(ctx, `
		INSERT INTO notifications (user_id, booking_id, type, text)
		VALUES ($1, NULL, 'booking_cancelled', $2)`,
		ownerID, username+" отменил участие в событии «"+title+"»",
	)
	if err != nil {
		return fmt.Errorf("insert notification: %w", err)
	}
	return tx.Commit()
}
