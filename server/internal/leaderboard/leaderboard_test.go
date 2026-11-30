package leaderboard

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"glimmerfall/server/internal/db"
)

// testWeights: volume tracks a (1 per attempt) and b (0.5), mastery m (0.1) and rare r (0.001, capped).
const testWeights = `{"version":3,"tracks":{
	"a":{"group":"volume","rate":1},"b":{"group":"volume","rate":0.5},
	"m":{"group":"mastery","rate":0.1},"r":{"group":"mastery","rate":0.001}},
	"excluded":["days"]}`

func TestPoints(t *testing.T) {
	w, err := LoadWeights([]byte(testWeights))
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name       string
		gains      map[string]int64
		difficulty Difficulty
		want       int64
		wantErr    bool
	}{
		// a: 1/(1·2) = 0.5 a unit; b: 1/(0.5·2) = 1; m: 1/(0.1·2) = 5; r: capped at 10.
		{name: "one of each volume", gains: map[string]int64{"a": 1, "b": 1}, difficulty: "normal", want: 150},
		{name: "mastery normal", gains: map[string]int64{"m": 1}, difficulty: "normal", want: 500},
		{name: "mastery easy", gains: map[string]int64{"m": 1}, difficulty: "easy", want: 250},
		{name: "mastery hard", gains: map[string]int64{"m": 1}, difficulty: "hard", want: 750},
		{name: "volume ignores difficulty", gains: map[string]int64{"a": 2}, difficulty: "easy", want: 100},
		{name: "rare capped", gains: map[string]int64{"r": 1}, difficulty: "normal", want: 1000},
		{name: "excluded ignored", gains: map[string]int64{"days": 1}, difficulty: "normal", want: 0},
		{name: "empty", gains: map[string]int64{}, difficulty: "normal", want: 0},
		{name: "unknown track", gains: map[string]int64{"x": 1}, difficulty: "normal", wantErr: true},
		{name: "negative gain", gains: map[string]int64{"a": -1}, difficulty: "normal", wantErr: true},
		{name: "absurd gain", gains: map[string]int64{"a": maxGain + 1}, difficulty: "normal", wantErr: true},
		{name: "unknown difficulty", gains: map[string]int64{"a": 1}, difficulty: "insane", wantErr: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := w.Points(tt.gains, tt.difficulty)
			if (err != nil) != tt.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tt.wantErr)
			}
			if got != tt.want {
				t.Fatalf("points = %d, want %d", got, tt.want)
			}
		})
	}
}

func TestEmbeddedWeights(t *testing.T) {
	w, err := LoadWeights(weightsJSON)
	if err != nil {
		t.Fatal(err)
	}
	if len(w.unit) == 0 || w.Version() <= 0 {
		t.Fatalf("embedded weights look empty: %d tracks, version %d", len(w.unit), w.Version())
	}
}

func TestNicks(t *testing.T) {
	if got := nickAt(0); got != "Ленивый волк" {
		t.Fatalf("nickAt(0) = %q", got)
	}
	if got := nickAt(36); got != "Ленивая лиса" {
		t.Fatalf("nickAt(36) = %q", got)
	}
	seen := map[string]bool{}
	for i := range len(adjectives) * len(animals) {
		nick := nickAt(i)
		if seen[nick] {
			t.Fatalf("nick %q repeats", nick)
		}
		seen[nick] = true
	}

	hash := sha256.Sum256([]byte("token"))
	first := pickNick(hash, map[string]bool{})
	if again := pickNick(hash, map[string]bool{}); again != first {
		t.Fatalf("same token, different nicks: %q, %q", first, again)
	}
	if next := pickNick(hash, map[string]bool{first: true}); next == first {
		t.Fatalf("taken nick %q given again", first)
	}
	if numbered := pickNick(hash, seen); numbered != first+" 2" {
		t.Fatalf("with every nick taken got %q, want %q", numbered, first+" 2")
	}
}

func newTestService(t *testing.T, now *time.Time) *Service {
	t.Helper()
	database, err := db.Open(t.Context(), filepath.Join(t.TempDir(), "lb.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close(database) })
	w, err := LoadWeights([]byte(testWeights))
	if err != nil {
		t.Fatal(err)
	}
	return &Service{db: database, weights: w, now: func() time.Time { return *now }}
}

var (
	tokenA = strings.Repeat("a", 32)
	tokenB = strings.Repeat("b", 32)
	tokenC = strings.Repeat("c", 32)
)

func attempt(id string, a int64) Attempt {
	return Attempt{ID: id, Difficulty: "normal", Gains: map[string]int64{"a": a}}
}

func TestSubmitIsIdempotent(t *testing.T) {
	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)
	s := newTestService(t, &now)

	first, err := s.Submit(t.Context(), tokenA, []Attempt{attempt("x1", 2), attempt("x2", 2)})
	if err != nil {
		t.Fatal(err)
	}
	if first.Points != 200 || len(first.Accepted) != 2 || first.Nick == "" {
		t.Fatalf("first = %+v", first)
	}
	// A retry with one new attempt: the old ones are accepted again but not counted twice.
	again, err := s.Submit(t.Context(), tokenA, []Attempt{attempt("x2", 2), attempt("x3", 2)})
	if err != nil {
		t.Fatal(err)
	}
	if again.Points != 300 || again.Nick != first.Nick || len(again.Accepted) != 2 {
		t.Fatalf("again = %+v", again)
	}
}

func TestSubmitRejectsWholeBatch(t *testing.T) {
	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)
	s := newTestService(t, &now)
	tests := []struct {
		name     string
		token    string
		attempts []Attempt
	}{
		{name: "short token", token: "short", attempts: []Attempt{attempt("x", 1)}},
		{name: "no attempts", token: tokenA},
		{name: "bad id", token: tokenA, attempts: []Attempt{attempt("bad id", 1)}},
		{name: "one unknown track", token: tokenA, attempts: []Attempt{attempt("ok", 1), {ID: "y", Difficulty: "normal", Gains: map[string]int64{"zzz": 1}}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := s.Submit(t.Context(), tt.token, tt.attempts); !errors.Is(err, ErrInvalid) {
				t.Fatalf("err = %v, want ErrInvalid", err)
			}
		})
	}
	rows, _, err := s.Table(t.Context(), "")
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 0 {
		t.Fatalf("a rejected batch left rows: %+v", rows)
	}
}

func TestTable(t *testing.T) {
	start := time.Date(2026, 11, 1, 12, 0, 0, 0, time.UTC)
	now := start
	s := newTestService(t, &now)
	submit := func(token string, id string, a int64) string {
		t.Helper()
		r, err := s.Submit(t.Context(), token, []Attempt{attempt(id, a)})
		if err != nil {
			t.Fatal(err)
		}
		return r.Nick
	}
	nickA := submit(tokenA, "1", 4)
	nickB := submit(tokenB, "1", 6)
	nickC := submit(tokenC, "1", 4)
	// Equal points share a place; without since, nothing is gained.
	rows, firstAt, err := s.Table(t.Context(), "")
	if err != nil {
		t.Fatal(err)
	}
	if want := []Row{{1, nickB, 300, 0}, {2, nickA, 200, 0}, {2, nickC, 200, 0}}; !slices.Equal(rows, want) || firstAt != start.UnixMilli() {
		t.Fatalf("first day = %+v at %d, want %+v", rows, firstAt, want)
	}
	now = start.Add(10 * 24 * time.Hour)
	submit(tokenA, "2", 10)
	since := strconv.FormatInt(firstAt, 10)

	tests := []struct {
		name  string
		at    time.Time
		since string
		want  []Row
	}{
		{name: "everything in the window", at: start.Add(20 * 24 * time.Hour), want: []Row{{1, nickA, 700, 0}, {2, nickB, 300, 0}, {3, nickC, 200, 0}}},
		{name: "gained since the first day", at: start.Add(20 * 24 * time.Hour), since: since, want: []Row{{1, nickA, 700, 500}, {2, nickB, 300, 0}, {3, nickC, 200, 0}}},
		{name: "gained since the start", at: start.Add(20 * 24 * time.Hour), since: "0", want: []Row{{1, nickA, 700, 700}, {2, nickB, 300, 300}, {3, nickC, 200, 200}}},
		{name: "first day's last moment", at: start.Add(Window), want: []Row{{1, nickA, 700, 0}, {2, nickB, 300, 0}, {3, nickC, 200, 0}}},
		{name: "first day gone", at: start.Add(Window + time.Millisecond), want: []Row{{1, nickA, 500, 0}}},
		{name: "all gone", at: start.Add(10*24*time.Hour + Window + time.Millisecond), want: []Row{}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			now = tt.at
			rows, _, err := s.Table(t.Context(), tt.since)
			if err != nil {
				t.Fatal(err)
			}
			if !slices.Equal(rows, tt.want) {
				t.Fatalf("rows = %+v, want %+v", rows, tt.want)
			}
		})
	}
	for _, bad := range []string{"x", "-1", "1.5"} {
		if _, _, err := s.Table(t.Context(), bad); !errors.Is(err, ErrInvalid) {
			t.Fatalf("since %q: err = %v, want ErrInvalid", bad, err)
		}
	}
}

func TestHandlers(t *testing.T) {
	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)
	s := newTestService(t, &now)
	logger := slog.New(slog.DiscardHandler)
	mux := http.NewServeMux()
	mux.Handle("POST /attempts", SubmitHandler(s, logger))
	mux.Handle("GET /table", TableHandler(s, logger))

	tests := []struct {
		name       string
		method     string
		path       string
		body       string
		wantStatus int
		wantInBody string
	}{
		{name: "submit", method: "POST", path: "/attempts", body: `{"token":"` + tokenA + `","attempts":[{"id":"q","difficulty":"normal","gains":{"a":2}}]}`, wantStatus: 200, wantInBody: `"points":100`},
		{name: "invalid", method: "POST", path: "/attempts", body: `{"token":"x","attempts":[]}`, wantStatus: 400},
		{name: "not json", method: "POST", path: "/attempts", body: `{`, wantStatus: 400},
		{name: "too large", method: "POST", path: "/attempts", body: `{"token":"` + strings.Repeat("a", maxRequestBytes) + `"}`, wantStatus: 413},
		{name: "table", method: "GET", path: "/table", wantStatus: 200, wantInBody: `"at":1796040000000,"rows":[{"rank":1,`},
		{name: "table since", method: "GET", path: "/table?since=0", wantStatus: 200, wantInBody: `"points":100,"gained":100`},
		{name: "bad since", method: "GET", path: "/table?since=x", wantStatus: 400},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, httptest.NewRequest(tt.method, tt.path, strings.NewReader(tt.body)))
			if rec.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d: %s", rec.Code, tt.wantStatus, rec.Body)
			}
			if !strings.Contains(rec.Body.String(), tt.wantInBody) {
				t.Fatalf("body %s lacks %s", rec.Body, tt.wantInBody)
			}
			if !json.Valid(rec.Body.Bytes()) {
				t.Fatalf("body is not JSON: %s", rec.Body)
			}
		})
	}
}
