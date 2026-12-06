<div align="center">
  <img src="frontend/public/logo.svg" alt="OptiSchema Slim logo" height="96">
  <p><strong>Prove a PostgreSQL change made queries faster.</strong></p>
  <a href="https://github.com/arnab2001/Optischema-Slim/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="MIT license"></a>
  <a href="https://github.com/arnab2001/Optischema-Slim/releases"><img src="https://img.shields.io/github/v/release/arnab2001/Optischema-Slim" alt="Latest release"></a>
</div>

OptiSchema Slim is a self-hosted PostgreSQL workbench. Pick a costly query, ship your fix through your normal deployment process, mark the deployment, and get a before/after report you can paste into the pull request.

- **Measured, not estimated.** Reports compare call counts and mean execution time per call from `pg_stat_statements` before and after your deployment. A planner estimate never counts as a measured result.
- **Honest about evidence.** Statistics resets, missing samples and restarts make a result inconclusive and say why, instead of producing a number.
- **Shows what it cannot see.** It measures how much of the server's statement time it can list, names roles hidden by permissions, and moves you to the database where the work runs.
- **Database load, by query.** Average active sessions over time, like Amazon RDS Performance Insights: slice by wait event, SQL, host, user, application, database or session type, and pick a Top SQL row to see where its time goes, with calls/sec, rows/sec and latency per call. SQL literals are stripped before anything is stored.
- **Lock tree.** See blocking chains as a graph of sessions: root blockers are hubs, waiting sessions are leaves, deadlocks are red. Click a session for its query and copyable cancel or terminate SQL; the nested tree below lists every lock. Read-only snapshots.
- **Index ideas, labelled.** Suggested indexes are tested against the planner with HypoPG when it is installed, and marked not tested when it is not ([enable HypoPG](docs/connect-database.md#enable-hypopg)).
- **AI is optional.** Tracking, reports and exports work without it. Cloud AI providers receive query text, schema and plans only when you ask for analysis; Ollama keeps it local.

## Quickstart

See a finished report with only Docker, from a checkout of this repository:

```sh
OPTISCHEMA_IMAGE=ghcr.io/arnab2001/optischema-slim:latest docker compose -f docker-compose.outcome.yml up -d
```

Open `http://127.0.0.1:8452` and choose **Open seeded comparison** after about a minute.

Run it against your own database:

```sh
docker run --rm -p 127.0.0.1:8080:8080 -v optischema-history:/app/data ghcr.io/arnab2001/optischema-slim:latest
```

Open `http://127.0.0.1:8080` and connect.

**Run it in Kubernetes.** One always-on instance keeps collecting when your laptop sleeps.
From a checkout, follow the [Kubernetes guide](deploy/kubernetes/README.md) to create the namespace and connection Secret, then apply the manifests:

```sh
kubectl apply -k deploy/kubernetes
```

## Guides

- [Set up OptiSchema Slim](docs/setup.md): the Docker demo, the image, [Kubernetes](docs/setup.md#run-in-kubernetes), a demo without Docker, local development, configuration, upgrades.
- [Connect a database](docs/connect-database.md): Docker and [Kubernetes addresses](docs/connect-database.md#kubernetes), managed services, `pg_stat_statements`, a least-privilege role, troubleshooting.
- [Run OptiSchema in Kubernetes](deploy/kubernetes/README.md): an always-on instance with persistent history.
- [Monitoring role script](scripts/monitoring-role.sql): create a least-privilege database role.
- [Verify the server certificate](docs/connect-database.md#verify-the-server-certificate): use `sslmode=verify-full` with `sslrootcert`.
- [Measure one PostgreSQL change](demo/query-outcome.md): the seeded fixtures and measured collection overhead.
- [Showcase demo](demo/showcase.md): `make showcase` starts every feature with live data (traffic, lock chains, a deadlock, health findings, a finished report) and a walkthrough to present it.

## Requirements

- PostgreSQL 14 or later with `pg_stat_statements` for tracking outcomes. The Monitor works on PostgreSQL 12 and later.
- Docker (images for amd64 and arm64), Kubernetes for an always-on install, or Python 3.11 and Node.js 20 for local development.

## Feedback

OptiSchema is built by one developer, and feedback decides what comes next. [Report a problem or tell us what you need](https://github.com/arnab2001/Optischema-Slim/issues/new/choose). The [roadmap](docs/product/roadmap.md) and [product requirements](docs/product/prd.md) describe the direction.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [changelog](CHANGELOG.md).
