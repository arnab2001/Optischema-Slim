#!/bin/sh
# Lock scenarios for the showcase, held for LOCK_HOLD_SECONDS, released for
# LOCK_PAUSE_SECONDS, and started again, so the Locks page always has something to show
# and the load chart shows lock waits come and go.
set -u
export PGHOST="${PGHOST:-postgres}" PGUSER="${PGUSER:-postgres}" PGDATABASE="${PGDATABASE:-optischema_showcase}"
HOLD=${LOCK_HOLD_SECONDS:-600}
PAUSE=${LOCK_PAUSE_SECONDS:-45}
APPS="'billing-worker','schema-migration','storefront','fulfilment','admin-report','reconciliation','payments-api','refunds-api','inventory-sync','cart-api','deadlock-a','deadlock-b'"
until pg_isready -q; do sleep 1; done
until psql -Atqc "SELECT 1 FROM pg_extension WHERE extname = 'hypopg'" | grep -q 1; do sleep 2; done
run() { PGAPPNAME=$1 psql -q -v ON_ERROR_STOP=0 -c "$2" >/dev/null 2>&1 & }
release() { psql -Atqc "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE application_name IN ($APPS)" >/dev/null; }
trap 'release; exit 0' TERM INT

while true; do
  release
  # 1. A worker opened a transaction and went idle while holding a row lock. A migration
  #    queues behind it for ACCESS EXCLUSIVE, and every later reader and writer queues behind
#    the migration: the classic outage from a harmless-looking ALTER TABLE.
  PGAPPNAME=billing-worker psql -q >/dev/null 2>&1 <<SQL &
BEGIN;
SELECT id FROM subscriptions WHERE id = 1 FOR UPDATE;
\! sleep $HOLD
COMMIT;
SQL
  sleep 1
  run schema-migration "SET lock_timeout = 0; ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz;"
  sleep 1
  run storefront "SELECT count(*) FROM subscriptions WHERE plan = 'pro';"
  run fulfilment "UPDATE subscriptions SET plan = 'plus' WHERE id = 42;"
  run admin-report "SELECT plan, count(*) FROM subscriptions GROUP BY plan;"
  # 2. A reconciliation job locked a table and is still running; payment writes wait for it.
  run reconciliation "BEGIN; LOCK TABLE ledger IN SHARE MODE; SELECT pg_sleep($HOLD); COMMIT;"
  sleep 1
  run payments-api "INSERT INTO ledger (account, amount) VALUES ('payments', 10);"
  run refunds-api "INSERT INTO ledger (account, amount) VALUES ('refunds', -10);"
  # 3. A row lock: a cart update waits on another transaction's update of the same row.
  run inventory-sync "BEGIN; UPDATE inventory SET on_hand = on_hand WHERE product_id = 9997; SELECT pg_sleep($HOLD); COMMIT;"
  sleep 1
  run cart-api "UPDATE inventory SET on_hand = on_hand - 1 WHERE product_id = 9997;"
  # 4. A deadlock, kept visible: PostgreSQL normally resolves one after deadlock_timeout.
  run deadlock-a "BEGIN; SET LOCAL deadlock_timeout = '1h'; UPDATE inventory SET on_hand = on_hand WHERE product_id = 9998; SELECT pg_sleep(2); UPDATE inventory SET on_hand = on_hand WHERE product_id = 9999; COMMIT;"
  run deadlock-b "BEGIN; SET LOCAL deadlock_timeout = '1h'; UPDATE inventory SET on_hand = on_hand WHERE product_id = 9999; SELECT pg_sleep(2); UPDATE inventory SET on_hand = on_hand WHERE product_id = 9998; COMMIT;"
  echo "Lock scenarios running for ${HOLD}s."
  # Hold, but end early if the blocker disappears (someone terminated it to show the chain
  # clearing, or PostgreSQL restarted); the pause below then lets the cleared state show.
  end=$(( $(date +%s) + HOLD ))
  while [ "$(date +%s)" -lt "$end" ]; do
    sleep 5 & wait $!
    psql -Atqc "SELECT 1 FROM pg_stat_activity WHERE application_name = 'billing-worker'" 2>/dev/null | grep -q 1 \
      || { echo "Scenario sessions ended early."; break; }
  done
  release
  echo "Locks released for ${PAUSE}s."
  sleep "$PAUSE" & wait $!
  until pg_isready -q; do sleep 1; done
done
