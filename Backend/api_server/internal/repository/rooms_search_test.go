package repository

import (
	"context"
	"database/sql"
	"testing"

	d "backend/shared/postgre"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	tcredis "github.com/testcontainers/testcontainers-go/modules/redis"
)

func TestSearchRooms(t *testing.T) {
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
	if _, err = db.ExecContext(ctx, `
		INSERT INTO users (id, username, email)
		VALUES ($1, 'owner', 'owner@example.com')`, ownerID); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Go Club", "Wine Evening", "Golang Voice"} {
		if _, err = repo.CreateRoom(ctx, name, ownerID); err != nil {
			t.Fatal(err)
		}
	}

	tests := []struct {
		name          string
		query         string
		expectedNames []string
	}{
		{name: "empty query", query: "", expectedNames: []string{"Go Club", "Wine Evening", "Golang Voice"}},
		{name: "case insensitive substring", query: "GO", expectedNames: []string{"Go Club", "Golang Voice"}},
		{name: "single match", query: "wine", expectedNames: []string{"Wine Evening"}},
		{name: "no matches", query: "missing", expectedNames: []string{}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			rooms, err := repo.GetAllRooms(ctx, ownerID, test.query)
			if err != nil {
				t.Fatal(err)
			}
			if len(rooms) != len(test.expectedNames) {
				t.Fatalf("expected %d rooms, got %d", len(test.expectedNames), len(rooms))
			}
			actualNames := make(map[string]bool, len(rooms))
			for _, room := range rooms {
				actualNames[room.RoomName] = true
			}
			for _, name := range test.expectedNames {
				if !actualNames[name] {
					t.Fatalf("expected room %q in %+v", name, actualNames)
				}
			}
		})
	}
}
