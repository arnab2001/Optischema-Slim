# Measure one PostgreSQL change

## Seeded image quickstart

From the checkout matching the release candidate, set `OPTISCHEMA_IMAGE` to its versioned image tag or digest. For a developer build, use `docker build -t optischema-slim:alpha-candidate .` and set the variable to `optischema-slim:alpha-candidate`. Then run:

```sh
OPTISCHEMA_IMAGE=optischema-slim:alpha-candidate docker compose -f docker-compose.outcome.yml up -d
```

Open `http://127.0.0.1:8452/tracked-queries`. After the seed service collects both windows, **Tracked queries** shows the indexed workload report. The Compose project uses two dedicated volumes and publishes only the app on loopback. To replay with fresh fixture history, run the same Compose command with `down -v` before starting it again. This deletes the two outcome-demo volumes and their evidence.

## Local validation fixture

From a fresh checkout on macOS or Linux, install PostgreSQL server binaries with the matching pg_stat_statements extension, Node.js and npm, uv, curl and OpenSSL. Put initdb, pg_ctl, createdb and psql on PATH. The reference fixture uses PostgreSQL 18.7, Python 3.11 and the frontend lockfile. Run as a regular user.

```sh
./demo/query-outcome.sh
```

The script starts a private PostgreSQL instance and the app on loopback. It creates four fixed 150,000-row workloads in a fresh database. It then tracks each query, runs traffic, records an index creation, index removal or statistics reset, and saves comparison windows through the same API the dashboard uses. Allow about a minute for sampling plus time for dependency installation and the frontend build. No API keys are needed.

Open the Tracked queries URL printed in the terminal. Under **Tracked queries**, choose an investigation. The deployment reference identifies the scenario. Inspect the call counts, mean execution time and coverage in each window. Expand **Inspect sample intervals** to read individual rates and gaps. **Export report as JSON** saves the same evidence at full precision.

| Fixture | Expected report |
|---|---|
| add_index | Improvement after indexing an equality lookup |
| drop_index | Regression after returning to a sequential scan |
| reset | Inconclusive with a missing statement or epoch change |
| selective_reset | Inconclusive after the tracked statement’s counters restart between windows |

A fresh checkout on Apple Silicon with PostgreSQL 18.7 and Node 24 completed in 66 seconds with dependencies available in the local package caches. It observed a 99.31% reduction for the indexed lookup. After the reset the collector SQL averaged 0.24 ms per poll over six polls at a two-second interval. This measures database execution time for this fixture. Collection latency, CPU, storage costs and workload effects depend on the target. The app defaults to a 30-second polling interval outside this demo.

To try another query, choose **Track query** in Monitor’s Query Impact Explorer. Keep OptiSchema running while traffic executes. Record a deployment reference, select baseline and comparison windows with at least two samples each, then save. Use **Refresh report** after more traffic arrives. The mean is total execution time divided by calls within observed intervals. A production before/after difference can also reflect changes in traffic or cache state.

Press Ctrl-C in the terminal to stop both demo processes. A repeat invocation creates fresh PostgreSQL and SQLite data. For a terminal-only check that exits automatically, run `./demo/query-outcome.sh --check`. On PostgreSQL 18, run `DEMO_PGSS_VERSION=1.10 ./demo/query-outcome.sh --check` to check a selective reset without a per-statement epoch timestamp.

If startup reports a port conflict, set DEMO_DB_PORT and DEMO_APP_PORT to unused loopback ports. A missing extension or preload error means the PostgreSQL installation needs its matching pg_stat_statements library. On an existing database, ask the DBA to preload and install it and provide the required visibility. Tracking reads top-level and per-role counters from pg_stat_statements 1.9 or later. On versions without a per-statement stats_since timestamp, the collector uses global resets, evictions, missing rows and decreasing counters as reset signals. A targeted reset occurring entirely between polls can escape detection on those versions.


Query tracking uses PostgreSQL's system identifier together with the database OID. If the tracking role cannot read the system identifier, ask the DBA to grant that role `EXECUTE` on `pg_catalog.pg_control_system()`. Tracking and cached query analysis require verified identity. A role without identity access can still view available query metrics and request fresh analysis. Independently initialized clusters stay distinct even when they use the same tunnel address. Physical copies that retain the same PostgreSQL system identifier require distinct cluster identities before tracking them with one OptiSchema instance.

Existing endpoint-keyed history remains in SQLite. Create new tracked queries after upgrading because the old endpoint alone cannot identify its original cluster. New samples record their polling interval. Samples without a recorded interval cannot establish report coverage.


## Restricted staging setup

Use a separately initialized SQLite path and a staging-specific PostgreSQL login. Have the database owner enable `pg_stat_statements` and grant visibility, for example via `pg_read_all_stats` where appropriate. Revoke schema creation rights for the observation role, including inherited PUBLIC grants if applicable. Validate CREATE and statistics reset are denied on that staging database. Do not grant write or superuser access to the role.

Start the app with `OBSERVATION_ONLY=true` and supply `DATABASE_URL` through your existing runtime secret injection. Bind the app port to loopback, use a DB connection with verified TLS for remote PostgreSQL and keep the SQLite history on a local writable volume. The active DSN stays in process memory. Restart uses the injected DSN again. Credentials typed into the app are session-only unless the separate saved-connection workflow is used outside observation-only mode.

For an upgrade from a legacy connection profile, create a fresh history directory and rotate credentials that were previously persisted. Keep old history as a restricted backup if needed. After loading the new UI, the previous browser connection-storage key is cleared. The new SQLite file avoids carrying the earlier plaintext connection setting forward.

One process owns a history database at a time. Each verified PostgreSQL target supports up to 50 tracked query identities. Samples expire after 14 days, and saved deployment references survive expiry. Stopping a query preserves evidence within that period and restarting collection begins a new epoch.
