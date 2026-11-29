package telemetry

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"time"

	"glimmerfall/server/internal/respond"
)

// Appender is where the accepted lines go: the rotating file in production.
type Appender interface {
	Append(lines []byte) error
}

// Handler accepts one batch per POST. Client errors answer 4xx (the game drops the batch),
// a failed write 500 (the game sends it again).
func Handler(store Appender, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxRequestBytes))
		if err != nil {
			if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
				respond.Error(w, http.StatusRequestEntityTooLarge, "request too large")
				return
			}
			respond.Error(w, http.StatusBadRequest, "invalid request body")
			return
		}
		var batch request
		if err := json.Unmarshal(body, &batch); err != nil {
			respond.Error(w, http.StatusBadRequest, "invalid request body")
			return
		}
		if len(batch.Events) == 0 || len(batch.Events) > maxBatchEvents || batch.Dropped < 0 {
			respond.Error(w, http.StatusBadRequest, "invalid events batch")
			return
		}

		lines, stored, rejected := encodeBatch(batch.Events, batch.Dropped, time.Now())
		if len(rejected) > 0 {
			logger.Warn("telemetry_events_rejected", "rejected", len(rejected), "firstCode", rejected[0].Code)
		}
		if err := store.Append(lines); err != nil {
			logger.Error("telemetry_store_failed", "error", err)
			respond.Error(w, http.StatusInternalServerError, "failed to store events")
			return
		}
		respond.JSON(w, http.StatusOK, response{Received: len(batch.Events), Stored: stored, Rejected: rejected})
	}
}
