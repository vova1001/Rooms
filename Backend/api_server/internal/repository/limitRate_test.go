package repository

import (
	"context"
	"testing"

	"github.com/redis/go-redis/v9"
	tcredis "github.com/testcontainers/testcontainers-go/modules/redis"
)

func TestAllowByEmailReturnsRetryAfter(t *testing.T) {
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
	repo := NewRepo(nil, redis.NewClient(opts), "test-secret")

	for i := 0; i < int(EmailLimit); i++ {
		allowed, retryAfter, err := repo.AllowByEmail(ctx, "demo@example.com")
		if err != nil {
			t.Fatal(err)
		}
		if !allowed || retryAfter != 0 {
			t.Fatalf("attempt %d: expected allowed request without delay", i+1)
		}
	}

	allowed, retryAfter, err := repo.AllowByEmail(ctx, "demo@example.com")
	if err != nil {
		t.Fatal(err)
	}
	if allowed {
		t.Fatal("expected request to be rate limited")
	}
	if retryAfter <= 0 || retryAfter > EmailKD {
		t.Fatalf("unexpected retry_after %s", retryAfter)
	}
}
