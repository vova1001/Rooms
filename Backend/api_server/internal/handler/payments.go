package internal

import (
	"encoding/json"
	"log"
	"net/http"

	"github.com/google/uuid"
)

func (h *PartHandler) GetOwnerBalance(w http.ResponseWriter, r *http.Request) {
	userID, ok := r.Context().Value(UserIDContextKey).(uuid.UUID)
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	balance, err := h.service.GetOwnerBalance(r.Context(), userID)
	if err != nil {
		log.Printf("get owner balance: %v", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	if err = json.NewEncoder(w).Encode(balance); err != nil {
		log.Printf("encode owner balance: %v", err)
		return
	}
}
