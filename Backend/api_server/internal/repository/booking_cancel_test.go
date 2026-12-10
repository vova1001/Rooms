package repository

import (
	"context"
	"database/sql"
	"errors"
	"testing"
	"time"

	m "backend/api_server/model"
	d "backend/shared/postgre"

	"github.com/google/uuid"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
)

func TestCancelBooking(t *testing.T) {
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
	userID := uuid.New()
	roomID := uuid.New()
	for _, id := range []uuid.UUID{ownerID, userID} {
		if _, err = db.ExecContext(ctx, `
			INSERT INTO users (id, username, email)
			VALUES ($1, $2, $3)`, id, id.String(), id.String()+"@example.com"); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = db.ExecContext(ctx, `
		INSERT INTO rooms (id, name, owner_id)
		VALUES ($1, 'Room', $2)`, roomID, ownerID); err != nil {
		t.Fatal(err)
	}

	startsAt := time.Now().UTC().Add(3 * time.Hour).Truncate(time.Microsecond)
	freeEvent, err := repo.CreateEvent(ctx, m.CreateEventReq{
		RoomID:    roomID,
		CreatorID: ownerID,
		Title:     "Free event",
		StartsAt:  startsAt,
		EndsAt:    startsAt.Add(time.Hour),
		IsFree:    true,
		Capacity:  1,
	})
	if err != nil {
		t.Fatal(err)
	}
	booking, err := repo.JoinEvent(ctx, freeEvent.ID, userID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = repo.DecideBooking(ctx, booking.ID, ownerID, "confirmed"); err != nil {
		t.Fatal(err)
	}

	if err = repo.CancelBooking(ctx, booking.ID, ownerID); !errors.Is(err, ErrBookingNotFound) {
		t.Fatalf("expected ErrBookingNotFound for another user, got %v", err)
	}
	if err = repo.CancelBooking(ctx, booking.ID, userID); err != nil {
		t.Fatal(err)
	}

	var bookingCount int
	if err = db.QueryRowContext(ctx, `SELECT COUNT(*) FROM bookings WHERE id = $1`, booking.ID).Scan(&bookingCount); err != nil {
		t.Fatal(err)
	}
	if bookingCount != 0 {
		t.Fatal("cancelled booking still exists")
	}
	var notificationType string
	if err = db.QueryRowContext(ctx, `SELECT type FROM notifications WHERE user_id = $1 AND type = 'booking_cancelled'`, ownerID).Scan(&notificationType); err != nil {
		t.Fatal(err)
	}
	if notificationType != "booking_cancelled" {
		t.Fatalf("unexpected notification type %q", notificationType)
	}

	dayStart := time.Date(startsAt.Year(), startsAt.Month(), startsAt.Day(), 0, 0, 0, 0, time.UTC)
	events, err := repo.ListEvents(ctx, dayStart, dayStart.AddDate(0, 0, 1), uuid.NullUUID{UUID: roomID, Valid: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 1 || events[0].ParticipantsCount != 0 || events[0].IsFull {
		t.Fatalf("cancelled seat was not released: %+v", events)
	}

	booking, err = repo.JoinEvent(ctx, freeEvent.ID, userID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.ExecContext(ctx, `UPDATE events SET starts_at = $2 WHERE id = $1`, freeEvent.ID, time.Now().UTC().Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err = repo.CancelBooking(ctx, booking.ID, userID); !errors.Is(err, ErrEventStarted) {
		t.Fatalf("expected ErrEventStarted, got %v", err)
	}

	paidEvent, err := repo.CreateEvent(ctx, m.CreateEventReq{
		RoomID:     roomID,
		CreatorID:  ownerID,
		Title:      "Paid event",
		StartsAt:   startsAt.Add(2 * time.Hour),
		EndsAt:     startsAt.Add(3 * time.Hour),
		PriceMinor: 1000,
		Capacity:   1,
	})
	if err != nil {
		t.Fatal(err)
	}
	paidBooking, err := repo.JoinEvent(ctx, paidEvent.ID, userID)
	if err != nil {
		t.Fatal(err)
	}
	if err = repo.CancelBooking(ctx, paidBooking.ID, userID); !errors.Is(err, ErrPaidBookingCancellation) {
		t.Fatalf("expected ErrPaidBookingCancellation, got %v", err)
	}
}
