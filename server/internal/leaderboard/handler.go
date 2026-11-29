package leaderboard

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"glimmerfall/server/internal/respond"
)

const maxRequestBytes = 256 * 1024

type submitRequest struct {
	Token    string    `json:"token"`
	Attempts []Attempt `json:"attempts"`
}

type tableResponse struct {
	Month string `json:"month"`
	Rows  []Row  `json:"rows"`
}

// SubmitHandler takes a batch of attempts. The body is read as JSON whatever its content type:
// the game posts text/plain, a simple request with no CORS preflight from the native shells.
func SubmitHandler(s *Service, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req submitRequest
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxRequestBytes)).Decode(&req); err != nil {
			if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
				respond.Error(w, http.StatusRequestEntityTooLarge, "request too large")
				return
			}
			respond.Error(w, http.StatusBadRequest, "invalid request body")
			return
		}
		result, err := s.Submit(r.Context(), req.Token, req.Attempts)
		if err != nil {
			answerError(w, logger, "leaderboard_submit_failed", err)
			return
		}
		respond.JSON(w, http.StatusOK, result)
	}
}

// TableHandler answers a month's table: ?month=2026-11, or the current month without it.
func TableHandler(s *Service, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		month, rows, err := s.Table(r.Context(), r.URL.Query().Get("month"))
		if err != nil {
			answerError(w, logger, "leaderboard_table_failed", err)
			return
		}
		respond.JSON(w, http.StatusOK, tableResponse{Month: month, Rows: rows})
	}
}

func answerError(w http.ResponseWriter, logger *slog.Logger, event string, err error) {
	if errors.Is(err, ErrInvalid) {
		respond.Error(w, http.StatusBadRequest, err.Error())
		return
	}
	logger.Error(event, "error", err)
	respond.Error(w, http.StatusInternalServerError, "internal error")
}
