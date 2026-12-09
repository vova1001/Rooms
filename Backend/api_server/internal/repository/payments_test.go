package repository

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"testing"
	"time"

	m "backend/api_server/model"
	d "backend/shared/postgre"

	"github.com/google/uuid"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
)

func TestPaidEventPurchase(t *testing.T) {
	ctx := context.Background()
	container, err := tcpostgres.Run(ctx, "postgres:16-alpine",
		tcpostgres.WithDatabase("test"),
		tcpostgres.WithUsername("test"),
		tcpostgres.WithPassword("test"),
		tcpostgres.BasicWaitStrategies(),
	)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = container.Terminate(ctx) })

	dsn, err := container.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = d.Migrate(db); err != nil {
		t.Fatal(err)
	}

	repo := NewRepo(db, nil, "test-secret")
	ownerID := uuid.New()
	buyerID := uuid.New()
	secondBuyerID := uuid.New()
	roomID := uuid.New()
	users := []struct {
		id       uuid.UUID
		username string
	}{
		{id: ownerID, username: "owner"},
		{id: buyerID, username: "buyer"},
		{id: secondBuyerID, username: "second buyer"},
	}
	for _, user := range users {
		if _, err = db.ExecContext(ctx, `
			INSERT INTO users (id, username, email)
			VALUES ($1, $2, $3)`, user.id, user.username, user.id.String()+"@example.com"); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = db.ExecContext(ctx, `
		INSERT INTO rooms (id, name, owner_id)
		VALUES ($1, 'Paid room', $2)`, roomID, ownerID); err != nil {
		t.Fatal(err)
	}

	startsAt := time.Now().UTC().Add(3 * time.Hour).Truncate(time.Microsecond)
	paidReq := m.CreateEventReq{
		RoomID:      roomID,
		CreatorID:   ownerID,
		Title:       "Paid event",
		Description: "Paid description",
		StartsAt:    startsAt,
		EndsAt:      startsAt.Add(time.Hour),
		PriceMinor:  150000,
		Capacity:    1,
	}
	paidEvent, err := repo.CreateEvent(ctx, paidReq)
	if err != nil {
		t.Fatal(err)
	}

	booking, err := repo.JoinEvent(ctx, paidEvent.ID, buyerID)
	if err != nil {
		t.Fatal(err)
	}
	if booking.Status != "confirmed" {
		t.Fatalf("expected confirmed booking, got %q", booking.Status)
	}

	var paymentCount int
	var paymentBookingID uuid.UUID
	var recipientID uuid.UUID
	var amountMinor int64
	var currency string
	if err = db.QueryRowContext(ctx, `
		SELECT COUNT(*), booking_id, recipient_id, amount_minor, currency
		FROM payments
		GROUP BY booking_id, recipient_id, amount_minor, currency`).Scan(
		&paymentCount, &paymentBookingID, &recipientID, &amountMinor, &currency,
	); err != nil {
		t.Fatal(err)
	}
	if paymentCount != 1 || paymentBookingID != booking.ID || recipientID != ownerID || amountMinor != paidReq.PriceMinor || currency != "RUB" {
		t.Fatalf("unexpected payment: count=%d booking=%s recipient=%s amount=%d currency=%s", paymentCount, paymentBookingID, recipientID, amountMinor, currency)
	}

	var notificationType, notificationText string
	if err = db.QueryRowContext(ctx, `
		SELECT type, text FROM notifications
		WHERE user_id = $1 AND booking_id = $2`, ownerID, booking.ID).Scan(&notificationType, &notificationText); err != nil {
		t.Fatal(err)
	}
	if notificationType != "booking_purchased" || !strings.Contains(notificationText, "buyer") {
		t.Fatalf("unexpected notification: %s %s", notificationType, notificationText)
	}

	dayStart := time.Date(startsAt.Year(), startsAt.Month(), startsAt.Day(), 0, 0, 0, 0, time.UTC)
	events, err := repo.ListEvents(ctx, dayStart, dayStart.AddDate(0, 0, 1), uuid.NullUUID{UUID: roomID, Valid: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 1 || events[0].ParticipantsCount != 1 || !events[0].IsFull {
		t.Fatalf("paid seat was not counted: %+v", events)
	}

	if _, err = repo.JoinEvent(ctx, paidEvent.ID, secondBuyerID); !errors.Is(err, ErrEventFull) {
		t.Fatalf("expected ErrEventFull, got %v", err)
	}

	updatedReq := paidReq
	updatedReq.PriceMinor = 200000
	if _, err = repo.UpdateEvent(ctx, paidEvent.ID, ownerID, updatedReq); err != nil {
		t.Fatal(err)
	}
	balance, err := repo.GetOwnerBalance(ctx, ownerID)
	if err != nil {
		t.Fatal(err)
	}
	if balance.TotalMinor != paidReq.PriceMinor || balance.Currency != "RUB" {
		t.Fatalf("unexpected owner balance: %+v", balance)
	}

	freeReq := paidReq
	freeReq.Title = "Free event"
	freeReq.StartsAt = startsAt.Add(2 * time.Hour)
	freeReq.EndsAt = startsAt.Add(3 * time.Hour)
	freeReq.PriceMinor = 0
	freeEvent, err := repo.CreateEvent(ctx, freeReq)
	if err != nil {
		t.Fatal(err)
	}
	freeBooking, err := repo.JoinEvent(ctx, freeEvent.ID, buyerID)
	if err != nil {
		t.Fatal(err)
	}
	if freeBooking.Status != "pending" {
		t.Fatalf("expected pending free booking, got %q", freeBooking.Status)
	}
	if err = db.QueryRowContext(ctx, `SELECT type FROM notifications WHERE booking_id = $1`, freeBooking.ID).Scan(&notificationType); err != nil {
		t.Fatal(err)
	}
	if notificationType != "booking_request" {
		t.Fatalf("unexpected free booking notification %q", notificationType)
	}

	var totalPayments int
	if err = db.QueryRowContext(ctx, `SELECT COUNT(*) FROM payments`).Scan(&totalPayments); err != nil {
		t.Fatal(err)
	}
	if totalPayments != 1 {
		t.Fatalf("expected only one successful payment, got %d", totalPayments)
	}

	if err = repo.DeleteEvent(ctx, paidEvent.ID, ownerID); err != nil {
		t.Fatal(err)
	}
	balance, err = repo.GetOwnerBalance(ctx, ownerID)
	if err != nil {
		t.Fatal(err)
	}
	if balance.TotalMinor != paidReq.PriceMinor {
		t.Fatalf("payment history was lost after event deletion: %+v", balance)
	}
}
