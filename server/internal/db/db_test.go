package db

import (
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestOpenMigratesOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "lb.db")
	names, err := fs.Glob(migrations, "migrations/*.sql")
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		db, err := Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var n int
		if err := db.QueryRow("SELECT COUNT(*) FROM schema_migrations").Scan(&n); err != nil {
			t.Fatal(err)
		}
		if n != len(names) {
			t.Fatalf("migrations recorded = %d, want %d", n, len(names))
		}
		if err := Close(db); err != nil {
			t.Fatal(err)
		}
	}
	if info, err := os.Stat(path + "-wal"); err == nil && info.Size() > 0 {
		t.Fatalf("WAL left with %d bytes after close", info.Size())
	}
}

func TestBackupKeepsNewest(t *testing.T) {
	dir := t.TempDir()
	db, err := Open(t.Context(), filepath.Join(dir, "lb.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = Close(db) }()

	backups := filepath.Join(dir, "backups")
	start := time.Date(2026, 11, 30, 0, 0, 0, 0, time.UTC)
	for day := range 5 {
		if err := Backup(t.Context(), db, backups, 3, start.AddDate(0, 0, day)); err != nil {
			t.Fatal(err)
		}
	}
	entries, err := os.ReadDir(backups)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, e := range entries {
		got = append(got, e.Name())
	}
	want := []string{"leaderboard-2026-12-02T00-00-00.db", "leaderboard-2026-12-03T00-00-00.db", "leaderboard-2026-12-04T00-00-00.db"}
	if len(got) != len(want) {
		t.Fatalf("backups = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("backups = %v, want %v", got, want)
		}
	}
}
