package repository

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/google/uuid"
)

func (r *PartRepo) GetRoomLock(ctx context.Context, roomID uuid.UUID) (bool, uuid.UUID, sql.NullString, error) {
	var isPrivate bool
	var ownerID uuid.UUID
	var passHash sql.NullString

	err := r.db.QueryRowContext(ctx, `
		SELECT is_private, owner_id, password_hash
		FROM rooms
		WHERE id = $1`, roomID,
	).Scan(&isPrivate, &ownerID, &passHash)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return false, uuid.Nil, sql.NullString{}, ErrRoomNotFound
		}
		return false, uuid.Nil, sql.NullString{}, fmt.Errorf("get room lock: %w", err)
	}
	return isPrivate, ownerID, passHash, nil
}

func (r *PartRepo) CheckCurrentEventAccess(ctx context.Context, roomID, userID uuid.UUID) (bool, bool, error) {
	var current, allowed bool
	err := r.db.QueryRowContext(ctx, `
		SELECT
			EXISTS (
				SELECT 1 FROM events e
				WHERE e.room_id = r.id
				  AND e.status = 'active'
				  AND e.starts_at <= NOW()
				  AND e.ends_at > NOW()
			),
			r.owner_id = $2 OR EXISTS (
				SELECT 1 FROM bookings b
				JOIN events e ON e.id = b.event_id
				WHERE e.room_id = r.id
				  AND e.status = 'active'
				  AND e.starts_at <= NOW()
				  AND e.ends_at > NOW()
				  AND b.user_id = $2
				  AND b.status = 'confirmed'
			)
		FROM rooms r
		WHERE r.id = $1`, roomID, userID).Scan(&current, &allowed)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return false, false, ErrRoomNotFound
		}
		return false, false, fmt.Errorf("check current event access: %w", err)
	}
	return current, allowed, nil
}
