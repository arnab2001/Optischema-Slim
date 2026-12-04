#!/usr/bin/env bash
# Smoke test for deploy/kubernetes on a kind cluster.
#
#   deploy/kubernetes-smoke/smoke-test.sh
#
# Checks:
#   1. The instance reaches Ready within 120 seconds of `kubectl apply -k`.
#   2. /api/connection/status reports connected and observation_only.
#   3. A tracked query survives deleting the pod (history is on the volume).
#   4. Collection resumes after the restart, and a report across the restart
#      is inconclusive and names the break instead of showing a number.
#
# Needs docker, kind, kubectl, curl and jq. Set KEEP_CLUSTER=1 to keep the
# cluster afterwards, or SKIP_BUILD=1 to reuse an existing optischema-slim:smoke image.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
CLUSTER=${CLUSTER:-optischema-smoke}
NS=optischema
PORT=${PORT:-18490}
API="http://127.0.0.1:$PORT"
# shellcheck disable=SC2016 # $1 is a pg_stat_statements placeholder, not a shell variable
STATEMENT='SELECT count(*) FROM smoke_orders WHERE id = $1'
PF_PID=""
LOAD_PID=""

log() { printf '\n==> %s\n' "$*"; }
fail() { printf '\nFAIL: %s\n' "$*" >&2; kubectl -n "$NS" get pods -o wide >&2 || true; kubectl -n "$NS" logs deploy/optischema --tail=50 >&2 || true; exit 1; }

cleanup() {
  [ -n "$PF_PID" ] && kill "$PF_PID" 2>/dev/null || true
  [ -n "$LOAD_PID" ] && kill "$LOAD_PID" 2>/dev/null || true
  if [ "${KEEP_CLUSTER:-0}" != 1 ]; then kind delete cluster --name "$CLUSTER" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

port_forward() {
  [ -n "$PF_PID" ] && kill "$PF_PID" 2>/dev/null || true
  kubectl -n "$NS" port-forward svc/optischema "$PORT:8080" >/dev/null 2>&1 &
  PF_PID=$!
  for _ in $(seq 1 30); do curl -fsS "$API/api/health/check" >/dev/null 2>&1 && return 0; sleep 1; done
  fail "port-forward to svc/optischema did not answer"
}

psql_exec() { kubectl -n "$NS" exec deploy/smoke-postgres -- psql -qAt -U postgres -d smoke_app "$@"; }

# Waits until the tracked query's latest sample is newer than $1, then prints it.
sample_after() {
  local after=$1 at
  for _ in $(seq 1 60); do
    at=$(curl -fsS "$API/api/tracking/$TRACK/status" | jq -r '.last_sample // empty')
    if [ -n "$at" ] && jq -en --argjson a "$at" --argjson b "$after" '$a > $b' >/dev/null; then echo "$at"; return 0; fi
    sleep 1
  done
  fail "no new sample after $after"
}

log "Creating kind cluster $CLUSTER"
kind get clusters 2>/dev/null | grep -qx "$CLUSTER" || kind create cluster --name "$CLUSTER" --wait 120s

if [ "${SKIP_BUILD:-0}" != 1 ]; then
  log "Building optischema-slim:smoke"
  docker build -t optischema-slim:smoke "$ROOT"
fi
kind load docker-image optischema-slim:smoke --name "$CLUSTER"

log "Checking that the base renders"
kubectl kustomize "$ROOT/deploy/kubernetes" >/dev/null

log "Applying deploy/kubernetes-smoke (base + disposable PostgreSQL)"
start=$(date +%s)
kubectl apply -k "$ROOT/deploy/kubernetes-smoke"
kubectl -n "$NS" rollout status deploy/smoke-postgres --timeout=120s
kubectl -n "$NS" wait --for=condition=Available deploy/optischema --timeout=120s \
  || fail "optischema was not Ready within 120 s"
ready=$(( $(date +%s) - start ))
echo "Ready ${ready}s after apply (limit 120s, includes PostgreSQL start)"

port_forward
# OptiSchema can start before PostgreSQL accepts connections. It retries with
# backoff (up to 30 s apart), so allow one full retry interval.
for _ in $(seq 1 60); do
  status=$(curl -fsS "$API/api/connection/status")
  echo "$status" | jq -e '.connected == true' >/dev/null && break
  sleep 1
done
connected=$(( $(date +%s) - start ))
echo "$status" | jq -c '{connected, observation_only, db: .current_config.database}'
echo "$status" | jq -e '.connected == true and .observation_only == true' >/dev/null \
  || fail "expected connected and observation_only"
echo "Connected ${connected}s after apply"

log "Starting a workload"
psql_exec -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements"
psql_exec -c "CREATE TABLE IF NOT EXISTS smoke_orders AS SELECT i AS id FROM generate_series(1, 50000) i"
psql_exec -c "SELECT count(*) FROM smoke_orders WHERE id = 42" >/dev/null
# One session, one statement every 0.2 s, for up to ten minutes.
( yes "SELECT count(*) FROM smoke_orders WHERE id = 42; SELECT pg_sleep(0.2);" | head -n 6000 \
    | kubectl -n "$NS" exec -i deploy/smoke-postgres -- psql -qAt -U postgres -d smoke_app >/dev/null 2>&1 ) &
LOAD_PID=$!

log "Tracking the statement"
for _ in $(seq 1 30); do
  metrics=$(curl -fsS "$API/api/metrics/?sample_size=500&include_system=true")
  row=$(echo "$metrics" | jq -c --arg q "$STATEMENT" '.metrics[] | select(.query == $q) | {userid, queryid, toplevel}' | head -n1)
  [ -n "$row" ] && break
  sleep 1
done
[ -n "$row" ] || fail "statement not visible in /api/metrics"
target=$(echo "$metrics" | jq '.target')
TRACK=$(curl -fsS -X POST "$API/api/tracking" -H 'content-type: application/json' \
  -d "$(echo "$row" | jq -c --argjson t "$target" '. + {target: $t}')" | jq -r '.id')
echo "Tracked query id $TRACK"

before_start=$(sample_after 0)
sleep 6
before_end=$(sample_after "$before_start")
echo "Baseline samples $before_start .. $before_end"

log "Deleting the pod"
old_pod=$(kubectl -n "$NS" get pod -l app.kubernetes.io/name=optischema -o jsonpath='{.items[0].metadata.name}')
kubectl -n "$NS" delete pod "$old_pod" --wait=true
kubectl -n "$NS" wait --for=condition=Available deploy/optischema --timeout=120s || fail "replacement pod not Ready"
kubectl -n "$NS" rollout status deploy/optischema --timeout=120s
new_pod=$(kubectl -n "$NS" get pod -l app.kubernetes.io/name=optischema -o jsonpath='{.items[0].metadata.name}')
echo "Replaced $old_pod with $new_pod"
port_forward

curl -fsS "$API/api/tracking" | jq -e --argjson id "$TRACK" '[.tracks[] | select(.id == $id)] | length == 1' >/dev/null \
  || fail "tracked query $TRACK is missing after the restart"
echo "Tracked query $TRACK is still listed after the restart"

after_start=$(sample_after "$before_end")
sleep 6
after_end=$(sample_after "$after_start")
echo "Comparison samples $after_start .. $after_end"

curl -fsS -X PUT "$API/api/tracking/$TRACK/change" -H 'content-type: application/json' -d "$(jq -cn \
  --argjson bs "$before_start" --argjson be "$before_end" --argjson as "$after_start" --argjson ae "$after_end" \
  '{reference: "pod restart", deployed: $be, before_start: $bs, before_end: $be, after_start: $as, after_end: $ae}')" >/dev/null
report=$(curl -fsS "$API/api/tracking/$TRACK/report")
echo "$report" | jq -c '{status, reason, baseline: .baseline.samples, comparison: .comparison.samples}'
echo "$report" | jq -e '.status == "Inconclusive" and (.reason | test("Collector|gap"))' >/dev/null \
  || fail "expected an inconclusive report that names the restart"
echo "$report" | jq -e '.baseline.reason == null and .comparison.reason == null' >/dev/null \
  || fail "expected usable evidence on both sides of the restart"

log "PASS: Ready in ${ready}s, connected in ${connected}s, history kept across the pod restart, and the report names the break"
