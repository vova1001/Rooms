package repository

import (
	"context"
	"database/sql"
	"testing"
	"time"

	d "backend/shared/postgre"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	tcredis "github.com/testcontainers/testcontainers-go/modules/redis"
)

func TestGetAllRoomsSkipsStaleRedisUsers(t *testing.T) {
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
	rdb := redis.NewClient(redisOpts)
	defer rdb.Close()

	repo := NewRepo(db, rdb, "test-secret")
	ownerID := uuid.New()
	if _, err = db.ExecContext(ctx, `
		INSERT INTO users (id, username, email)
		VALUES ($1, 'owner', 'owner@example.com')`, ownerID); err != nil {
		t.Fatal(err)
	}
	room, err := repo.CreateRoom(ctx, "Room", ownerID)
	if err != nil {
		t.Fatal(err)
	}

	validUserID := uuid.New()
	invalidTimeUserID := uuid.New()
	if err = rdb.SAdd(ctx, "room:"+room.ID.String()+":users", "missing-user", "invalid-user", invalidTimeUserID.String(), validUserID.String()).Err(); err != nil {
		t.Fatal(err)
	}
	if err = rdb.HSet(ctx, "user:invalid-user", "id", "not-a-uuid").Err(); err != nil {
		t.Fatal(err)
	}
	if err = rdb.HSet(ctx, "user:"+invalidTimeUserID.String(), "id", invalidTimeUserID.String(), "created_at", "invalid-time").Err(); err != nil {
		t.Fatal(err)
	}
	if err = rdb.HSet(ctx, "user:"+validUserID.String(),
		"id", validUserID.String(),
		"user_name", "Valid user",
		"avatar", "/static/ava1.png",
		"created_at", time.Now().UTC().Format(time.RFC3339Nano),
	).Err(); err != nil {
		t.Fatal(err)
	}

	rooms, err := repo.GetAllRooms(ctx, ownerID, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(rooms) != 1 {
		t.Fatalf("expected one room, got %d", len(rooms))
	}
	if len(rooms[0].RoomUsers) != 1 {
		t.Fatalf("expected only the valid online user, got %+v", rooms[0].RoomUsers)
	}
	if rooms[0].RoomUsers[0].UserInfo.ID != validUserID {
		t.Fatalf("unexpected online user: %+v", rooms[0].RoomUsers[0].UserInfo)
	}

	members, err := rdb.SMembers(ctx, "room:"+room.ID.String()+":users").Result()
	if err != nil {
		t.Fatal(err)
	}
	if len(members) != 1 || members[0] != validUserID.String() {
		t.Fatalf("stale users were not removed from Redis: %+v", members)
	}
}
