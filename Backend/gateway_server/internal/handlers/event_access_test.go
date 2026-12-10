package handlers

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	repo "backend/gateway_server/internal/repository"
	service "backend/gateway_server/internal/service"
	"backend/gateway_server/livekit"
	sharedGetAuthS "backend/shared/getAuthSession"
	d "backend/shared/postgre"
	sharedUsers "backend/shared/users"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/redis/go-redis/v9"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	tcredis "github.com/testcontainers/testcontainers-go/modules/redis"
)

func TestEventAccessLifecycle(t *testing.T) {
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

	ownerID := uuid.New()
	participantID := uuid.New()
	outsiderID := uuid.New()
	roomID := uuid.New()
	eventID := uuid.New()
	for _, id := range []uuid.UUID{ownerID, participantID, outsiderID} {
		if _, err = db.ExecContext(ctx, `
			INSERT INTO users (id, username, email, avatar)
			VALUES ($1, $2, $3, '')`, id, id.String(), id.String()+"@example.com"); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = db.ExecContext(ctx, `
		INSERT INTO rooms (id, name, owner_id)
		VALUES ($1, 'Public room', $2)`, roomID, ownerID); err != nil {
		t.Fatal(err)
	}
	startsAt := time.Now().UTC().Add(time.Hour)
	if _, err = db.ExecContext(ctx, `
		INSERT INTO events (id, room_id, creator_id, title, starts_at, ends_at)
		VALUES ($1, $2, $3, 'Private event', $4, $5)`,
		eventID, roomID, ownerID, startsAt, startsAt.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if _, err = db.ExecContext(ctx, `
		INSERT INTO bookings (event_id, user_id, status)
		VALUES ($1, $2, 'confirmed')`, eventID, participantID); err != nil {
		t.Fatal(err)
	}

	repository := repo.NewRepoPart(rdb, db)
	tokenService := livekit.NewTokenService("ws://test", "test-key", "test-secret")
	partService := service.NewService(repository, tokenService)
	hasher := sharedGetAuthS.NewHasher()
	handler := NewHandler(partService, sharedGetAuthS.NewReader(repository, hasher), sharedUsers.NewRepository(db))
	server := httptest.NewServer(http.HandlerFunc(handler.ServeHTTP))
	defer server.Close()
	wsURL := "ws" + strings.TrimPrefix(server.URL, "http") + "/ws?room_id=" + roomID.String()

	connect := func(userID uuid.UUID) (*websocket.Conn, *http.Response, error) {
		token := uuid.NewString()
		key := "session:auth:" + hasher.Hash(token)
		value := fmt.Sprintf(`{"user_id":%q}`, userID.String())
		if err := rdb.Set(ctx, key, value, time.Minute).Err(); err != nil {
			t.Fatal(err)
		}
		header := http.Header{"Cookie": []string{"auth_session=" + token}}
		return websocket.DefaultDialer.Dial(wsURL, header)
	}
	readJoined := func(conn *websocket.Conn) {
		t.Helper()
		var message struct {
			Type string `json:"type"`
		}
		if err := conn.SetReadDeadline(time.Now().Add(3 * time.Second)); err != nil {
			t.Fatal(err)
		}
		if err := conn.ReadJSON(&message); err != nil {
			t.Fatal(err)
		}
		if message.Type != "joined" {
			t.Fatalf("expected joined, got %+v", message)
		}
	}

	outsider, _, err := connect(outsiderID)
	if err != nil {
		t.Fatal(err)
	}
	readJoined(outsider)

	if _, err = db.ExecContext(ctx, `
		UPDATE events SET starts_at = $2, ends_at = $3 WHERE id = $1`,
		eventID, time.Now().UTC().Add(-time.Minute), time.Now().UTC().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}

	var denied struct {
		Type  string `json:"type"`
		Error string `json:"error"`
	}
	if err = outsider.SetReadDeadline(time.Now().Add(5 * time.Second)); err != nil {
		t.Fatal(err)
	}
	for {
		if err = outsider.ReadJSON(&denied); err != nil {
			t.Fatal(err)
		}
		if denied.Type == "room.access.denied" {
			break
		}
	}
	if !strings.Contains(denied.Error, "Private event") || !strings.Contains(denied.Error, "профиль") {
		t.Fatalf("unexpected denial message %q", denied.Error)
	}
	_ = outsider.Close()

	participant, _, err := connect(participantID)
	if err != nil {
		t.Fatal(err)
	}
	readJoined(participant)
	_ = participant.Close()
	participant, _, err = connect(participantID)
	if err != nil {
		t.Fatal(err)
	}
	readJoined(participant)
	_ = participant.Close()

	if _, err = db.ExecContext(ctx, `UPDATE events SET ends_at = $2 WHERE id = $1`, eventID, time.Now().UTC().Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	outsider, _, err = connect(outsiderID)
	if err != nil {
		t.Fatal(err)
	}
	readJoined(outsider)
	_ = outsider.Close()

	if _, err = db.ExecContext(ctx, `UPDATE rooms SET is_private = true WHERE id = $1`, roomID); err != nil {
		t.Fatal(err)
	}
	conn, response, err := connect(outsiderID)
	if err == nil {
		_ = conn.Close()
		t.Fatal("expected private room to reject outsider after event ended")
	}
	if response == nil || response.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 after restoring private access, got %+v", response)
	}
}
