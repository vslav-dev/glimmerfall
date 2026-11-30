// Command glimmerfall-server is the game's backend (plans/23): telemetry and the leaderboard of the last 30 days.
// One process, one data directory: the leaderboard database with its backups, and the telemetry files.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"glimmerfall/server/internal/config"
	"glimmerfall/server/internal/db"
	"glimmerfall/server/internal/leaderboard"
	"glimmerfall/server/internal/respond"
	"glimmerfall/server/internal/telemetry"
)

// version is set at build time: the game's version, one for both sides.
var version = "dev"

const (
	backupEvery     = 24 * time.Hour
	shutdownTimeout = 10 * time.Second
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(logger)
	if err := run(logger); err != nil {
		logger.Error("server_failed", "error", err)
		os.Exit(1)
	}
}

func run(logger *slog.Logger) error {
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	database, err := db.Open(ctx, filepath.Join(cfg.DataDir, "leaderboard.db"))
	if err != nil {
		return err
	}
	defer func() {
		if err := db.Close(database); err != nil {
			logger.Error("database_close_failed", "error", err)
		}
	}()
	board, err := leaderboard.NewService(database)
	if err != nil {
		return err
	}
	telemetryFile := telemetry.NewRotatingFile(filepath.Join(cfg.DataDir, "telemetry"), "glimmerfall", cfg.RotateBytes)
	defer func() { _ = telemetryFile.Close() }()

	backups := filepath.Join(cfg.DataDir, "backups")
	var background sync.WaitGroup
	// Waited for before the deferred close: a backup never runs on a closing database.
	defer background.Wait()
	background.Go(func() {
		backupLoop(ctx, logger, func(now time.Time) error {
			return db.Backup(ctx, database, backups, cfg.BackupKeep, now)
		})
	})

	mux := http.NewServeMux()
	mux.Handle("POST /api/telemetry", telemetry.Handler(telemetryFile, logger))
	mux.Handle("POST /api/leaderboard/attempts", leaderboard.SubmitHandler(board, logger))
	mux.Handle("GET /api/leaderboard", leaderboard.TableHandler(board, logger))
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		if err := database.PingContext(r.Context()); err != nil {
			respond.Error(w, http.StatusServiceUnavailable, "database unavailable")
			return
		}
		respond.JSON(w, http.StatusOK, map[string]string{"version": version})
	})

	server := &http.Server{
		Addr:              cfg.Addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	serveErr := make(chan error, 1)
	go func() { serveErr <- server.ListenAndServe() }()
	logger.Info("server_started", "addr", cfg.Addr, "version", version, "dataDir", cfg.DataDir)

	select {
	case err := <-serveErr:
		return err
	case <-ctx.Done():
	}
	// In-flight requests finish before the database closes: a confirmed batch is always committed.
	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	logger.Info("server_stopped")
	return nil
}

// backupLoop backs the database up at start (so every deploy leaves a copy from before it) and then daily.
func backupLoop(ctx context.Context, logger *slog.Logger, backup func(time.Time) error) {
	ticker := time.NewTicker(backupEvery)
	defer ticker.Stop()
	for {
		if err := backup(time.Now()); err != nil && ctx.Err() == nil {
			logger.Error("backup_failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
