# Set up OptiSchema Slim

This guide covers five ways to run OptiSchema, what a healthy first connection looks like, and how to upgrade or remove it. To connect your own database, continue with [Connect a database](connect-database.md).

| You want to | Use | Needs |
|---|---|---|
| See a finished before/after report in a few minutes | [Seeded demo with Docker](#seeded-demo-with-docker) | Docker with Compose |
| Demo every feature with live data: load, locks, health findings and a report | [Showcase demo](../demo/showcase.md) (`make showcase`) | Docker with Compose |
| Use it on your own database | [Run the image](#run-the-image) | Docker |
| Keep collecting for days without your laptop | [Run in Kubernetes](#run-in-kubernetes) | A Kubernetes cluster that can reach the database |
| Use it with local PostgreSQL binaries instead of Docker | [Seeded demo without Docker](#seeded-demo-without-docker) | PostgreSQL 14+ server binaries, uv, npm |
| Change the code | [Local development](#local-development) | Python 3.11, Node.js 20+ |

AI analysis is optional everywhere. Query tracking, reports and exports work without an API key.

## Seeded demo with Docker

From a checkout of this repository:

```sh
OPTISCHEMA_IMAGE=ghcr.io/arnab2001/optischema-slim:latest docker compose -f docker-compose.outcome.yml up -d
```

Open `http://127.0.0.1:8452`. A seed service creates a workload, tracks a query, adds an index and collects both comparison windows. It takes about a minute. Choose **Open seeded comparison** when it appears.

You should see an **Improvement** verdict for the `add_index` fixture, with call counts, mean execution time per call and evidence coverage for both windows.

To start again with fresh evidence:

```sh
OPTISCHEMA_IMAGE=ghcr.io/arnab2001/optischema-slim:latest docker compose -f docker-compose.outcome.yml down -v
```

`down -v` deletes the demo's two volumes and their history.

## Run the image

```sh
docker run --rm -p 127.0.0.1:8080:8080 -v optischema-history:/app/data ghcr.io/arnab2001/optischema-slim:latest
```

Open `http://127.0.0.1:8080` and connect a database. The `optischema-history` volume keeps tracked queries and samples when the container stops. Port 8080 is bound to loopback because the UI has no login.

OptiSchema collects samples only while it runs. If you track a change across days, keep the container running for the whole period. A report shows any time the collector was stopped as a gap.

### Start with a fixed connection

To skip the connection screen and stop the UI from changing the connection, pass the connection string from your secret store:

```sh
docker run --rm -p 127.0.0.1:8080:8080 -v optischema-history:/app/data \
  -e DATABASE_URL="$DATABASE_URL" -e OBSERVATION_ONLY=true ghcr.io/arnab2001/optischema-slim:latest
```

In observation-only mode the connection string stays in process memory and is not saved.

### Image tags

Each release publishes `ghcr.io/arnab2001/optischema-slim` for amd64 and arm64:

| Tag | Points to |
|---|---|
| `latest` | The newest stable release |
| `0.3.0`, for example | That release. Pin a version for an always-on install. |
| `0.3.0-rc1`, for example | A release candidate. Never tagged `latest`. |

To build the image from a checkout instead, run `docker build -t optischema-slim .` and use `optischema-slim` wherever these guides show the `ghcr.io` image.

## Run in Kubernetes

To compare windows across days, run one instance next to the database so collection does not stop when your laptop sleeps. [deploy/kubernetes](../deploy/kubernetes/README.md) has the manifests: one replica, a volume for history, the connection string from a Secret, and observation-only mode.

```sh
kubectl create namespace optischema
kubectl create secret generic optischema-database -n optischema --from-literal=url="$DATABASE_URL"
kubectl apply -k deploy/kubernetes
kubectl port-forward -n optischema svc/optischema 8080
```

## Seeded demo without Docker

This runs PostgreSQL and the app as local processes in a temporary directory. Install PostgreSQL server binaries with the matching `pg_stat_statements` library, Node.js with npm, [uv](https://docs.astral.sh/uv/), curl and OpenSSL, and put `initdb`, `pg_ctl`, `createdb` and `psql` on your `PATH`.

```sh
./demo/query-outcome.sh
```

Open the Tracked queries URL that the script prints. It runs four fixtures: an added index (Improvement), a dropped index (Regression), a statistics reset and a targeted counter reset (both Inconclusive). Press Ctrl-C to stop and discard everything.

For a terminal-only check that exits on its own:

```sh
./demo/query-outcome.sh --check
```

On an Apple Silicon laptop this takes about a minute. The demo notes in [demo/query-outcome.md](../demo/query-outcome.md) describe each fixture and the measured collection overhead.

## Local development

```sh
make install       # backend virtualenv and frontend packages, from the lock files
make dev-backend   # FastAPI on http://localhost:8080
make dev-frontend  # Vite on http://localhost:5173, proxies /api to :8080
```

`make install` uses `python3.11`. If you do not have it, install it with `uv python install 3.11` and pass its path:

```sh
make install PYTHON="$(uv python find 3.11)"
```

Open `http://localhost:5173`. To point the frontend at a backend on another port, set `VITE_PROXY_TARGET`, for example `VITE_PROXY_TARGET=http://127.0.0.1:8453 npm run dev`.

Run the backend tests:

```sh
cd backend && ./venv/bin/python -m pytest -q tests
```

Check the frontend:

```sh
cd frontend && npx tsc --noEmit -p . && npm run build
```

If `npx tsc` reports options that "have been removed", your `node_modules` is not the locked version. Run `npm ci` to restore it.

### Dependencies

Every dependency is locked to an exact version and hash:

| Edit | Then |
|---|---|
| `backend/requirements.txt` (the app) or `backend/requirements-dev.txt` (tests and linters) | Run `make lock` (needs [uv](https://docs.astral.sh/uv/)) and commit the updated `backend/requirements.lock` and `backend/requirements-dev.lock`. |
| `frontend/package.json` | Run `npm install` in `frontend` and commit `package-lock.json`. |

The image and CI install with `pip install --require-hashes` and `npm ci`, so a lock that does not match fails the build. Dependabot opens weekly, grouped update pull requests for Python, npm, GitHub Actions and the Docker base images, which are pinned by digest.

## What a healthy first connection looks like

After you connect, OptiSchema shows **Check what this database exposes**:

| Row | Healthy state | If it is not healthy |
|---|---|---|
| Statement statistics (required) | Reading `pg_stat_statements` | The row says what to enable. See [Enable pg_stat_statements](connect-database.md#enable-pg_stat_statements). |
| Wrong database | Not shown | Most statement time runs in another database on the server. Choose **Switch to** that database. |
| Hidden by permissions | Not shown | Other roles' statements are counted but their SQL is hidden. Grant `pg_read_all_stats`. See [Permissions](connect-database.md#permissions). |
| Database identity (for tracking) | Not shown | Tracking cannot tell whether the database was replaced. Grant `EXECUTE` on `pg_control_system()`. |
| Index simulation (optional) | Can test an index with `hypopg` | Suggested indexes are shown as not tested. Everything else works. |

When you connect to the default `postgres` database and most of the server's work runs in another database, OptiSchema connects to that database instead and says so at the top of this checklist. Choose **Use postgres** to go back.

## Configuration

Set these as environment variables on the container or the backend process.

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | unset | Connect on startup. |
| `DB_POOL_MIN_SIZE` | `1` | Initial pool size; at least 0 and no greater than the maximum. |
| `DB_POOL_MAX_SIZE` | `4` | Maximum connections per backend process; 1–20. |
| `DB_POOL_MAX_IDLE_SECONDS` | `300` | Close inactive pool connections after this many seconds; 0 disables idle expiry. |
| `DB_POOLER` | `none` | `none` or `transaction`. Use `transaction` through PgBouncer or RDS Proxy to disable the prepared statement cache and omit the `search_path` startup parameter. |
| `OBSERVATION_ONLY` | `false` | Keep the startup connection fixed and stop the UI from changing it. |
| `LOAD_SAMPLE_INTERVAL` | `10` | Seconds between instance-wide database load snapshots (clamped to 1–300). |
| `POLLING_INTERVAL` | `30` | Seconds between samples of tracked queries (2 to 3600). |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Browser origins allowed to call the API directly. |
| `LLM_PROVIDER` | `gemini` | `gemini`, `openai`, `deepseek` or `ollama`. |
| `GEMINI_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY` | unset | Keys for cloud AI analysis. You can also enter them under **Settings**. |
| `OLLAMA_BASE_URL` | `http://host.docker.internal:11434` | Local model server for `ollama`. |

### What leaves your machine

Collected statistics, tracked-query history and reports stay in the SQLite file on the volume. When you ask for AI analysis with a cloud provider, OptiSchema sends that provider the query text, relevant schema and the query plan. With `ollama`, the request goes to your local model server.

## Upgrade

Pull the new image (`docker pull ghcr.io/arnab2001/optischema-slim:latest`), or rebuild it, and start it with the same volume. History created by an older version stays readable. Queries tracked before v0.2.0 need to be tracked again, because older history did not record which server they came from.

## Remove OptiSchema and its data

```sh
docker volume rm optischema-history
```

This deletes all tracked queries, samples and saved connections. OptiSchema stores nothing in your PostgreSQL database. Roles you created and extensions you enabled, for example from the checklist, stay until you drop them.

## Next

- [Connect a database](connect-database.md): local, Docker, Kubernetes and managed services, permissions and troubleshooting.
- [Report a problem or share feedback](https://github.com/arnab2001/Optischema-Slim/issues/new/choose).
