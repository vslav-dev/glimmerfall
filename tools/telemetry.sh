#!/usr/bin/env bash
# Every telemetry event ever stored, as NDJSON on stdout (read-only on the server):
# MegaApp's ingest kept it until the game's own server took over (plans/23); both places are read,
# open files and zipped archives alike. A retried batch may be stored twice: readers dedupe by event id.
# Usage: tools/telemetry.sh > all.ndjson
set -euo pipefail

HOST=vps-31
DIRS=(/root/megaback/data/ingest/glimmerfall /root/glimmerfall-server/data/telemetry)

ZIPS=$(mktemp -d)
trap 'rm -rf "$ZIPS"' EXIT

for dir in "${DIRS[@]}"; do
  ssh "$HOST" "cat $dir/*.ndjson 2>/dev/null || true"
  # The server has no unzip: the archives are copied here and read locally.
  scp -q "$HOST:$dir/logs-archive/*.zip" "$ZIPS/" 2>/dev/null || true
done
for zip in "$ZIPS"/*.zip; do
  [ -e "$zip" ] && unzip -p "$zip"
done
exit 0
