package repository

import (
	"context"
	"database/sql"
	"testing"
	"time"

	m "backend/api_server/model"
	d "backend/shared/postgre"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	tcredis "github.com/testcontainers/testcontainers-go/modules/redis"
)

func TestEventAccessInRoomLists(t *testing.T) {
	ctx := context.Background()
	postgres, err := tcpostgres.Run(ctx, "postgres:16-alpine",
		tcpostgres.WithDatabase("test"),
		tcpostgres.WithUsername("test"),
		tcpostgres.WithPassword("test"),
		tcpostgres.BasicWaitStrategies(),
	)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = postgres.Terminate(ctx) })
	dsn, err := postgres.ConnectionString(ctx, "sslmode=disable")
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

	redisContainer, err := tcredis.Run(ctx, "redis:7-alpine")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = redisContainer.Terminate(ctx) })
	redisURI, err := redisContainer.ConnectionString(ctx)
	if err != nil {
		t.Fatal(err)
	}
	redisOpts, err := redis.ParseURL(redisURI)
	if err != nil {
		t.Fatal(err)
	}

	repo := NewRepo(db, redis.NewClient(redisOpts), "test-secret")
	ownerID := uuid.New()
	participantID := uuid.New()
	outsiderID := uuid.New()
	publicRoomID := uuid.New()
	privateRoomID := uuid.New()
	for _, id := range []uuid.UUID{ownerID, participantID, outsiderID} {
		if _, err = db.ExecContext(ctx, `
			INSERT INTO users (id, username, email)
			VALUES ($1, $2, $3)`, id, id.String(), id.String()+"@example.com"); err != nil {
			t.Fatal(err)
		}
	}
	for _, room := range []struct {
		id        uuid.UUID
		name      string
		isPrivate bool
	}{
		{id: publicRoomID, name: "Public", isPrivate: false},
		{id: privateRoomID, name: "Private", isPrivate: true},
	} {
		if _, err = db.ExecContext(ctx, `
			INSERT INTO rooms (id, name, owner_id, is_private)
			VALUES ($1, $2, $3, $4)`, room.id, room.name, ownerID, room.isPrivate); err != nil {
			t.Fatal(err)
		}
	}

	startsAt := time.Now().UTC().Add(2 * time.Hour).Truncate(time.Microsecond)
	event, err := repo.CreateEvent(ctx, m.CreateEventReq{
		RoomID:    publicRoomID,
		CreatorID: ownerID,
		Title:     "Current event",
		StartsAt:  startsAt,
		EndsAt:    startsAt.Add(time.Hour),
		IsFree:    true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.ExecContext(ctx, `
		INSERT INTO bookings (event_id, user_id, status)
		VALUES ($1, $2, 'confirmed')`, event.ID, participantID); err != nil {
		t.Fatal(err)
	}

	roomsFor := func(userID uuid.UUID) map[uuid.UUID]*m.Room {
		rooms, err := repo.GetAllRooms(ctx, userID, "")
		if err != nil {
			t.Fatal(err)
		}
		result := make(map[uuid.UUID]*m.Room, len(rooms))
		for _, room := range rooms {
			result[room.ID] = room
		}
		return result
	}
	if rooms := roomsFor(outsiderID); rooms[publicRoomID].IsPrivate || !rooms[publicRoomID].HasAccess || rooms[privateRoomID].HasAccess {
		t.Fatalf("unexpected initial room access: %+v", rooms)
	}

	if _, err = db.ExecContext(ctx, `
		UPDATE events SET starts_at = $2, ends_at = $3 WHERE id = $1`,
		event.ID, time.Now().UTC().Add(-time.Minute), time.Now().UTC().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	current, allowed, err := repo.CheckCurrentEventAccess(ctx, publicRoomID, participantID)
	if err != nil {
		t.Fatal(err)
	}
	if !current || !allowed {
		t.Fatalf("expected participant access during event: current=%v allowed=%v", current, allowed)
	}
	current, allowed, err = repo.CheckCurrentEventAccess(ctx, publicRoomID, outsiderID)
	if err != nil {
		t.Fatal(err)
	}
	if !current || allowed {
		t.Fatalf("expected outsider denial during event: current=%v allowed=%v", current, allowed)
	}

	if rooms := roomsFor(outsiderID); !rooms[publicRoomID].IsPrivate || rooms[publicRoomID].HasAccess {
		t.Fatalf("room did not close for outsider: %+v", rooms[publicRoomID])
	}
	if rooms := roomsFor(participantID); !rooms[publicRoomID].HasAccess {
		t.Fatalf("participant has no access in room list: %+v", rooms[publicRoomID])
	}

	futureEvent, err := repo.CreateEvent(ctx, m.CreateEventReq{
		RoomID:    publicRoomID,
		CreatorID: ownerID,
		Title:     "Future event",
		StartsAt:  startsAt.Add(2 * time.Hour),
		EndsAt:    startsAt.Add(3 * time.Hour),
		IsFree:    true,
	})
	if err != nil {
		t.Fatal(err)
	}
	dayStart := time.Date(futureEvent.StartsAt.Year(), futureEvent.StartsAt.Month(), futureEvent.StartsAt.Day(), 0, 0, 0, 0, time.UTC)
	events, err := repo.ListEvents(ctx, dayStart, dayStart.AddDate(0, 0, 1), uuid.NullUUID{UUID: publicRoomID, Valid: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 1 || events[0].ID != futureEvent.ID {
		t.Fatalf("started event was not removed from feed: %+v", events)
	}

	if _, err = db.ExecContext(ctx, `UPDATE events SET ends_at = $2 WHERE id = $1`, event.ID, time.Now().UTC().Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	if rooms := roomsFor(outsiderID); rooms[publicRoomID].IsPrivate || !rooms[publicRoomID].HasAccess || rooms[privateRoomID].HasAccess {
		t.Fatalf("original room access was not restored: %+v", rooms)
	}
	current, _, err = repo.CheckCurrentEventAccess(ctx, publicRoomID, outsiderID)
	if err != nil {
		t.Fatal(err)
	}
	if current {
		t.Fatal("finished event is still considered current")
	}
}
