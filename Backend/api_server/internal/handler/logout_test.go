package internal

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	repo "backend/api_server/internal/repository"
	service "backend/api_server/internal/service"
	sessionService "backend/api_server/internal/service/session"
	sharedGetAuthS "backend/shared/getAuthSession"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	tcredis "github.com/testcontainers/testcontainers-go/modules/redis"
)

func TestLogoutDeletesAuthSession(t *testing.T) {
	ctx := context.Background()
	container, err := tcredis.Run(ctx, "redis:7-alpine")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = container.Terminate(ctx) })

	uri, err := container.ConnectionString(ctx)
	if err != nil {
		t.Fatal(err)
	}
	opts, err := redis.ParseURL(uri)
	if err != nil {
		t.Fatal(err)
	}
	rdb := redis.NewClient(opts)
	defer rdb.Close()

	repository := repo.NewRepo(nil, rdb, "test-secret")
	hasher := sharedGetAuthS.NewHasher()
	sessions := sessionService.NewService(repository, sessionService.NewGeneratorS(), hasher)
	partService := service.NewService(repository, nil, nil, nil, sessions, nil, nil)
	handler := NewHandler(partService, nil, nil)
	mux := http.NewServeMux()
	handler.RegisterRoutes(mux)

	token, err := sessions.CreateAuth(ctx, uuid.New(), time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/auth/logout", nil)
	req.AddCookie(&http.Cookie{Name: "auth_session", Value: token})
	recorder := httptest.NewRecorder()
	mux.ServeHTTP(recorder, req)

	if recorder.Code != http.StatusNoContent {
		t.Fatalf("expected status 204, got %d", recorder.Code)
	}
	if _, err = rdb.Get(ctx, "session:auth:"+hasher.Hash(token)).Result(); !errors.Is(err, redis.Nil) {
		t.Fatalf("expected auth session to be deleted, got %v", err)
	}
	cookies := recorder.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != "auth_session" || cookies[0].Value != "" || cookies[0].MaxAge >= 0 {
		t.Fatalf("auth cookie was not cleared: %+v", cookies)
	}

	secondReq := httptest.NewRequest(http.MethodPost, "/auth/logout", nil)
	secondRecorder := httptest.NewRecorder()
	mux.ServeHTTP(secondRecorder, secondReq)
	if secondRecorder.Code != http.StatusNoContent {
		t.Fatalf("expected repeated logout status 204, got %d", secondRecorder.Code)
	}
}
