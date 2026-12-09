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

func TestConcurrentEventCreationAtSameTime(t *testing.T) {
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
	roomID := uuid.New()
	if _, err = db.ExecContext(ctx, `
		INSERT INTO users (id, username, email)
		VALUES ($1, 'owner', 'owner@example.com')`, ownerID); err != nil {
		t.Fatal(err)
	}
	if _, err = db.ExecContext(ctx, `
		INSERT INTO rooms (id, name, owner_id)
		VALUES ($1, 'Room', $2)`, roomID, ownerID); err != nil {
		t.Fatal(err)
	}

	startsAt := time.Now().UTC().Add(3 * time.Hour).Truncate(time.Microsecond)
	req := m.CreateEventReq{
		RoomID:    roomID,
		CreatorID: ownerID,
		Title:     "Event",
		StartsAt:  startsAt,
		EndsAt:    startsAt.Add(time.Hour),
		IsFree:    true,
	}

	start := make(chan struct{})
	results := make(chan error, 2)
	for _, title := range []string{"First", "Second"} {
		go func() {
			<-start
			eventReq := req
			eventReq.Title = title
			_, createErr := repo.CreateEvent(ctx, eventReq)
			results <- createErr
		}()
	}
	close(start)

	var succeeded, overlapped int
	for i := 0; i < 2; i++ {
		createErr := <-results
		switch {
		case createErr == nil:
			succeeded++
		case errors.Is(createErr, ErrEventOverlap):
			overlapped++
		default:
			t.Fatalf("unexpected creation error: %v", createErr)
		}
	}
	if succeeded != 1 || overlapped != 1 {
		t.Fatalf("expected one success and one overlap, got success=%d overlap=%d", succeeded, overlapped)
	}

	var eventCount int
	if err = db.QueryRowContext(ctx, `SELECT COUNT(*) FROM events`).Scan(&eventCount); err != nil {
		t.Fatal(err)
	}
	if eventCount != 1 {
		t.Fatalf("expected one event after concurrent creation, got %d", eventCount)
	}
}
