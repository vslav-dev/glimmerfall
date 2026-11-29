#!/usr/bin/env bash
# Runs on the server (piped over ssh by CI): unpacks a server release, switches `current` to it, restarts the
# service and checks its health; an unhealthy release is rolled back to the previous one. The last 3 are kept.
# Layout: <target>/releases/<release>/glimmerfall-server; <target>/current -> releases/<release>; <target>/data/
# (database, backups, telemetry) is never touched here. The unit: deploy/glimmerfall-server.service.
set -euo pipefail

target="$1"
release="$2"
archive="/tmp/glimmerfall-server-$release.tgz"
service=glimmerfall-server
health=http://127.0.0.1:3100/api/health

mkdir -p "$target/releases/$release"
tar -xzf "$archive" -C "$target/releases/$release"
rm -f "$archive"
chmod 755 "$target/releases/$release/glimmerfall-server"

previous=$(readlink "$target/current" 2>/dev/null || true)

switch_to() {
  ln -sfn "$1" "$target/current.next"
  mv -Tf "$target/current.next" "$target/current"
  systemctl restart "$service"
}

healthy() {
  for _ in $(seq 1 20); do
    if curl -fsS "$health" > /dev/null 2>&1; then return 0; fi
    sleep 0.5
  done
  return 1
}

switch_to "releases/$release"
if ! healthy; then
  echo "❌ $release is unhealthy:"
  journalctl -u "$service" -n 30 --no-pager || true
  if [ -n "$previous" ]; then
    switch_to "$previous"
    healthy && echo "↩️ rolled back to $previous" || echo "❌ rollback to $previous is unhealthy too"
  fi
  exit 1
fi

ls -1d "$target"/releases/*/ | sort | head -n -3 | xargs -r rm -rf
echo "active: $release ($(curl -fsS "$health"))"
