package repository

import (
	"context"
	"database/sql"
	"fmt"

	m "backend/api_server/model"

	"github.com/google/uuid"
)

func savePayment(ctx context.Context, tx *sql.Tx, bookingID, recipientID uuid.UUID, amountMinor int64, currency string) error {
	_, err := tx.ExecContext(ctx, `
		INSERT INTO payments (booking_id, recipient_id, amount_minor, currency)
		VALUES ($1, $2, $3, $4)`, bookingID, recipientID, amountMinor, currency)
	if err != nil {
		return fmt.Errorf("save payment: %w", err)
	}
	return nil
}

func (r *PartRepo) GetOwnerBalance(ctx context.Context, ownerID uuid.UUID) (m.Balance, error) {
	var balance m.Balance
	balance.Currency = "RUB"
	if err := r.db.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(amount_minor), 0)
		FROM payments
		WHERE recipient_id = $1`, ownerID).Scan(&balance.TotalMinor); err != nil {
		return m.Balance{}, fmt.Errorf("get owner balance: %w", err)
	}
	return balance, nil
}
