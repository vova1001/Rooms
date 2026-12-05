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

func TestUpdateAndDeleteEvent(t *testing.T) {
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
	otherUserID := uuid.New()
	roomID := uuid.New()
	for _, userID := range []uuid.UUID{ownerID, otherUserID} {
		if _, err = db.ExecContext(ctx, `
			INSERT INTO users (id, username, email)
			VALUES ($1, $2, $3)`, userID, userID.String(), userID.String()+"@example.com"); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = db.ExecContext(ctx, `
		INSERT INTO rooms (id, name, owner_id)
		VALUES ($1, 'Test room', $2)`, roomID, ownerID); err != nil {
		t.Fatal(err)
	}

	startsAt := time.Now().UTC().Add(2 * time.Hour).Truncate(time.Microsecond)
	req := m.CreateEventReq{
		RoomID:      roomID,
		CreatorID:   ownerID,
		Title:       "Before",
		Description: "Before description",
		StartsAt:    startsAt,
		EndsAt:      startsAt.Add(time.Hour),
		IsFree:      true,
		Capacity:    5,
	}
	created, err := repo.CreateEvent(ctx, req)
	if err != nil {
		t.Fatal(err)
	}

	req.Title = "After"
	req.Description = "After description"
	req.StartsAt = startsAt.Add(time.Hour)
	req.EndsAt = startsAt.Add(2 * time.Hour)
	req.IsFree = false
	req.PriceMinor = 2500
	req.Capacity = 10

	if _, err = repo.UpdateEvent(ctx, created.ID, otherUserID, req); !errors.Is(err, ErrEventNotFound) {
		t.Fatalf("expected ErrEventNotFound for another user, got %v", err)
	}
	if err = repo.DeleteEvent(ctx, created.ID, otherUserID); !errors.Is(err, ErrEventNotFound) {
		t.Fatalf("expected ErrEventNotFound for another user, got %v", err)
	}

	updated, err := repo.UpdateEvent(ctx, created.ID, ownerID, req)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Title != req.Title || updated.Description != req.Description {
		t.Fatalf("event text was not updated: %+v", updated)
	}
	if !updated.StartsAt.Equal(req.StartsAt) || !updated.EndsAt.Equal(req.EndsAt) {
		t.Fatalf("event time was not updated: %+v", updated)
	}
	if updated.IsFree || updated.PriceMinor != req.PriceMinor || updated.Capacity != req.Capacity {
		t.Fatalf("event price or capacity was not updated: %+v", updated)
	}
	if updated.RoomID != roomID || updated.CreatorID != ownerID {
		t.Fatalf("event ownership changed: %+v", updated)
	}

	if _, err = db.ExecContext(ctx, `
		INSERT INTO bookings (event_id, user_id)
		VALUES ($1, $2)`, created.ID, otherUserID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.ExecContext(ctx, `UPDATE events SET starts_at = $2 WHERE id = $1`, created.ID, time.Now().UTC().Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	if _, err = repo.UpdateEvent(ctx, created.ID, ownerID, req); !errors.Is(err, ErrEventStarted) {
		t.Fatalf("expected ErrEventStarted, got %v", err)
	}

	if err = repo.DeleteEvent(ctx, created.ID, ownerID); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"events", "bookings"} {
		var count int
		if err = db.QueryRowContext(ctx, `SELECT COUNT(*) FROM `+table).Scan(&count); err != nil {
			t.Fatal(err)
		}
		if count != 0 {
			t.Fatalf("expected no rows in %s after deletion, got %d", table, count)
		}
	}
}
