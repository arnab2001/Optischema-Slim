#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
lab=$(mktemp -d "${TMPDIR:-/tmp}/optischema-outcome.XXXXXX")
app_pid=""
pg_started=""
cleanup() {
  if [[ -n "$app_pid" ]]; then kill "$app_pid" 2>/dev/null || true; wait "$app_pid" 2>/dev/null || true; fi
  if [[ -n "$pg_started" ]]; then pg_ctl -D "$lab/pg" -m fast stop >/dev/null; fi
  rm -rf "$lab"
}
trap cleanup EXIT
for tool in initdb pg_ctl createdb psql uv npm openssl curl; do command -v "$tool" >/dev/null || { echo "Install $tool and retry."; exit 1; }; done
port=${DEMO_DB_PORT:-55439}
app_port=${DEMO_APP_PORT:-18452}
export DEMO_APP_URL="http://127.0.0.1:$app_port"
export PGPASSWORD
PGPASSWORD=$(openssl rand -hex 18)
printf '%s\n' "$PGPASSWORD" > "$lab/password"
initdb -D "$lab/pg" -U demo --auth=scram-sha-256 --pwfile="$lab/password" --no-locale -E UTF8 >/dev/null
pg_ctl -D "$lab/pg" -l "$lab/postgres.log" -o "-p $port -k /tmp -c listen_addresses=127.0.0.1 -c shared_preload_libraries=pg_stat_statements" start
pg_started=yes
export PGHOST=127.0.0.1 PGPORT="$port" PGUSER=demo
createdb optischema_outcome_demo
if [[ -n "${DEMO_PGSS_VERSION:-}" ]]; then
  psql -d optischema_outcome_demo -v ON_ERROR_STOP=1 -v extension_version="$DEMO_PGSS_VERSION" <<'SQL'
CREATE EXTENSION pg_stat_statements VERSION :'extension_version';
SQL
else
  psql -d optischema_outcome_demo -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION pg_stat_statements'
fi
uv venv --quiet --python 3.11 "$lab/venv"
uv pip install --quiet --python "$lab/venv/bin/python" -r "$root/backend/requirements.txt"
if [[ ! -x "$root/frontend/node_modules/.bin/vite" ]]; then npm --prefix "$root/frontend" ci --legacy-peer-deps; fi
npm --prefix "$root/frontend" run build -- --outDir "$lab/static" >"$lab/build.log"
export DATABASE_URL="postgresql://demo:$PGPASSWORD@127.0.0.1:$port/optischema_outcome_demo"
export DATABASE_PATH="$lab/history.sqlite" POLLING_INTERVAL=2 OPTISCHEMA_STATIC_DIR="$lab/static"
cd "$lab"
"$lab/venv/bin/python" -m uvicorn main:app --app-dir "$root/backend" --host 127.0.0.1 --port "$app_port" >"$lab/app.log" 2>&1 &
app_pid=$!
for i in {1..60}; do
  kill -0 "$app_pid" || { cat "$lab/app.log"; exit 1; }
  if curl -fsS "$DEMO_APP_URL/api" >/dev/null 2>&1; then break; fi
  sleep 1
done
"$lab/venv/bin/python" "$root/demo/query_outcome.py"
echo "Open $DEMO_APP_URL/dashboard and expand Tracked queries. Press Ctrl-C to stop and discard this demo."
if [[ "${1:-}" != "--check" ]]; then wait "$app_pid"; fi
