#!/usr/bin/env bash
# Dev stack: Postgres (Docker) + Go API + Vite. Ctrl+C stops all three.
set -euo pipefail
cd "$(dirname "$0")/.."

DB=cal-db
DB_PORT=5433 # not 5432, which is often taken by another Postgres
API_PORT=8082 # where vite proxies /api by default

[ -d node_modules ] || npm install

if docker container inspect "$DB" >/dev/null 2>&1; then
  docker start "$DB" >/dev/null
else
  docker run -d --name "$DB" -e POSTGRES_DB=cal -e POSTGRES_USER=cal -e POSTGRES_PASSWORD=cal \
    -p "127.0.0.1:$DB_PORT:5432" -v cal-dev-pg:/var/lib/postgresql/data postgres:16-alpine >/dev/null
fi

pids=()
cleanup() {
  trap - EXIT
  trap '' INT TERM HUP # npm sends a second Ctrl+C; don't let it cut cleanup short
  # Negative PID kills the whole group, including the binary `go run` spawns.
  for pid in "${pids[@]}"; do kill -- "-$pid" 2>/dev/null || true; done
  wait 2>/dev/null || true
  docker stop "$DB" >/dev/null
}
trap cleanup EXIT
trap 'exit 0' INT TERM HUP

echo "Waiting for Postgres..."
for _ in $(seq 60); do
  docker exec "$DB" pg_isready -q -h 127.0.0.1 -U cal -d cal && break
  sleep 1
done

set -m # give each background job its own process group
(
  cd apps/api
  DATABASE_URL="postgres://cal:cal@localhost:$DB_PORT/cal?sslmode=disable" \
    DATA_DIR=./data PORT="$API_PORT" WEB_ORIGIN=http://localhost:5173 \
    exec go run ./cmd/server
) &
pids+=($!)
(cd apps/web && exec ../../node_modules/.bin/vite </dev/null) &
pids+=($!)

wait -n # if either one dies, stop the rest
