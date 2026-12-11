package internal

import (
	"errors"
	"log"
	"net/http"
)

func (h *PartHandler) Logout(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie("auth_session")
	if err != nil {
		if errors.Is(err, http.ErrNoCookie) {
			clearCookie(w, "auth_session")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		http.Error(w, "invalid auth cookie", http.StatusBadRequest)
		return
	}

	if err = h.service.DeleteAuthSession(r.Context(), cookie.Value); err != nil {
		log.Printf("logout: %v", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}

	clearCookie(w, "auth_session")
	w.WriteHeader(http.StatusNoContent)
}
