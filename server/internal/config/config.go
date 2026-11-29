// Package config reads the server's settings from the environment (the systemd unit sets them).
package config

import (
	"errors"
	"fmt"
	"strconv"
)

// Config is everything the server needs to start.
type Config struct {
	// Addr is where the HTTP server listens; nginx proxies to it.
	Addr string
	// DataDir holds the leaderboard database, its backups and the telemetry files.
	DataDir string
	// RotateBytes is the size at which the telemetry file is closed and archived.
	RotateBytes int64
	// BackupKeep is how many daily database backups are kept.
	BackupKeep int
}

const (
	defaultAddr     = "127.0.0.1:3100"
	defaultRotateMB = 100
	defaultKeep     = 7
)

// Load reads GF_ADDR, GF_DATA_DIR (required), GF_TELEMETRY_ROTATE_MB and GF_BACKUP_KEEP.
func Load(getenv func(string) string) (Config, error) {
	cfg := Config{Addr: getenv("GF_ADDR"), DataDir: getenv("GF_DATA_DIR")}
	if cfg.Addr == "" {
		cfg.Addr = defaultAddr
	}
	if cfg.DataDir == "" {
		return Config{}, errors.New("load config: GF_DATA_DIR is required")
	}
	rotateMB, err := positive(getenv, "GF_TELEMETRY_ROTATE_MB", defaultRotateMB)
	if err != nil {
		return Config{}, err
	}
	cfg.RotateBytes = int64(rotateMB) * 1_000_000
	if cfg.BackupKeep, err = positive(getenv, "GF_BACKUP_KEEP", defaultKeep); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func positive(getenv func(string) string, name string, fallback int) (int, error) {
	raw := getenv(name)
	if raw == "" {
		return fallback, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("load config: %s must be a positive integer, got %q", name, raw)
	}
	return n, nil
}
