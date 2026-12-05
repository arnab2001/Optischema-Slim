#!/usr/bin/env bash
# Disposable PostgreSQL 18 + PgBouncer check against the real API.
# Needs Docker, curl, jq and backend requirements. Override PYTHON if not using venv.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
PYTHON=$(command -v "${PYTHON:-$ROOT/backend/venv/bin/python}")
PG_IMAGE=${PG_IMAGE:-postgres:18.7@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328}
POOLER_IMAGE=${POOLER_IMAGE:-edoburu/pgbouncer:v1.24.1-p1}
PGPORT=${PGPORT:-18506}
POOLPORT=${POOLPORT:-18507}
APIPORT=${APIPORT:-18508}
API="http://127.0.0.1:$APIPORT"
WORK=$(mktemp -d)
NAME="optischema-pool-test-$$"
APP_PID=""
mkdir "$WORK/run"

fail() {
  printf '\nFAIL: %s\n' "$*" >&2
  [ ! -f "$WORK/app.log" ] || tail -40 "$WORK/app.log" >&2
  docker logs --tail 20 "$NAME-pooler" >&2 2>/dev/null || true
  exit 1
}
stop_app() {
  if [ -n "$APP_PID" ]; then
    kill "$APP_PID" 2>/dev/null || true
    wait "$APP_PID" 2>/dev/null || true
    APP_PID=""
  fi
}
cleanup() {
  stop_app
  docker rm -f --volumes "$NAME-pooler" "$NAME-pg" >/dev/null 2>&1 || true
  docker network rm "$NAME" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT
as_admin() { docker exec -i "$NAME-pg" psql -v ON_ERROR_STOP=1 -qAt -U postgres -d app_db "$@"; }
start_app() {
  local mode=$1
  # Isolated cwd/history and cleared pool env keep developer .env files out of the test.
  (
    cd "$WORK/run"
    unset DB_POOL_MIN_SIZE DB_POOL_MAX_SIZE DB_POOL_MAX_IDLE_SECONDS DB_POOLER
    if [ "$mode" = transaction ]; then export DB_POOLER=transaction; fi
    DATABASE_URL="" DATABASE_PATH="$WORK/$mode.db" OBSERVATION_ONLY=false OUTCOME_DEMO=false POLLING_INTERVAL=2 \
      exec "$PYTHON" -m uvicorn main:app --app-dir "$ROOT/backend" --host 127.0.0.1 --port "$APIPORT"
  ) > "$WORK/app.log" 2>&1 &
  APP_PID=$!
  for _ in $(seq 1 60); do
    curl -fsS "$API/api/connection/status" > "$WORK/status.json" 2>/dev/null && return
    kill -0 "$APP_PID" 2>/dev/null || fail "backend exited"
    sleep 1
  done
  fail "backend did not start"
}
connect_body() {
  jq -n --arg url "postgresql://postgres:pool-test-only@127.0.0.1:$1/app_db?sslmode=disable" '{connection_string: $url}'
}
check_footprint() { # check_footprint direct|pooled
  local count
  # Behind a transaction pooler the server connections belong to PgBouncer, so only
  # the client pool reported by the API is OptiSchema's.
  if [ "$1" = direct ]; then
    count=$(as_admin -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='optischema_slim'")
    [ "$count" -ge 1 ] && [ "$count" -le 4 ] || fail "expected 1–4 PostgreSQL connections, saw $count"
    echo "OptiSchema holds $count PostgreSQL connections"
  fi
  curl -fsS "$API/api/connection/status" | jq -e '
    .connected and .pool.min_size == 1 and .pool.max_size == 4
    and .pool.size >= 1 and .pool.size <= 4
    and .pool.in_use + .pool.idle == .pool.size' >/dev/null || fail "invalid pool status"
}

echo "==> Starting PostgreSQL 18 and PgBouncer"
docker network create "$NAME" >/dev/null
docker run -d --name "$NAME-pg" --network "$NAME" --network-alias postgres \
  -p "127.0.0.1:$PGPORT:5432" -e POSTGRES_PASSWORD=pool-test-only -e POSTGRES_DB=app_db \
  "$PG_IMAGE" postgres -c shared_preload_libraries=pg_stat_statements >/dev/null
for _ in $(seq 1 60); do
  docker exec "$NAME-pg" pg_isready -q -h 127.0.0.1 -U postgres -d app_db && break
  sleep 1
done
docker exec "$NAME-pg" pg_isready -q -h 127.0.0.1 -U postgres -d app_db || fail "PostgreSQL did not start"
as_admin <<'SQL'
CREATE EXTENSION pg_stat_statements;
CREATE TABLE orders AS SELECT i AS id, i % 50 AS customer FROM generate_series(1, 20000) i;
SQL
for _ in $(seq 1 20); do as_admin -c 'SELECT count(*) FROM orders WHERE customer = 7' >/dev/null; done
# Do not ignore search_path or enable prepared-statement virtualization:
# this exercises the asyncpg compatibility settings themselves.
docker run -d --name "$NAME-pooler" --network "$NAME" -p "127.0.0.1:$POOLPORT:5432" \
  -e DB_HOST=postgres -e DB_NAME=app_db -e DB_USER=postgres -e DB_PASSWORD=pool-test-only \
  -e AUTH_TYPE=scram-sha-256 -e POOL_MODE=transaction -e MAX_PREPARED_STATEMENTS=0 \
  -e DEFAULT_POOL_SIZE=20 -e IGNORE_STARTUP_PARAMETERS=extra_float_digits \
  "$POOLER_IMAGE" >/dev/null
for _ in $(seq 1 60); do
  docker exec -e PGPASSWORD=pool-test-only "$NAME-pg" psql -h "$NAME-pooler" -U postgres -d app_db -c 'SELECT 1' >/dev/null 2>&1 && break
  sleep 1
done
docker exec -e PGPASSWORD=pool-test-only "$NAME-pg" psql -h "$NAME-pooler" -U postgres -d app_db -c 'SELECT 1' >/dev/null || fail "PgBouncer did not start"

echo "==> Direct PostgreSQL: default pool stays within four connections under load"
start_app none
curl -fsS -H 'Content-Type: application/json' -d "$(connect_body "$PGPORT")" "$API/api/connection/connect" | jq -e '.success' >/dev/null
pids=()
for _ in $(seq 1 12); do
  curl -fsS "$API/api/metrics/" > /dev/null &
  pids+=("$!")
done
for _ in $(seq 1 5); do check_footprint direct; done
for pid in "${pids[@]}"; do wait "$pid" || fail "concurrent metrics request failed"; done
check_footprint direct
stop_app

echo "==> Control: default mode fails through PgBouncer with actionable guidance"
start_app none
code=$(curl -sS -o "$WORK/error.json" -w '%{http_code}' -H 'Content-Type: application/json' \
  -d "$(connect_body "$POOLPORT")" "$API/api/connection/connect")
[ "$code" = 400 ] || fail "expected HTTP 400, got $code"
jq -e '(.message | contains("DB_POOLER=transaction")) and (tostring | contains("pool-test-only") | not)' "$WORK/error.json" >/dev/null \
  || fail "missing safe pooler error: $(cat "$WORK/error.json")"
echo "message: $(jq -r .message "$WORK/error.json")"
curl -fsS "$API/api/connection/status" | jq -e '.connected == false and .pool == null' >/dev/null
stop_app

echo "==> Transaction mode: readiness, metrics and collected tracking sample"
start_app transaction
curl -fsS -H 'Content-Type: application/json' -d "$(connect_body "$POOLPORT")" "$API/api/connection/connect" | jq -e '.success' >/dev/null
curl -fsS "$API/api/connection/status" | jq -e '.connected and .pool.pooler == "transaction"' >/dev/null
curl -fsS "$API/api/connection/extension/status" | jq -e '
  .extensions[] | select(.name == "pg_stat_statements") | .enabled and .readable' >/dev/null
curl -fsS "$API/api/metrics/" > "$WORK/metrics.json"
jq -e '.metrics_available and (.metrics | length > 0)' "$WORK/metrics.json" >/dev/null
body=$(jq -ce '.target as $target | first(.metrics[] | select(.query | contains("FROM orders"))) |
  {target: $target, queryid, userid, toplevel}' "$WORK/metrics.json")
track_id=$(curl -fsS -H 'Content-Type: application/json' -d "$body" "$API/api/tracking" | jq -er '.id')
for _ in $(seq 1 60); do
  as_admin -c 'SELECT count(*) FROM orders WHERE customer = 7' >/dev/null
  curl -fsS "$API/api/tracking/$track_id/status" > "$WORK/sample.json"
  jq -e '.last_sample != null and .state != "Unavailable"' "$WORK/sample.json" >/dev/null && break
  sleep 1
done
jq -e '.last_sample != null and .state != "Unavailable"' "$WORK/sample.json" >/dev/null || fail "no usable collected sample"
check_footprint pooled
echo "PASS: small default pool, actionable pooler failure, transaction-mode metrics and tracking"
