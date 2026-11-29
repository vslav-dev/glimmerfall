package leaderboard

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"time"
)

const maxBatchAttempts = 100

var (
	// The token is the game's own random secret; only its hash is kept.
	tokenPattern     = regexp.MustCompile(`^[A-Za-z0-9_-]{32,128}$`)
	attemptIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	monthPattern     = regexp.MustCompile(`^\d{4}-(0[1-9]|1[0-2])$`)
)

// ErrInvalid marks a submission or a request the server will never take: the game drops it rather than sends again.
var ErrInvalid = errors.New("invalid")

// Attempt is one finished attempt as the game sends it.
type Attempt struct {
	ID         string           `json:"id"`
	Difficulty Difficulty       `json:"difficulty"`
	Gains      map[string]int64 `json:"gains"`
}

// Result answers a submission: who the player is, their points this month, and every attempt id the server
// now holds (new or already there): the game forgets exactly these.
type Result struct {
	Nick     string   `json:"nick"`
	Month    string   `json:"month"`
	Points   int64    `json:"points"`
	Accepted []string `json:"accepted"`
}

// Row is one place in a month's table.
type Row struct {
	Rank   int    `json:"rank"`
	Nick   string `json:"nick"`
	Points int64  `json:"points"`
}

// Service holds the rules; the HTTP layer only parses and answers.
type Service struct {
	db      *sql.DB
	weights Weights
	now     func() time.Time
}

// NewService scores with the embedded weights.
func NewService(db *sql.DB) (*Service, error) {
	weights, err := LoadWeights(weightsJSON)
	if err != nil {
		return nil, err
	}
	return &Service{db: db, weights: weights, now: time.Now}, nil
}

// Month is the calendar month of t in UTC: the leaderboard's window.
func Month(t time.Time) string {
	return t.UTC().Format("2006-01")
}

// Submit records a batch in one transaction: all of it or nothing. The player is created on first sight.
func (s *Service) Submit(ctx context.Context, token string, attempts []Attempt) (Result, error) {
	if !tokenPattern.MatchString(token) {
		return Result{}, fmt.Errorf("%w: token must be 32-128 characters of A-Z, a-z, 0-9, dash, underscore", ErrInvalid)
	}
	if len(attempts) == 0 || len(attempts) > maxBatchAttempts {
		return Result{}, fmt.Errorf("%w: a batch holds 1-%d attempts", ErrInvalid, maxBatchAttempts)
	}
	now := s.now()
	month := Month(now)
	rows := make([]attemptRow, len(attempts))
	for i, a := range attempts {
		if !attemptIDPattern.MatchString(a.ID) {
			return Result{}, fmt.Errorf("%w: attempt %d: id must be 1-64 characters of A-Z, a-z, 0-9, dash, underscore", ErrInvalid, i)
		}
		points, err := s.weights.Points(a.Gains, a.Difficulty)
		if err != nil {
			return Result{}, fmt.Errorf("%w: attempt %s: %w", ErrInvalid, a.ID, err)
		}
		gains, err := json.Marshal(a.Gains)
		if err != nil {
			return Result{}, fmt.Errorf("encode gains: %w", err)
		}
		rows[i] = attemptRow{attemptID: a.ID, receivedAt: now.UnixMilli(), month: month, difficulty: a.Difficulty, gains: string(gains), points: points, weights: s.weights.Version()}
	}

	tokenHash := sha256.Sum256([]byte(token))
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Result{}, fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	p, found, err := findPlayer(ctx, tx, tokenHash[:])
	if err != nil {
		return Result{}, err
	}
	if !found {
		taken, err := takenNicks(ctx, tx)
		if err != nil {
			return Result{}, err
		}
		p.nick = pickNick(tokenHash, taken)
		if p.id, err = insertPlayer(ctx, tx, tokenHash[:], p.nick, now.UnixMilli()); err != nil {
			return Result{}, err
		}
	}
	accepted := make([]string, 0, len(rows))
	for _, row := range rows {
		row.playerID = p.id
		if err := insertAttempt(ctx, tx, row); err != nil {
			return Result{}, err
		}
		accepted = append(accepted, row.attemptID)
	}
	points, err := monthPoints(ctx, tx, p.id, month)
	if err != nil {
		return Result{}, err
	}
	if err := tx.Commit(); err != nil {
		return Result{}, fmt.Errorf("commit: %w", err)
	}
	return Result{Nick: p.nick, Month: month, Points: points, Accepted: accepted}, nil
}

// Table ranks a month; an empty month means the current one. Equal points share a place: 1, 1, 3.
func (s *Service) Table(ctx context.Context, month string) (string, []Row, error) {
	if month == "" {
		month = Month(s.now())
	}
	if !monthPattern.MatchString(month) {
		return "", nil, fmt.Errorf("%w: month must look like 2026-11", ErrInvalid)
	}
	totals, err := monthTotals(ctx, s.db, month)
	if err != nil {
		return "", nil, err
	}
	rows := make([]Row, len(totals))
	for i, t := range totals {
		rank := i + 1
		if i > 0 && t.points == totals[i-1].points {
			rank = rows[i-1].Rank
		}
		rows[i] = Row{Rank: rank, Nick: t.nick, Points: t.points}
	}
	return month, rows, nil
}
