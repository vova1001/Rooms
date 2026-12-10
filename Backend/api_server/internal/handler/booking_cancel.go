package internal

import (
	"errors"
	"log"
	"net/http"

	repository "backend/api_server/internal/repository"

	"github.com/google/uuid"
)

func (h *PartHandler) CancelBooking(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(UserIDContextKey).(uuid.UUID)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	bookingID, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		http.Error(w, "invalid booking id", http.StatusBadRequest)
		return
	}

	if err = h.service.CancelBooking(r.Context(), bookingID, userID); err != nil {
		if errors.Is(err, repository.ErrBookingNotFound) {
			http.Error(w, "booking not found", http.StatusNotFound)
			return
		}
		if errors.Is(err, repository.ErrEventStarted) {
			http.Error(w, "event already started", http.StatusConflict)
			return
		}
		if errors.Is(err, repository.ErrPaidBookingCancellation) {
			http.Error(w, "paid booking cannot be cancelled", http.StatusConflict)
			return
		}
		log.Printf("cancel booking: %v", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
