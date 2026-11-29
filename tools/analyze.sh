#!/usr/bin/env bash
# Offline move analysis from production telemetry (plans/06):
#  1. fetches every `attempt` event (tools/telemetry.sh, read-only on the server), each id once;
#  2. replays each on the game code that played it: one temporary worktree per rules version,
#     src/tools/replay-dump.test.ts dumps every calm-board move with the board the player saw;
#  3. checks the player model on the current code: src/tools/model-check.test.ts prints the population
#     fit (PRIOR / SCALE for player/model.ts), learning quality and twin calibration.
# Usage: tools/analyze.sh [work dir]    (default: a fresh temp dir; dumps stay there)
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel)
WEB="$ROOT/web"
WORK=${1:-$(mktemp -d)}
mkdir -p "$WORK"
echo "📂 $WORK"

"$ROOT/tools/telemetry.sh" > "$WORK/all.ndjson"

# One input file per rules version: the game code a replay must run on.
node - "$WORK" <<'JS'
const fs = require('node:fs');
const work = process.argv[2];
const groups = new Map();
const seen = new Set();
for (const line of fs.readFileSync(`${work}/all.ndjson`, 'utf8').split('\n')) {
  if (!line.startsWith('{')) continue;
  const e = JSON.parse(line);
  // A retried batch may be stored twice.
  if (e.stream !== 'attempt' || seen.has(e.id)) continue;
  seen.add(e.id);
  const rules = e.data.rules ?? e.data.gen;
  if (!groups.has(rules)) groups.set(rules, []);
  groups.get(rules).push(e.data);
}
for (const [rules, events] of groups) fs.writeFileSync(`${work}/in${rules}.json`, JSON.stringify(events));
console.log(`📡 ${[...groups].map(([r, e]) => `rules ${r}: ${e.length}`).join(', ')}`);
JS

for input in "$WORK"/in*.json; do
  rules=$(basename "$input" .json | tr -dc '0-9')
  # The commit that introduced this version: later commits of the same version play alike.
  # The client moved into web/: older commits hold it at the root.
  commits=$(git -C "$ROOT" log --reverse --format=%h -S "GEN_VERSION = $rules;" -- src/gen/generator.ts web/src/gen/generator.ts)
  commit=${commits%%$'\n'*}
  if [ -z "$commit" ]; then echo "⚠️ no commit for rules $rules"; continue; fi
  tree="$WORK/tree$rules"
  git -C "$ROOT" worktree add -q --detach "$tree" "$commit"
  app="$tree"
  [ -d "$tree/web" ] && app="$tree/web"
  ln -s "$WEB/node_modules" "$app/node_modules"
  mkdir -p "$app/src/tools"
  cp "$WEB/src/tools/replay-dump.test.ts" "$app/src/tools/"
  (cd "$app" && GF_IN="$input" GF_OUT="$WORK/dump$rules.json" npx vitest run src/tools/replay-dump.test.ts > /dev/null) || echo "⚠️ replay failed for rules $rules"
  git -C "$ROOT" worktree remove --force "$tree"
  echo "🔁 rules $rules replayed on $commit"
done

cd "$WEB" && GF_DUMPS="$WORK" npx vitest run src/tools/model-check.test.ts --silent=false 2>&1 | grep -E '📊|📐|🔁|🎯|🧠'
