package internal

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	service "backend/api_server/internal/service"
)

type sendCodeRateLimiter struct{}

func (sendCodeRateLimiter) AllowByIp(context.Context, string) (bool, time.Duration, error) {
	return true, 0, nil
}

func (sendCodeRateLimiter) AllowByEmail(context.Context, string) (bool, time.Duration, error) {
	return false, 15 * time.Minute, nil
}

func (sendCodeRateLimiter) AllowVerifyByEmail(context.Context, string) (bool, error) {
	return true, nil
}

func TestSendCodeRateLimited(t *testing.T) {
	partService := service.NewService(nil, nil, nil, nil, nil, sendCodeRateLimiter{}, nil)
	handler := NewHandler(partService, nil, nil)
	req := httptest.NewRequest(http.MethodPost, "/auth/email/send-code", strings.NewReader(`{"email":"demo@example.com"}`))
	req.RemoteAddr = "192.0.2.1:1234"
	recorder := httptest.NewRecorder()

	handler.SendCode(recorder, req)

	if recorder.Code != http.StatusTooManyRequests {
		t.Fatalf("expected status %d, got %d", http.StatusTooManyRequests, recorder.Code)
	}
	if got := recorder.Header().Get("Retry-After"); got != "900" {
		t.Fatalf("expected Retry-After 900, got %q", got)
	}
	if got := recorder.Header().Get("Content-Type"); got != "application/json" {
		t.Fatalf("expected application/json, got %q", got)
	}

	var response struct {
		Error      string `json:"error"`
		Message    string `json:"message"`
		RetryAfter int    `json:"retry_after"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
		t.Fatal(err)
	}
	if response.Error != "too_many_requests" {
		t.Fatalf("unexpected error code %q", response.Error)
	}
	if response.Message != "Слишком много запросов. Повторите через 15 минут." {
		t.Fatalf("unexpected message %q", response.Message)
	}
	if response.RetryAfter != 900 {
		t.Fatalf("expected retry_after 900, got %d", response.RetryAfter)
	}
}
