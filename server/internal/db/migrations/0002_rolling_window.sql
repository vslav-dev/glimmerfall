-- The leaderboard counts the last 30 days by received_at, not a calendar month: the month column goes.
DROP INDEX attempts_month;
ALTER TABLE attempts DROP COLUMN month;

CREATE INDEX attempts_received ON attempts (received_at, player_id);
