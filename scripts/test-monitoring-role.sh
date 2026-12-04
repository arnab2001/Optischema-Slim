#!/usr/bin/env bash
# Checks scripts/monitoring-role.sql against a disposable PostgreSQL and the real backend.
#
#   scripts/test-monitoring-role.sh
#
# 1. Starts PostgreSQL (Docker) with pg_stat_statements, and an application role
#    that owns a table and runs statements.
# 2. Runs the role script twice (it must be safe to re-run).
# 3. As the new role: writing data, creating tables or indexes and resetting
#    statistics must all fail with a permission error.
# 4. Starts the backend connected as the role and checks the readiness response:
#    statistics readable, nothing hidden by permissions, identity verified.
#
# Needs docker, curl, jq and a Python with the backend requirements
# (PYTHON, default backend/venv/bin/python).
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
PYTHON=${PYTHON:-$ROOT/backend/venv/bin/python}
PG_IMAGE=${PG_IMAGE:-postgres:18.7@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328}
NAME=optischema-role-test
PGPORT=${PGPORT:-18496}
APIPORT=${APIPORT:-18497}
API="http://127.0.0.1:$APIPORT"
ROLE_PASSWORD='role-test-only'
WORK=$(mktemp -d)
APP_PID=""

fail() { printf '\nFAIL: %s\n' "$*" >&2; [ -f "$WORK/app.log" ] && tail -30 "$WORK/app.log" >&2; exit 1; }
cleanup() {
  [ -n "$APP_PID" ] && kill "$APP_PID" 2>/dev/null || true
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

as_admin() { docker exec -i "$NAME" psql -v ON_ERROR_STOP=1 -qAt -U postgres -d app_db "$@"; }
as_user() { # as_user ROLE PASSWORD SQL: runs over TCP so the password is checked
  docker exec -i -e PGPASSWORD="$2" "$NAME" psql -v ON_ERROR_STOP=1 -qAt -h 127.0.0.1 -U "$1" -d app_db -c "$3"
}
expect_denied() { # expect_denied DESCRIPTION SQL
  local out
  if out=$(as_user optischema_monitor "$ROLE_PASSWORD" "$2" 2>&1); then fail "$1 succeeded: $out"; fi
  echo "$out" | grep -qiE "permission denied|must be owner" || fail "$1 failed for another reason: $out"
  echo "denied as expected: $1 ($(echo "$out" | grep -oiE 'permission denied[^"]*|must be owner[^"]*' | head -n1))"
}

echo "==> Starting PostgreSQL"
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" -p "127.0.0.1:$PGPORT:5432" -e POSTGRES_PASSWORD=admin-test-only -e POSTGRES_DB=app_db \
  "$PG_IMAGE" postgres -c shared_preload_libraries=pg_stat_statements >/dev/null
for _ in $(seq 1 60); do docker exec "$NAME" pg_isready -q -h 127.0.0.1 -U postgres -d app_db && break; sleep 1; done
docker exec "$NAME" pg_isready -q -h 127.0.0.1 -U postgres -d app_db || fail "PostgreSQL did not start"
echo "server $(as_admin -c 'SHOW server_version')"

echo "==> Creating an application role with its own statements"
as_admin <<'SQL'
CREATE ROLE app_owner LOGIN PASSWORD 'app-test-only';
GRANT CREATE ON SCHEMA public TO app_owner;
SQL
as_user app_owner app-test-only "CREATE TABLE orders AS SELECT i AS id, i % 50 AS customer FROM generate_series(1, 20000) i" >/dev/null
for _ in $(seq 1 20); do as_user app_owner app-test-only "SELECT count(*) FROM orders WHERE customer = 7" >/dev/null; done

echo "==> Control: a login role without the script cannot read other roles' statements"
as_admin -c "CREATE ROLE plain_login LOGIN PASSWORD 'plain-test-only'"
as_admin -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements"
control=$(as_user plain_login plain-test-only "SELECT count(*) FROM pg_stat_statements WHERE query = '<insufficient privilege>'")
[ "$control" -gt 0 ] || fail "control role should see hidden statements, saw $control"
echo "plain_login sees $control statements as <insufficient privilege>"

echo "==> Without a password the script stops with an error"
if as_admin < "$ROOT/scripts/monitoring-role.sql" > "$WORK/nopw.out" 2>&1; then fail "script succeeded without a password"; fi
grep -q "Set a password" "$WORK/nopw.out" || fail "missing password message: $(cat "$WORK/nopw.out")"
as_admin -c "SELECT count(*) FROM pg_roles WHERE rolname = 'optischema_monitor'" | grep -qx 0 || fail "role created without a password"
echo "stopped as expected"

echo "==> Running scripts/monitoring-role.sql twice"
as_admin -v password="$ROLE_PASSWORD" < "$ROOT/scripts/monitoring-role.sql" | tee "$WORK/role.out"
as_admin -v password="$ROLE_PASSWORD" < "$ROOT/scripts/monitoring-role.sql" >/dev/null
major=$(as_admin -c "SELECT current_setting('server_version_num')::int / 10000")
if grep -q '^WARNING: ' "$WORK/role.out"; then
  [ "$major" -le 14 ] || fail "unexpected public-schema warning on PostgreSQL $major"
  echo "PostgreSQL $major: applying the documented REVOKE CREATE ON SCHEMA public FROM PUBLIC"
  as_admin -c "REVOKE CREATE ON SCHEMA public FROM PUBLIC"
elif [ "$major" -le 14 ]; then
  fail "expected the public-schema warning on PostgreSQL $major"
fi

echo "==> Checking what the role cannot do"
expect_denied "CREATE TABLE in public" "CREATE TABLE optischema_probe(id int)"
expect_denied "CREATE INDEX on an application table" "CREATE INDEX ON orders(customer)"
expect_denied "INSERT into an application table" "INSERT INTO orders VALUES (0, 0)"
expect_denied "reset statement statistics" "SELECT pg_stat_statements_reset()"

hidden=$(as_user optischema_monitor "$ROLE_PASSWORD" \
  "SELECT count(*) FROM pg_stat_statements WHERE query = '<insufficient privilege>'")
[ "$hidden" = 0 ] || fail "$hidden statements are hidden from the role"
echo "the role reads every statement's text, including app_owner's"

echo "==> Optional explain_schema grant"
as_admin -v password="$ROLE_PASSWORD" -v explain_schema=public < "$ROOT/scripts/monitoring-role.sql" >/dev/null
as_user optischema_monitor "$ROLE_PASSWORD" "EXPLAIN SELECT * FROM orders WHERE customer = 7" | head -n1
expect_denied "INSERT after explain_schema" "INSERT INTO orders VALUES (0, 0)"

echo "==> Starting the backend as optischema_monitor"
(
  cd "$ROOT/backend"
  DATABASE_URL="postgresql://optischema_monitor:$ROLE_PASSWORD@127.0.0.1:$PGPORT/app_db" \
  DATABASE_PATH="$WORK/optischema.db" OBSERVATION_ONLY=true \
    exec "$PYTHON" -m uvicorn main:app --host 127.0.0.1 --port "$APIPORT"
) > "$WORK/app.log" 2>&1 &
APP_PID=$!
for _ in $(seq 1 60); do
  curl -fsS "$API/api/connection/status" 2>/dev/null | jq -e '.connected == true' >/dev/null && break
  sleep 1
done
curl -fsS "$API/api/connection/status" | jq -e '.connected == true' >/dev/null || fail "backend did not connect"

readiness=$(curl -fsS "$API/api/connection/extension/status")
echo "$readiness" | jq -c '{
  statements: (.extensions[] | select(.name == "pg_stat_statements") | {enabled, readable, version}),
  role: .access.role, reads_all_stats: .access.reads_all_stats,
  hidden_share: .access.hidden.hidden_share, hidden_roles: .access.hidden.hidden_roles,
  target_verified}'
echo "$readiness" | jq -e '
  (.extensions[] | select(.name == "pg_stat_statements") | .enabled and .readable)
  and .access.role == "optischema_monitor"
  and .access.reads_all_stats == true
  and .access.hidden.hidden_share == 0
  and (.access.hidden.hidden_roles | length) == 0
  and (.access.hidden.significant | not)
  and .target_verified == true' >/dev/null || fail "readiness checks did not pass"

echo
echo "PASS: the scripted role passes the readiness checks and cannot change data, schema or statistics"
