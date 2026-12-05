package service

import (
	"context"
	"time"
)

type RateLimiter interface {
	AllowByIp(ctx context.Context, ip string) (bool, time.Duration, error)
	AllowByEmail(ctx context.Context, email string) (bool, time.Duration, error)
	AllowVerifyByEmail(ctx context.Context, email string) (bool, error)
}
