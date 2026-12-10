package service

import (
	r "backend/gateway_server/internal/repository"
	rm "backend/gateway_server/internal/repository/message"
	msg "backend/gateway_server/internal/service/message"
	"backend/gateway_server/livekit"
	m "backend/gateway_server/models"
	"time"

	"context"
	"fmt"
)

type UserRepo interface {
	AddUser(ctx context.Context, RoomId string, user *m.User) error
}

type Service struct {
	repo       *r.RepoPart
	repoMsg    *rm.Repository
	LKS        *livekit.TokenService
	ServiceMsg *msg.Service
}

type JoinResult struct {
	RoomID         string                  `json:"room_id"`
	ConnectionData *livekit.ConnectionData `json:"livekit"`
}

func NewService(repo *r.RepoPart, LKS *livekit.TokenService) *Service {
	return &Service{
		repo:       repo,
		repoMsg:    repo.RepoMsg,
		LKS:        LKS,
		ServiceMsg: msg.NewService(repo.RepoMsg, repo.RateLimit),
	}
}

func (s Service) Join(ctx context.Context, roomId string, user *m.User) (*JoinResult, error) {
	user.CreatedAt = time.Now().UTC()
	if err := s.repo.AddUser(ctx, roomId, user); err != nil {
		return nil, fmt.Errorf("Error into repoPart addUser:%w", err)
	}

	res, err := s.LKS.CreateConnectionData(roomId, user.Id, user.UserName, user.Avatar)
	if err != nil {
		return nil, fmt.Errorf("err create connection LKS: %w", err)
	}

	return &JoinResult{
		RoomID:         roomId,
		ConnectionData: res,
	}, nil
}

func (s Service) Leave(ctx context.Context, roomId, userId string) error {
	if err := s.repo.DeleteUser(ctx, roomId, userId); err != nil {
		return err
	}
	return nil
}

func (s Service) CheckRoomAccess(ctx context.Context, roomID, userID string) (bool, bool, error) {
	return s.repo.CheckRoomAccess(ctx, roomID, userID)
}

func (s Service) GetCurrentEventTitle(ctx context.Context, roomID string) (string, error) {
	return s.repo.GetCurrentEventTitle(ctx, roomID)
}
