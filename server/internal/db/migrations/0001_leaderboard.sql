-- Players are known by a hash of the token their game keeps; the nick is given once and never changes.
CREATE TABLE players (
  id INTEGER PRIMARY KEY,
  token_hash BLOB NOT NULL UNIQUE,
  nick TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

-- One row per finished attempt, raw gains kept: the points can be counted again with other weights.
-- The month is the one the server received the attempt in (UTC, YYYY-MM).
CREATE TABLE attempts (
  player_id INTEGER NOT NULL REFERENCES players (id),
  attempt_id TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  month TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  gains TEXT NOT NULL,
  points INTEGER NOT NULL,
  weights_version INTEGER NOT NULL,
  PRIMARY KEY (player_id, attempt_id)
) WITHOUT ROWID;

CREATE INDEX attempts_month ON attempts (month, player_id);
