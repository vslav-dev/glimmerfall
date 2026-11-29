package telemetry

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type memoryStore struct {
	lines []byte
	err   error
}

func (m *memoryStore) Append(lines []byte) error {
	if m.err != nil {
		return m.err
	}
	m.lines = append(m.lines, lines...)
	return nil
}

func TestHandler(t *testing.T) {
	valid := `{"id":"s:1","stream":"attempt","at":1700000000000,"data":{"n":1}}`
	tests := []struct {
		name       string
		body       string
		storeErr   error
		wantStatus int
		wantStored int
		wantLines  int
	}{
		{name: "one event", body: `{"events":[` + valid + `],"dropped":2}`, wantStatus: 200, wantStored: 1, wantLines: 1},
		{name: "bad event kept apart", body: `{"events":[` + valid + `,{"id":"s:2","stream":"BAD","at":1,"data":{}}]}`, wantStatus: 200, wantStored: 1, wantLines: 1},
		{name: "not json", body: `nope`, wantStatus: 400},
		{name: "empty batch", body: `{"events":[]}`, wantStatus: 400},
		{name: "negative dropped", body: `{"events":[` + valid + `],"dropped":-1}`, wantStatus: 400},
		{name: "too large", body: `{"events":["` + strings.Repeat("x", maxRequestBytes) + `"]}`, wantStatus: 413},
		{name: "store fails", body: `{"events":[` + valid + `]}`, storeErr: errors.New("disk full"), wantStatus: 500},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			store := &memoryStore{err: tt.storeErr}
			rec := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodPost, "/api/telemetry", strings.NewReader(tt.body))
			Handler(store, slog.New(slog.DiscardHandler)).ServeHTTP(rec, req)
			if rec.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d: %s", rec.Code, tt.wantStatus, rec.Body)
			}
			if tt.wantStatus != 200 {
				return
			}
			var resp response
			if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
				t.Fatal(err)
			}
			if resp.Stored != tt.wantStored {
				t.Fatalf("stored = %d, want %d", resp.Stored, tt.wantStored)
			}
			if got := bytes.Count(store.lines, []byte("\n")); got != tt.wantLines {
				t.Fatalf("lines = %d, want %d", got, tt.wantLines)
			}
		})
	}
}

func TestStoredLineFormat(t *testing.T) {
	lines, stored, _ := encodeBatch([]json.RawMessage{json.RawMessage(`{"id":"a:1","stream":"gl","at":5,"data":{"x":1}}`)}, 3, time.Date(2026, 11, 30, 1, 2, 3, 0, time.UTC))
	want := `{"receivedAt":"2026-11-30T01:02:03Z","source":"glimmerfall","client":"","droppedBefore":3,"id":"a:1","stream":"gl","at":5,"data":{"x":1}}` + "\n"
	if stored != 1 || string(lines) != want {
		t.Fatalf("got %q, want %q", lines, want)
	}
}

func TestRotatingFile(t *testing.T) {
	dir := t.TempDir()
	clock := time.Date(2026, 11, 30, 0, 0, 0, 0, time.UTC)
	w := NewRotatingFile(dir, "glimmerfall", 10)
	w.now = func() time.Time { return clock }

	line := []byte("123456789\n")
	for range 3 {
		if err := w.Append(line); err != nil {
			t.Fatal(err)
		}
		clock = clock.Add(time.Second)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}

	archives, _ := filepath.Glob(filepath.Join(dir, archiveDirName, "*.zip"))
	if len(archives) != 2 {
		t.Fatalf("archives = %d, want 2", len(archives))
	}
	reader, err := zip.OpenReader(archives[0])
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = reader.Close() }()
	entry, err := reader.File[0].Open()
	if err != nil {
		t.Fatal(err)
	}
	content, _ := io.ReadAll(entry)
	if !bytes.Equal(content, line) {
		t.Fatalf("archived %q, want %q", content, line)
	}

	open, _ := filepath.Glob(filepath.Join(dir, "glimmerfall-*.ndjson"))
	if len(open) != 1 {
		t.Fatalf("open files = %v, want one", open)
	}

	// A new writer resumes the open file instead of starting another.
	again := NewRotatingFile(dir, "glimmerfall", 100)
	if err := again.Append(line); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(open[0])
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(data, append(append([]byte{}, line...), line...)) {
		t.Fatalf("resumed file = %q", data)
	}
}
