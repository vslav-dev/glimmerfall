package leaderboard

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

// querier is a transaction or the database itself.
type querier interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

type player struct {
	id   int64
	nick string
}

// findPlayer returns the player of a token hash; ok is false when there is none.
func findPlayer(ctx context.Context, q querier, tokenHash []byte) (player, bool, error) {
	var p player
	err := q.QueryRowContext(ctx, "SELECT id, nick FROM players WHERE token_hash = ?", tokenHash).Scan(&p.id, &p.nick)
	if errors.Is(err, sql.ErrNoRows) {
		return player{}, false, nil
	}
	if err != nil {
		return player{}, false, fmt.Errorf("find player: %w", err)
	}
	return p, true, nil
}

func takenNicks(ctx context.Context, q querier) (map[string]bool, error) {
	rows, err := q.QueryContext(ctx, "SELECT nick FROM players")
	if err != nil {
		return nil, fmt.Errorf("list nicks: %w", err)
	}
	defer rows.Close()
	taken := map[string]bool{}
	for rows.Next() {
		var nick string
		if err := rows.Scan(&nick); err != nil {
			return nil, fmt.Errorf("scan nick: %w", err)
		}
		taken[nick] = true
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list nicks: %w", err)
	}
	return taken, nil
}

func insertPlayer(ctx context.Context, q querier, tokenHash []byte, nick string, createdAt int64) (int64, error) {
	res, err := q.ExecContext(ctx, "INSERT INTO players (token_hash, nick, created_at) VALUES (?, ?, ?)", tokenHash, nick, createdAt)
	if err != nil {
		return 0, fmt.Errorf("insert player: %w", err)
	}
	return res.LastInsertId()
}

type attemptRow struct {
	playerID   int64
	attemptID  string
	receivedAt int64
	month      string
	difficulty Difficulty
	gains      string
	points     int64
	weights    int
}

// insertAttempt keeps an attempt once: sent again, it changes nothing.
func insertAttempt(ctx context.Context, q querier, a attemptRow) error {
	_, err := q.ExecContext(ctx,
		`INSERT INTO attempts (player_id, attempt_id, received_at, month, difficulty, gains, points, weights_version)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (player_id, attempt_id) DO NOTHING`,
		a.playerID, a.attemptID, a.receivedAt, a.month, string(a.difficulty), a.gains, a.points, a.weights)
	if err != nil {
		return fmt.Errorf("insert attempt: %w", err)
	}
	return nil
}

func monthPoints(ctx context.Context, q querier, playerID int64, month string) (int64, error) {
	var points int64
	err := q.QueryRowContext(ctx, "SELECT COALESCE(SUM(points), 0) FROM attempts WHERE month = ? AND player_id = ?", month, playerID).Scan(&points)
	if err != nil {
		return 0, fmt.Errorf("sum month points: %w", err)
	}
	return points, nil
}

type total struct {
	nick   string
	points int64
}

// monthTotals lists everyone who played in the month, most points first; a tie goes to who came first.
func monthTotals(ctx context.Context, q querier, month string) ([]total, error) {
	rows, err := q.QueryContext(ctx,
		`SELECT p.nick, SUM(a.points) AS points FROM attempts a JOIN players p ON p.id = a.player_id
		 WHERE a.month = ? GROUP BY p.id ORDER BY points DESC, p.created_at, p.id`, month)
	if err != nil {
		return nil, fmt.Errorf("month totals: %w", err)
	}
	defer rows.Close()
	var totals []total
	for rows.Next() {
		var t total
		if err := rows.Scan(&t.nick, &t.points); err != nil {
			return nil, fmt.Errorf("scan total: %w", err)
		}
		totals = append(totals, t)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("month totals: %w", err)
	}
	return totals, nil
}
