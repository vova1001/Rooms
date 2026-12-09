package service

import (
	"context"

	m "backend/api_server/model"

	"github.com/google/uuid"
)

func (s *PartService) GetOwnerBalance(ctx context.Context, ownerID uuid.UUID) (m.Balance, error) {
	return s.repo.GetOwnerBalance(ctx, ownerID)
}
