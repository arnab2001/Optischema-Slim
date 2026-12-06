# Future directions: load at a glance, locks, connections and existing backends

**Status:** Working note, December 4, 2026. Ideas to dig into after M2 and M3; nothing here is committed scope.
**Related:** [roadmap](roadmap.md) (M2–M4), [product requirements](prd.md), [scope research](scope-research.md).

## Why this note exists

OptiSchema's current strength is one narrow job: prove that a change made a query faster. People who look after databases also want to see, at a glance, what the database is doing right now, act on it, and keep the history in the tools they already use. These topics came up while comparing tools such as [pg_dash](https://github.com/avamingli/pg_dash), [pgDash](https://pgdash.io/), pganalyze and Amazon RDS Performance Insights.

The question for each topic: **does it help someone act, does it fit a single always-on process with a read-only role, and does it strengthen the measured-outcome promise or just copy a dashboard?**

## Two audiences, different first questions

| | Developer | SRE or database owner |
|---|---|---|
| First question | "Is my query slow, and did my change fix it?" | "Is the database healthy right now, and what is hurting it?" |
| Looks at | One query, its plan, before and after a deploy | The whole server: load, waits, locks, connections, replication |
| Time scale | Minutes to days around a deploy | Right now, and the last few hours or weeks |
| Pain today | Can't see production stats; planner costs aren't proof; no feedback after deploy | Too many dashboards; blocked sessions found late; connection storms; can't tell which deploy caused a regression |
| Action they take | Change a query, add an index, open a PR | Cancel a blocker, tune pooling, roll back a deploy, ask a team to fix a query |

OptiSchema already serves the developer. The ideas below mostly serve the SRE. They earn their place when they **connect back to a change**: "load rose after deploy X, mostly from query Y waiting on IO".

## Topic notes

### 1. Database load at a glance (the Performance Insights view)

**What it is.** A stacked bar chart of *average active sessions* over time, split by wait type (CPU, IO, Lock, LWLock, Client, IPC), with the top statements by load underneath. You see a spike, click it, and the statement causing it is at the top. Per query, the same bars show what that query waits on.

**Market context.** AWS retired the Performance Insights console on July 31, 2026 and moved users to CloudWatch Database Insights. In Standard mode, history beyond 7 days and execution plans may not be available; the full view is in the paid Advanced mode ([AWS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PerfInsights.Overview.html), [CloudWatch Database Insights](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Database-Insights.html)). There is nothing equivalent out of the box for self-managed PostgreSQL, CloudNativePG, Cloud SQL or Azure.

**How we could build it.**
- Sample `pg_stat_activity` once per second: active backends, `wait_event_type`, `wait_event`, `query_id` (PostgreSQL 14+, filled when `pg_stat_statements` is loaded), database, user, application. No extension and no superuser; `pg_monitor` already covers it.
- Store 10-second buckets in SQLite (count of active sessions per wait type per `query_id`), keep raw samples only briefly.
- Where [`pg_wait_sampling`](https://pgxn.org/dist/pg_wait_sampling/) is installed (self-managed, some vendor builds), read its profile instead: it samples inside the server at a higher rate. It is not offered on RDS or Cloud SQL, so the `pg_stat_activity` sampler must be the default.
- Join to `pg_stat_statements` by `query_id` so a load bar links to the same statement the Monitor and tracking use.

**Why it fits.** It answers "what is happening right now" in one screen, works on every provider, and makes tracking richer: a before/after report can also show the wait profile ("IO waits for this query fell by 80% after the index").

**Costs and risks.** One query per second per target; measure it like the collector (target: under 1 ms per sample on the demo). Sampling at 1 s misses sub-second spikes; label it as sampled. Needs an always-on collector to be useful, so it comes **after M3**.

**Verdict: do it.** This is the strongest "at a glance" candidate and the natural home for the RDS-style chart.

### 2. Locks and blocking

**What people want.** "Who is blocking whom, for how long, and what is the blocker doing?" The common failure: a migration or a long transaction holds a lock, and a queue of requests piles up behind it.

**How we could build it.**
- Live tree from `pg_blocking_pids()` plus `pg_stat_activity`: the blocker at the root with its query, user, application, transaction age and state (often `idle in transaction`), and the waiting sessions under it with their wait time.
- Show lock mode and relation from `pg_locks` for the blocker.
- Record blocking episodes in the load sampler (wait type `Lock`), so the history shows when blocking happened and which statement was at the root.
- **Act, safely:** show and copy `SELECT pg_cancel_backend(pid)` or `pg_terminate_backend(pid)`; never run them automatically, and never in observation-only mode. A later write mode could run them with explicit confirmation and a separate role.

**Tie to the change workflow.** Before a migration, warn about lock impact: `CREATE INDEX` without `CONCURRENTLY` blocks writes on the table; `ALTER TABLE` may take an `ACCESS EXCLUSIVE` lock. Suggest `SET lock_timeout` in the exported migration. This is where locks meet OptiSchema's purpose.

**Verdict: do it.** The live tree is cheap and very useful to SREs; the migration lock warning is cheap and useful to developers.

### 3. Query blocked by another query

This is the same feature as 2, seen from one query: in the query inspector, "this statement spent 35% of its active time waiting on locks in the last hour; it was most often blocked by statement Z". It needs the load sampler from topic 1. **Do it with topic 1.**

### 4. Connections and pooling

**What people want.** "Are we close to `max_connections`? Who is holding connections? Is the pooler the bottleneck?"

**Cheap and universal.**
- Connections by state (active, idle, idle in transaction, waiting) against `max_connections` and reserved slots.
- Breakdown by application, user and client address.
- Long `idle in transaction` sessions, which hold locks and block vacuum.

**Pooler-specific.**
- PgBouncer exposes `SHOW POOLS` and `SHOW STATS` (client wait time, pool saturation) on its admin console. That needs a second connection and credentials, and it is unavailable for managed poolers such as RDS Proxy or Supabase's.
- pgDash and others integrate PgBouncer and Pgpool directly ([pgDash](https://pgdash.io/)).

**Verdict: connection saturation panel yes (part of the at-a-glance page); PgBouncer integration only when someone asks for it.**

### 5. Grafana or SigNoz plugin

**Grafana.** Grafana supports app plugins that bundle pages, data sources and panels, and its PostgreSQL data source already runs SQL against the database ([Grafana PostgreSQL data source](https://grafana.com/docs/grafana/latest/datasources/postgres/)). A plugin would mean a second frontend, written against Grafana's SDK, kept in step with every Grafana release. Grafana Cloud also sells its own Database Observability, which overlaps heavily.

**SigNoz.** We found no third-party app or panel plugin system; integrations are listings or OTLP pipelines, and a community reply says third-party dashboards are not supported ([SigNoz community integrations](https://signoz.io/docs/community/community-integrations/)).

**Better first step for both.**
- Export OptiSchema's own events over OTLP: deployment marked, verdict produced, blocking episode detected. They show up as annotations and logs in either backend.
- Ship ready-made dashboard JSON for Grafana and SigNoz built on those events and on standard PostgreSQL receiver metrics.
- Deep links both ways: from a dashboard panel to the OptiSchema query page (database, query ID, time range), and from OptiSchema to the existing dashboard.

**Verdict: no plugin for now.** Revisit a Grafana app plugin only if users say they will not open a second UI. That is a strong signal, but we have none yet.

### 6. Long term: read history from existing observability backends

**The idea.** Teams already collect PostgreSQL statistics into Grafana (Prometheus, Mimir), SigNoz or another backend, for example through the OpenTelemetry PostgreSQL receiver, which can emit top-query events from `pg_stat_statements` ([receiver](https://pkg.go.dev/github.com/open-telemetry/opentelemetry-collector-contrib/receiver/postgresqlreceiver)). If OptiSchema could read that history, a before/after comparison could cover weeks before OptiSchema was installed, and collection gaps would matter less.

**Hard parts.**
- Every backend has its own query API and authentication.
- Query-level data is often missing or truncated; the receiver's query events are off by default and still beta.
- Query identity must match: `queryid`, database, user and top-level flag, or the comparison is invalid.
- Comparisons must keep their evidence rules: resets and gaps still make a result inconclusive.

**Approach.** One adapter at a time, starting with the backend most feedback names. Prometheus-compatible APIs are the simplest first target. Treat imported history as its own evidence source and label it in reports.

**Verdict: long term, after there are users who ask for it.**

## What we will not do

- Become a general metrics or log store, or accept arbitrary OTLP data.
- Alerting and paging. Existing stacks already do this; we can send events to them.
- Automatic actions on production: no auto-kill of blockers, no automatic index creation.
- Per-execution latency percentiles from `pg_stat_statements`; it only has aggregates. Percentiles need application traces.
- Rebuild a full server-health dashboard (CPU, disk, replication graphs) that exporters and providers already show. Show only what leads to an action in OptiSchema.

## A first sketch of the at-a-glance screen

```text
orders · primary · PostgreSQL 16                         last 1h ▾   live ●
┌ Database load (avg active sessions) ───────────────────────────────────────┐
│ ▇▇▇▅▃▃▃▃▃▅▇█▇▅▃  CPU ■ IO ■ Lock ■ LWLock ■ Client ■   vCPU line ── 4     │
│                  ↑ deploy "add orders_customer_idx"                        │
└────────────────────────────────────────────────────────────────────────────┘
 Now: 2 blocked sessions for 41s  ·  connections 182/200  ·  3 idle in transaction > 5 min
┌ Top statements by load ────────────────────────────┬ Blocking now ─────────┐
│ ▇▇▇▇▇▅ SELECT … FROM orders WHERE customer_id = $1 │ pid 4121 idle in tx   │
│ ▇▇▃    UPDATE inventory SET …                      │  └ 2 waiting (41s)    │
│ ▇▅     INSERT INTO events …                        │  [copy cancel]        │
└────────────────────────────────────────────────────┴───────────────────────┘
```

Everything on it must lead to an action: open the statement, track it, inspect the blocker, or open the deployment's report.

## Proposed sequencing

| When | Milestone idea | Contents | Gate |
|---|---|---|---|
| Short term | M2 (now), M3 | As planned: guides, feedback, always-on instance | — |
| Short term | M4 | PR verdict | Feedback asks for it |
| Mid term | M5: Load at a glance | `pg_stat_activity` sampler, database-load chart by wait type, top statements by load, per-query wait profile in tracking reports, connection saturation | Sampler, chart and top statements by load (sliced by wait, SQL, user, host, application, database) shipped in v0.4.0-rc1 and rc2; per-query wait profile and connection saturation remain ([#67](https://github.com/arnab2001/Optischema-Slim/issues/67)) |
| Mid term | M6: Locks and blocking | Live blocking tree, blocking history, copyable cancel/terminate, migration lock warnings | Live lock tree, blocking graph and copyable cancel/terminate shipped in v0.4.0-rc2; blocking history and migration lock warnings remain |
| Long term | M7: Fit existing backends | OTLP export of events, Grafana and SigNoz dashboard JSON, deep links | Users report which backend they run |
| Long term | M8: Read history from one backend | One read adapter, imported history labelled as its own evidence | A user with that backend asks for it |
| Only on request | — | PgBouncer integration, Grafana app plugin, CloudNativePG replica separation, RDS IAM auth | A concrete request |

M5 and M6 could swap with M4 if feedback says the at-a-glance view matters more than the PR verdict. Add a question to the feedback form when M2 ships: "In an incident, what do you look at first?"

## Open questions

1. ~~Is 1-second sampling of `pg_stat_activity` cheap enough on a busy server with hundreds of connections?~~ Measured for v0.4.0-rc1 on PostgreSQL 18.7 with 309 backends (50 active): the sampler query takes 0.27 ms on the server and 1.2 ms median round trip (p95 1.8 ms). v0.4.0-rc1 samples every 10 seconds by default (`LOAD_SAMPLE_INTERVAL`); 1 second would also be cheap.
2. How long should load history be kept in SQLite, and at what resolution? v0.4.0-rc1 keeps raw 10-second samples for 7 days; revisit if users want longer windows.
3. Should the at-a-glance page become the default landing screen for SREs, with the Monitor for developers?
4. Is a write role for cancel/terminate acceptable to users at all, or should it stay copy-only? v0.4.0-rc2 keeps them copy-only.

## Sources

- [pg_dash](https://github.com/avamingli/pg_dash), [pgDash](https://pgdash.io/), [pganalyze lock monitoring](https://pganalyze.com/blog/postgres-lock-monitoring)
- [Amazon RDS Performance Insights overview](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PerfInsights.Overview.html), [CloudWatch Database Insights](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Database-Insights.html)
- [pg_wait_sampling](https://pgxn.org/dist/pg_wait_sampling/)
- [Grafana PostgreSQL data source](https://grafana.com/docs/grafana/latest/datasources/postgres/), [SigNoz community integrations](https://signoz.io/docs/community/community-integrations/)
- [OpenTelemetry PostgreSQL receiver](https://pkg.go.dev/github.com/open-telemetry/opentelemetry-collector-contrib/receiver/postgresqlreceiver)
