package leaderboard

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"time"
)

const maxBatchAttempts = 100

// Window is how far back the leaderboard counts: an attempt leaves the table 30 days after the server received it.
const Window = 30 * 24 * time.Hour

var (
	// The token is the game's own random secret; only its hash is kept.
	tokenPattern     = regexp.MustCompile(`^[A-Za-z0-9_-]{32,128}$`)
	attemptIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
)

// ErrInvalid marks a submission or a request the server will never take: the game drops it rather than sends again.
var ErrInvalid = errors.New("invalid")

// Attempt is one finished attempt as the game sends it.
type Attempt struct {
	ID         string           `json:"id"`
	Difficulty Difficulty       `json:"difficulty"`
	Gains      map[string]int64 `json:"gains"`
}

// Result answers a submission: who the player is, their points in the window, and every attempt id the server
// now holds (new or already there): the game forgets exactly these.
type Result struct {
	Nick     string   `json:"nick"`
	Points   int64    `json:"points"`
	Accepted []string `json:"accepted"`
}

// Row is one place in the table. Gained is the part of the points received after the moment the game asked about.
type Row struct {
	Rank   int    `json:"rank"`
	Nick   string `json:"nick"`
	Points int64  `json:"points"`
	Gained int64  `json:"gained"`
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

// Submit records a batch in one transaction: all of it or nothing. The player is created on first sight.
func (s *Service) Submit(ctx context.Context, token string, attempts []Attempt) (Result, error) {
	if !tokenPattern.MatchString(token) {
		return Result{}, fmt.Errorf("%w: token must be 32-128 characters of A-Z, a-z, 0-9, dash, underscore", ErrInvalid)
	}
	if len(attempts) == 0 || len(attempts) > maxBatchAttempts {
		return Result{}, fmt.Errorf("%w: a batch holds 1-%d attempts", ErrInvalid, maxBatchAttempts)
	}
	now := s.now()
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
		rows[i] = attemptRow{attemptID: a.ID, receivedAt: now.UnixMilli(), difficulty: a.Difficulty, gains: string(gains), points: points, weights: s.weights.Version()}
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
	points, err := windowPoints(ctx, tx, p.id, windowStart(now))
	if err != nil {
		return Result{}, err
	}
	if err := tx.Commit(); err != nil {
		return Result{}, fmt.Errorf("commit: %w", err)
	}
	return Result{Nick: p.nick, Points: points, Accepted: accepted}, nil
}

// Table ranks the last Window as of now, returned in Unix ms. Equal points share a place: 1, 1, 3.
// since, Unix ms, is what each row's Gained counts after: an earlier answer's now. Empty, nothing is gained.
func (s *Service) Table(ctx context.Context, since string) ([]Row, int64, error) {
	now := s.now()
	after := now.UnixMilli()
	if since != "" {
		var err error
		if after, err = strconv.ParseInt(since, 10, 64); err != nil || after < 0 {
			return nil, 0, fmt.Errorf("%w: since must be Unix milliseconds", ErrInvalid)
		}
	}
	totals, err := windowTotals(ctx, s.db, windowStart(now), after)
	if err != nil {
		return nil, 0, err
	}
	rows := make([]Row, len(totals))
	for i, t := range totals {
		rank := i + 1
		if i > 0 && t.points == totals[i-1].points {
			rank = rows[i-1].Rank
		}
		rows[i] = Row{Rank: rank, Nick: t.nick, Points: t.points, Gained: t.gained}
	}
	return rows, now.UnixMilli(), nil
}

// windowStart is the oldest receipt time, in Unix milliseconds, the window still counts at now.
func windowStart(now time.Time) int64 {
	return now.Add(-Window).UnixMilli()
}
