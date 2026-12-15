#!/usr/bin/env bash
# Pull the latest code from GitHub and rebuild/restart the stack. Safe to run any time.
# Usage (from anywhere):  bash /srv/newsite/deploy/server-update.sh [--no-pull]
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "No .env yet: run deploy/server-init.sh first"; exit 1; }
chmod 600 .env

if [ "${1:-}" != "--no-pull" ]; then
  echo "==> git pull"
  git pull --ff-only
fi
git log --oneline -1

files=(-f docker-compose.yml)
if docker info 2>&1 | grep -qi 'no cpu cfs quota'; then
  echo "note: this Docker cannot enforce CPU caps; running with memory caps only"
else
  files+=(-f deploy/compose.cpu.yml)
fi
if docker info 2>&1 | grep -qi 'no memory limit support'; then
  echo "WARNING: this Docker cannot enforce memory limits (mem_limit is ignored)"
fi
dc() { docker compose "${files[@]}" "$@"; }

# Build one image at a time to keep memory low (the web build peaks around 0.8 GB).
echo "==> build api";  dc build api
echo "==> build web";  dc build web
echo "==> start"
dc up -d --remove-orphans

echo "==> waiting for health"
for i in $(seq 1 60); do
  api=$(curl -fsS -o /dev/null -w '%{http_code}' http://127.0.0.1:${WORTS_API_PORT:-8101}/api/health 2>/dev/null || true)
  web=$(curl -fsS -o /dev/null -w '%{http_code}' http://127.0.0.1:${WORTS_WEB_PORT:-8100}/offline.html 2>/dev/null || true)
  [ "$api" = 200 ] && [ "$web" = 200 ] && break
  sleep 3
done
dc ps
echo "api /api/health: ${api:-none}   web: ${web:-none}"

# Free disk: drop old image layers and build cache older than a week.
docker image prune -f >/dev/null
docker builder prune -f --filter until=168h >/dev/null || true
[ "$api" = 200 ] && [ "$web" = 200 ] || { echo "Something is not healthy: see 'docker compose logs --tail 100 api web'"; exit 1; }
echo "Deploy OK"
