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

func TestEventTimeOverlap(t *testing.T) {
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
	if err = d.Migrate(db); err != nil {
		t.Fatal(err)
	}

	repo := NewRepo(db, nil, "test-secret")
	ownerID := uuid.New()
	firstRoomID := uuid.New()
	secondRoomID := uuid.New()
	if _, err = db.ExecContext(ctx, `
		INSERT INTO users (id, username, email)
		VALUES ($1, $2, $3)`, ownerID, ownerID.String(), ownerID.String()+"@example.com"); err != nil {
		t.Fatal(err)
	}
	for _, roomID := range []uuid.UUID{firstRoomID, secondRoomID} {
		if _, err = db.ExecContext(ctx, `
			INSERT INTO rooms (id, name, owner_id)
			VALUES ($1, $2, $3)`, roomID, roomID.String(), ownerID); err != nil {
			t.Fatal(err)
		}
	}

	startsAt := time.Now().UTC().Add(3 * time.Hour).Truncate(time.Microsecond)
	req := m.CreateEventReq{
		RoomID:    firstRoomID,
		CreatorID: ownerID,
		Title:     "First",
		StartsAt:  startsAt,
		EndsAt:    startsAt.Add(time.Hour),
		IsFree:    true,
	}
	if _, err = repo.CreateEvent(ctx, req); err != nil {
		t.Fatal(err)
	}

	overlaps := []struct {
		name     string
		startsAt time.Time
		endsAt   time.Time
	}{
		{name: "same interval", startsAt: startsAt, endsAt: startsAt.Add(time.Hour)},
		{name: "inside interval", startsAt: startsAt.Add(10 * time.Minute), endsAt: startsAt.Add(20 * time.Minute)},
		{name: "covers interval", startsAt: startsAt.Add(-time.Hour), endsAt: startsAt.Add(2 * time.Hour)},
		{name: "crosses end", startsAt: startsAt.Add(30 * time.Minute), endsAt: startsAt.Add(90 * time.Minute)},
	}
	for _, overlap := range overlaps {
		t.Run(overlap.name, func(t *testing.T) {
			overlapReq := req
			overlapReq.StartsAt = overlap.startsAt
			overlapReq.EndsAt = overlap.endsAt
			if _, err = repo.CreateEvent(ctx, overlapReq); !errors.Is(err, ErrEventOverlap) {
				t.Fatalf("expected ErrEventOverlap, got %v", err)
			}
		})
	}

	nextReq := req
	nextReq.Title = "Next"
	nextReq.StartsAt = startsAt.Add(time.Hour)
	nextReq.EndsAt = startsAt.Add(2 * time.Hour)
	next, err := repo.CreateEvent(ctx, nextReq)
	if err != nil {
		t.Fatal(err)
	}

	nextReq.StartsAt = startsAt.Add(30 * time.Minute)
	nextReq.EndsAt = startsAt.Add(90 * time.Minute)
	if _, err = repo.UpdateEvent(ctx, next.ID, ownerID, nextReq); !errors.Is(err, ErrEventOverlap) {
		t.Fatalf("expected ErrEventOverlap on update, got %v", err)
	}

	nextReq.Title = "Next updated"
	nextReq.StartsAt = startsAt.Add(time.Hour)
	nextReq.EndsAt = startsAt.Add(2 * time.Hour)
	if _, err = repo.UpdateEvent(ctx, next.ID, ownerID, nextReq); err != nil {
		t.Fatal(err)
	}

	otherRoomReq := req
	otherRoomReq.RoomID = secondRoomID
	if _, err = repo.CreateEvent(ctx, otherRoomReq); err != nil {
		t.Fatal(err)
	}

	dayStart := time.Date(startsAt.Year(), startsAt.Month(), startsAt.Day(), 0, 0, 0, 0, time.UTC)
	busy, err := repo.GetRoomBusyIntervals(ctx, firstRoomID, dayStart, dayStart.AddDate(0, 0, 1))
	if err != nil {
		t.Fatal(err)
	}
	if len(busy) != 2 {
		t.Fatalf("expected two busy intervals in the first room, got %d", len(busy))
	}
	if !busy[0].StartsAt.Equal(startsAt) || !busy[1].StartsAt.Equal(startsAt.Add(time.Hour)) {
		t.Fatalf("unexpected busy intervals: %+v", busy)
	}
	if _, err = repo.GetRoomBusyIntervals(ctx, uuid.New(), dayStart, dayStart.AddDate(0, 0, 1)); !errors.Is(err, ErrRoomNotFound) {
		t.Fatalf("expected ErrRoomNotFound, got %v", err)
	}
}
