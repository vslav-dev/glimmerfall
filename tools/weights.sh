#!/usr/bin/env bash
# Rebuilds the leaderboard weights (plans/23) from telemetry: each progress track's average gain per attempt.
# A track keeps its group from the current file; a new one is mastery if listed below, volume otherwise.
# Rare tracks get one pseudo-event (add-one), so a track seen once or never is not priced off one lucky level.
# Usage: tools/weights.sh [all.ndjson]    (default: fetched with tools/telemetry.sh); then review and commit.
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel)
OUT="$ROOT/server/internal/leaderboard/weights.json"
INPUT=${1:-}
if [ -z "$INPUT" ]; then
  INPUT=$(mktemp)
  "$ROOT/tools/telemetry.sh" > "$INPUT"
fi

node - "$INPUT" "$OUT" <<'JS'
const fs = require('node:fs');
const [input, out] = process.argv.slice(2);
const MASTERY = ['three-stars', 'hard-first', 'edge', 'margin', 'comeback'];
// A supernova launched earns nothing itself (plans/24): what it clears counts like any other clear.
const EXCLUDED = ['days', 'streak', 'starfall', 'supernovas'];
const old = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : { version: 0, tracks: {} };

const seen = new Set();
const sums = {};
let attempts = 0;
for (const line of fs.readFileSync(input, 'utf8').split('\n')) {
  if (!line.startsWith('{')) continue;
  const e = JSON.parse(line);
  if (e.stream !== 'attempt' || !e.data.gains || seen.has(e.id)) continue;
  seen.add(e.id);
  attempts++;
  for (const [t, v] of Object.entries(e.data.gains)) sums[t] = (sums[t] ?? 0) + v;
}
if (attempts === 0) throw new Error('no attempts with gains');

const names = [...new Set([...Object.keys(old.tracks), ...Object.keys(sums)])].filter((t) => !EXCLUDED.includes(t)).sort();
const tracks = Object.fromEntries(names.map((t) => {
  const group = old.tracks[t]?.group ?? (MASTERY.includes(t) ? 'mastery' : 'volume');
  const rate = ((sums[t] ?? 0) + 1) / attempts;
  return [t, { group, rate: Math.round(rate * 1e5) / 1e5 }];
}));
const file = { version: old.version + 1, attempts, tracks, excluded: EXCLUDED };
fs.writeFileSync(out, JSON.stringify(file, null, 2) + '\n');
console.log(`⚖️ v${file.version}: ${names.length} tracks from ${attempts} attempts → ${out}`);
JS
