# Changelog

All notable changes to OptiSchema Slim are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

Every pull request adds its entry under **Unreleased**. A release moves those entries under a new version heading.

## [Unreleased]

## [0.4.0] - 2026-12-06

See where database time goes and which session is blocking the rest, on any PostgreSQL 14 or later server, without an agent. This release combines the [0.4.0-rc1](#040-rc1---2026-12-05) and [0.4.0-rc2](#040-rc2---2026-12-06) pre-releases; their sections below describe each change in detail.

**Upgrading from 0.3.0:** no action is needed. OptiSchema now holds 1 to 4 connections instead of 2 to 10; set `DB_POOL_MAX_SIZE` if you want more. Behind PgBouncer or RDS Proxy in transaction mode, set `DB_POOLER=transaction`.

### Added

- **Database load by query**, like Amazon RDS Performance Insights: average active sessions over time, sliced by wait event, SQL, user, host, application, database or session type, with a Top SQL table showing calls/sec, rows/sec and latency per call. Samples every 10 seconds, keeps 7 days, and stores SQL only with literals removed. ([#38](https://github.com/arnab2001/Optischema-Slim/issues/38), [#69](https://github.com/arnab2001/Optischema-Slim/issues/69))
- **Lock tree and blocking graph**: which session blocks which, drawn as a network with root blockers as hubs, idle-in-transaction blockers in amber and deadlock cycles in red, plus the nested lock tree with lock modes and wait times. Cancel and terminate SQL can be copied; OptiSchema never runs it. ([#65](https://github.com/arnab2001/Optischema-Slim/issues/65), [#70](https://github.com/arnab2001/Optischema-Slim/issues/70))
- **Showcase demo**: `make showcase` starts a seeded shop database with live traffic, lock chains, a deadlock, Health findings and a finished before/after report, with a [walkthrough](demo/showcase.md).
- Works through **PgBouncer and RDS Proxy** with `DB_POOLER=transaction`, and the pool is configurable with `DB_POOL_MIN_SIZE`, `DB_POOL_MAX_SIZE` and `DB_POOL_MAX_IDLE_SECONDS`. ([#37](https://github.com/arnab2001/Optischema-Slim/issues/37))
- A **HypoPG** hint where it is missing, with install steps and an [Enable HypoPG](docs/connect-database.md#enable-hypopg) guide.
- **Locked, hash-verified dependencies** and base images pinned by digest. ([#36](https://github.com/arnab2001/Optischema-Slim/issues/36))
- This changelog.

### Changed

- OptiSchema holds fewer connections on your database: 1 to 4 instead of 2 to 10. ([#37](https://github.com/arnab2001/Optischema-Slim/issues/37))
- One logo everywhere, and a landing page that describes what ships today.

### Fixed

- The schema health scan no longer waits behind a lock queued on a table; it skips that table and says so.
- Load history strips PostgreSQL 16 numeric literals written with `_` separators or `0o`/`0b` prefixes.

### Removed

- The waitlist form and its hardcoded Supabase key from the landing page.

## [0.4.0-rc2] - 2026-12-06

Pre-release. See where database time goes by query, see which session blocks which, and demo it all with live data.

### Added

- Where HypoPG is missing, the connection check and "Not tested" index suggestions say in one line why it is recommended, with install steps for Debian, RHEL, Docker, Amazon RDS and Azure in a **How to enable** dropdown, and a new [Enable HypoPG](docs/connect-database.md#enable-hypopg) guide.
- The landing page shows database load by query and the blocking graph, and links the showcase demo.
- A showcase demo: `make showcase` starts PostgreSQL 18 with a seeded shop, six services of live traffic, four lock scenarios including a deadlock, schema problems for the Health page and a finished before/after report, so every page has data within minutes. [demo/showcase.md](demo/showcase.md) has a walkthrough to present it.
- A blocking graph above the lock tree, drawn as a network: one circle per session, sized by how many sessions wait on it, with arrows from each blocking session to the sessions waiting on it, so root blockers stand out as hubs and waiting sessions as leaves. Each chain is laid out on its own and packed to fit the panel; positions stay put between refreshes. Drag to pan, pinch or Ctrl/Cmd + scroll to zoom, drag a session to move it, and click one for its query and copyable cancel and terminate SQL. Root blockers are red, idle-in-transaction roots amber, deadlock cycles red with curved arrows. In a lock queue, arrows implied by a path through another waiter are left out. Draws up to 400 sessions. Arrows animate in the direction the wait flows and root blockers pulse; dragging a session pulls its chain along, selecting one highlights its whole chain, and **Focus in graph** in the lock tree jumps to a session. ([#70](https://github.com/arnab2001/Optischema-Slim/issues/70))
- A read-only lock tree showing root blockers, nested waiting sessions, lock details, wait durations and deadlock cycles. The Monitor links to it when sessions are blocked; cancel and terminate commands can be copied but are never run by OptiSchema. ([#65](https://github.com/arnab2001/Optischema-Slim/issues/65))

### Changed

- The database load chart is driven by queries, like Amazon RDS Performance Insights. Slice average active sessions by wait event (`Lock:relation`, `IO:DataFileRead`, `CPU`), SQL, host, user, session type, application or database, as bars or lines. A Dimensions table below lists Top SQL, waits, hosts, users and more; selecting a row filters the chart. Top SQL shows calls/sec, rows/sec and ms/call from `pg_stat_statements` on PostgreSQL 14+. SQL text is stored only with literals removed. Load history recorded by v0.4.0-rc1 is not carried over. ([#69](https://github.com/arnab2001/Optischema-Slim/issues/69))

### Fixed

- Load history now strips PostgreSQL 16 numeric literals written with `_` separators (`1_000_000`) or `0o`/`0b` prefixes, which were stored as typed.
- The schema health scan waited forever when a table had a lock queued on it, for example an `ALTER TABLE` behind a long transaction. It now sizes tables from the catalog without locking them, runs each check with a 1-second lock timeout scoped to its own transaction (so it also holds behind PgBouncer in transaction mode), and reports a table it could not read as skipped. The unused-index scan uses the same timeout.

## [0.4.0-rc1] - 2026-12-05

Pre-release. See database load at a glance, hold fewer connections, work through PgBouncer and RDS Proxy, and build from locked dependencies.

### Added

- A database load chart at the top of the dashboard, in the style of Amazon RDS Performance Insights: average active sessions over time, stacked by wait class (CPU, IO, Lock, LWLock and others), for 15 minutes to 24 hours. OptiSchema samples `pg_stat_activity` every 10 seconds (`LOAD_SAMPLE_INTERVAL`) and keeps 7 days. Missing samples show as gaps, and the chart warns when the role cannot see other roles' sessions. ([#38](https://github.com/arnab2001/Optischema-Slim/issues/38))
- Works through PgBouncer and RDS Proxy: set `DB_POOLER=transaction` to turn off asyncpg's prepared-statement cache and the `search_path` startup parameter, which transaction poolers reject. Without it, the connection error now names the setting. ([#37](https://github.com/arnab2001/Optischema-Slim/issues/37))
- `DB_POOL_MIN_SIZE`, `DB_POOL_MAX_SIZE` and `DB_POOL_MAX_IDLE_SECONDS` set the connection pool. The connection status and the sidebar show how many connections OptiSchema holds. ([#37](https://github.com/arnab2001/Optischema-Slim/issues/37))
- Locked dependencies: `backend/requirements.lock` pins every Python package, including transitive ones, by version and hash. The image installs it with `pip install --require-hashes`, base images are pinned by digest, CI fails when a lock is out of date, and Dependabot proposes weekly updates. `make lock` regenerates the locks. ([#36](https://github.com/arnab2001/Optischema-Slim/issues/36))
- Dependabot groups minor and patch updates, opens each major update on its own, and keeps the Python 3.11 and Node 20 base images on their lines.
- This changelog, backfilled for v0.2.0 and v0.3.0.
- A CI check that fails a pull request without an entry here, a pull request template, and a `skip-changelog` label for changes with nothing to tell users.

### Changed

- OptiSchema holds fewer connections on your database: the pool is now 1 to 4 connections instead of 2 to 10. ([#37](https://github.com/arnab2001/Optischema-Slim/issues/37))
- One logo everywhere: the "OS" pixel monogram, redrawn as a sharp SVG, now appears in the app, the landing header, favicons, the README and social previews.
- The landing page is back to its earlier design, with current facts: the published image, the seeded demo, Kubernetes as a third way to run it, and the AI providers that exist (Gemini, OpenAI, DeepSeek, Ollama). Feature screenshots are served from the site instead of raw GitHub links.
- README and landing page describe the Kubernetes install, the monitoring role and certificate verification; roadmap marks M2 and M3 shipped.

### Removed

- "Request Early Access", the waitlist form and its hardcoded Supabase key from the landing page.
- The duplicate monogram images.
- Unused Supabase waitlist function and its `VITE_SUPABASE_ANON_KEY` environment variable.
- Unused mockup images with retired branding.

## [0.3.0] - 2026-12-05

Keep collecting without a laptop: run one always-on instance next to your database.

### Added

- Published container image `ghcr.io/arnab2001/optischema-slim` for amd64 and arm64. Release tags publish it after the backend tests and a health-check smoke test pass. `latest` tracks the newest stable release, and release candidates never move it. ([#30](https://github.com/arnab2001/Optischema-Slim/pull/30))
- Kubernetes manifests in `deploy/kubernetes`: one replica, a volume for history, the connection string from a Secret, observation-only mode, a non-root security context, and example Secret and NetworkPolicy. A kind smoke test checks that history survives a pod restart and that a report spanning the restart names the break. ([#31](https://github.com/arnab2001/Optischema-Slim/pull/31))
- `/api/health/live`, a liveness endpoint that does not query the database. ([#31](https://github.com/arnab2001/Optischema-Slim/pull/31))
- `scripts/monitoring-role.sql`, which creates a least-privilege role (`pg_monitor`, `CONNECT`, `EXECUTE` on `pg_control_system()`), with optional `hypopg` and `explain_schema`. CI checks it on PostgreSQL 14 and 18. ([#32](https://github.com/arnab2001/Optischema-Slim/pull/32))
- Certificate verification guidance for `sslmode=verify-full` and `sslrootcert`, including the Amazon RDS CA bundle and CA mounts for Docker and Kubernetes. ([#33](https://github.com/arnab2001/Optischema-Slim/pull/33))
- CI workflows for the image, the Kubernetes smoke test, the monitoring role and live TLS verification.

### Changed

- The README, the setup guide and the landing page use the published image instead of a local build. ([#30](https://github.com/arnab2001/Optischema-Slim/pull/30))
- TLS failures now say what is wrong: a certificate that does not match the host, a CA that is not trusted, an expired certificate, an unreadable CA file, or a missing `sslrootcert`. ([#33](https://github.com/arnab2001/Optischema-Slim/pull/33))

### Fixed

- With `DATABASE_URL` set, OptiSchema connected once at startup and stayed disconnected if PostgreSQL was not ready yet. It now retries with backoff, and stops retrying once someone connects, switches or disconnects in the UI. ([#31](https://github.com/arnab2001/Optischema-Slim/pull/31))
- Reopening a saved connection used `sslmode=require` at most, which silently dropped `verify-full`. Saved connections now keep `sslmode` and `sslrootcert`. ([#33](https://github.com/arnab2001/Optischema-Slim/pull/33))
- A malformed connection URL returned a server error instead of a connection message. ([#33](https://github.com/arnab2001/Optischema-Slim/pull/33))

## [0.2.0] - 2026-12-04

Track the outcome of one PostgreSQL change.

### Added

- Tracked queries: pick a statement from `pg_stat_statements`, mark a deployment, and compare call counts and mean execution time per call between a baseline window and a comparison window. Statistics resets, gaps and restarts make a result inconclusive and say why. ([#12](https://github.com/arnab2001/Optischema-Slim/pull/12))
- Measured visibility: the share of server statement time the role can list, the roles hidden without `pg_read_all_stats`, and a move to the database where the work runs. ([#12](https://github.com/arnab2001/Optischema-Slim/pull/12))
- A seeded demo (`docker-compose.outcome.yml` and `demo/query-outcome.sh`) with Improvement, Regression and Inconclusive fixtures. ([#12](https://github.com/arnab2001/Optischema-Slim/pull/12))
- Setup and connect-a-database guides. ([#21](https://github.com/arnab2001/Optischema-Slim/pull/21))
- Feedback and bug issue forms, and a **Share feedback** link in the app. ([#22](https://github.com/arnab2001/Optischema-Slim/pull/22))

### Changed

- The landing page describes v0.2.0 and is served at the site root. ([#20](https://github.com/arnab2001/Optischema-Slim/pull/20))

### Fixed

- The stale check compared the database clock with the app clock. ([#23](https://github.com/arnab2001/Optischema-Slim/pull/23))
- The collector lock failed to import on Windows. ([#23](https://github.com/arnab2001/Optischema-Slim/pull/23))
- A stale plaintext `active_connection` setting is removed at startup. ([#23](https://github.com/arnab2001/Optischema-Slim/pull/23))

### Removed

- The broken sandbox Compose file and its load generator targets. ([#23](https://github.com/arnab2001/Optischema-Slim/pull/23))

## [0.0.1] - 2026-02-11

- First tagged release.

[Unreleased]: https://github.com/arnab2001/Optischema-Slim/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/arnab2001/Optischema-Slim/compare/v0.3.0...v0.4.0
[0.4.0-rc2]: https://github.com/arnab2001/Optischema-Slim/compare/v0.4.0-rc1...v0.4.0-rc2
[0.4.0-rc1]: https://github.com/arnab2001/Optischema-Slim/compare/v0.3.0...v0.4.0-rc1
[0.3.0]: https://github.com/arnab2001/Optischema-Slim/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/arnab2001/Optischema-Slim/compare/v0.0.1...v0.2.0
[0.0.1]: https://github.com/arnab2001/Optischema-Slim/releases/tag/v0.0.1
