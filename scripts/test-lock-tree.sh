#!/usr/bin/env bash
# Disposable PostgreSQL 18 integration check. Needs Docker, curl, jq and backend dependencies.
# PYTHON defaults to backend/venv/bin/python. No existing database is used.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
PYTHON=${PYTHON:-$ROOT/backend/venv/bin/python}
PG_IMAGE=${PG_IMAGE:-postgres:18.7@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328}
NAME="optischema-lock-tree-$$"
PGPORT=${PGPORT:-18506}
APIPORT=${APIPORT:-18507}
API="http://127.0.0.1:$APIPORT"
WORK=$(mktemp -d)
APP_PID=""
CLIENT_PIDS=()

fail() {
  printf '\nFAIL: %s\n' "$*" >&2
  [ ! -f "$WORK/app.log" ] || tail -30 "$WORK/app.log" >&2
  [ ! -f "$WORK/tree.json" ] || cat "$WORK/tree.json" >&2
  exit 1
}
cleanup() {
  [ -z "$APP_PID" ] || kill "$APP_PID" 2>/dev/null || true
  docker rm -f --volumes "$NAME" >/dev/null 2>&1 || true
  for pid in "${CLIENT_PIDS[@]}"; do kill "$pid" 2>/dev/null || true; done
  rm -rf "$WORK"
}
trap cleanup EXIT
as_admin() { docker exec -i "$NAME" psql -X -v ON_ERROR_STOP=1 -qAt -U postgres -d app_db "$@"; }
wait_sql() {
  for _ in $(seq 1 50); do
    [ "$(as_admin -c "$1")" != t ] || return 0
    sleep 0.2
  done
  fail "timed out: $1"
}
empty_tree() {
  curl -fsS "$API/api/locks/tree" | jq -e '
    .roots == [] and .cycles == [] and .summary.blocked_sessions == 0
    and .summary.root_blockers == 0 and .reads_all_sessions == true' >/dev/null || fail "expected empty tree"
}

echo '==> Starting PostgreSQL 18'
docker run -d --name "$NAME" -p "127.0.0.1:$PGPORT:5432" \
  -e POSTGRES_PASSWORD=admin-test-only -e POSTGRES_DB=app_db \
  "$PG_IMAGE" postgres -c shared_preload_libraries=pg_stat_statements >/dev/null
for _ in $(seq 1 60); do
  docker exec "$NAME" pg_isready -q -h 127.0.0.1 -U postgres -d app_db && break
  sleep 1
done
docker exec "$NAME" pg_isready -q -h 127.0.0.1 -U postgres -d app_db || fail 'PostgreSQL did not start'
as_admin -v password=monitor-test-only < "$ROOT/scripts/monitoring-role.sql" >/dev/null
as_admin -c 'CREATE TABLE t(id integer); INSERT INTO t VALUES (1)' >/dev/null
(
  cd "$ROOT/backend"
  DATABASE_URL="postgresql://optischema_monitor:monitor-test-only@127.0.0.1:$PGPORT/app_db" \
  DATABASE_PATH="$WORK/history.db" OBSERVATION_ONLY=true \
    exec "$PYTHON" -m uvicorn main:app --host 127.0.0.1 --port "$APIPORT"
) > "$WORK/app.log" 2>&1 &
APP_PID=$!
for _ in $(seq 1 60); do
  curl -fsS "$API/api/connection/status" 2>/dev/null | jq -e '.connected == true' >/dev/null && break
  sleep 1
done
curl -fsS "$API/api/connection/status" | jq -e '.connected == true' >/dev/null || fail 'backend did not connect'
empty_tree

for variant in siblings queue; do
  echo "==> Checking $variant behind an idle transaction"
  as_admin > "$WORK/holder.log" 2>&1 <<'SQL' &
SET application_name = 'lock-tree-holder';
BEGIN;
LOCK TABLE t IN ACCESS EXCLUSIVE MODE;
\! sleep 40
ROLLBACK;
SQL
  CLIENT_PIDS+=("$!")
  wait_sql "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE application_name = 'lock-tree-holder' AND state = 'idle in transaction')"
  if [ "$variant" = siblings ]; then
    waiter_sql='SELECT count(*) FROM t;'
  else
    # ACCESS EXCLUSIVE conflicts with the third SELECT: a soft block as well as the holder.
    waiter_sql='BEGIN; LOCK TABLE t IN ACCESS EXCLUSIVE MODE; ROLLBACK;'
  fi
  as_admin -c "SET application_name = 'lock-tree-second'; $waiter_sql" > "$WORK/second.log" 2>&1 &
  CLIENT_PIDS+=("$!")
  wait_sql "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE application_name = 'lock-tree-second' AND wait_event_type = 'Lock')"
  as_admin -c "SET application_name = 'lock-tree-third'; SELECT count(*) FROM t;" > "$WORK/third.log" 2>&1 &
  CLIENT_PIDS+=("$!")
  wait_sql "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE application_name = 'lock-tree-third' AND wait_event_type = 'Lock')"
  for _ in $(seq 1 30); do
    curl -fsS "$API/api/locks/tree" > "$WORK/tree.json"
    jq -e '.summary.blocked_sessions == 2' "$WORK/tree.json" >/dev/null && break
    sleep 0.2
  done
  jq -e '
    .reads_all_sessions == true and .summary.blocked_sessions == 2
    and .summary.root_blockers == 1 and .summary.idle_in_transaction_roots == 1
    and (.roots | length) == 1 and .roots[0].state == "idle in transaction"
    and .roots[0].transaction_age_seconds >= 0
    and ([.roots[] | recurse(.children[]) | select(.waiting_seconds != null)] |
      length >= 2 and all(.relation == "t" and .waiting_seconds >= 0))
  ' "$WORK/tree.json" >/dev/null || fail "$variant snapshot incorrect"
  if [ "$variant" = siblings ]; then
    jq -e '.roots[0].children | length == 2 and all(.mode == "AccessShareLock" and .children == [])' \
      "$WORK/tree.json" >/dev/null || fail 'expected two compatible waiting SELECTs'
  else
    jq -e '
      .roots[0] as $root |
      ($root.children[] | select(.application_name == "lock-tree-second")) as $second |
      ($second.children[] | select(.application_name == "lock-tree-third")) as $third |
      $second.mode == "AccessExclusiveLock" and $third.mode == "AccessShareLock"
      and ($third.also_blocked_by | index($root.pid)) != null
      and ($root.children[] | select(.pid == $third.pid) | .also_blocked_by | index($second.pid)) != null
    ' "$WORK/tree.json" >/dev/null || fail 'expected hard and soft blockers with a three-level chain'
  fi
  # Administrative cleanup belongs to this disposable test, never to the API.
  as_admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name IN ('lock-tree-holder', 'lock-tree-second', 'lock-tree-third')" >/dev/null
  wait_sql "SELECT NOT EXISTS (SELECT FROM pg_stat_activity WHERE application_name IN ('lock-tree-holder', 'lock-tree-second', 'lock-tree-third'))"
  empty_tree
done

echo 'PASS: idle root, compatible waiters, queued blockers, permissions and empty snapshots'
