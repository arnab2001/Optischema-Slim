# OptiSchema Slim: scope, database observability, and OpenTelemetry

**Status:** Research and proposed direction. No feature changes.
**Date:** November 26, 2026
**Code baseline:** `main`, commit `a945676`. This is a snapshot from before v0.2.0; several limitations listed here have since been fixed.

## Recommended direction

Build a PostgreSQL tuning workbench that works beside an existing monitoring stack. Focus on evidence, candidate changes, controlled experiments, and measured results.

The useful product hypothesis is: **take a problematic query from an incident to a reviewable, tested database change with little setup.**

This is a proposal, not evidence of demand. AI suggestions, index advice, and query dashboards already exist in competing products. The opportunity needs user interviews and comparative workflow tests.

Keep direct PostgreSQL access for schema, statistics, and hypothetical plans. Add optional OTel export for operating OptiSchema. Add incident links and trace correlation only after identity and measurement are reliable. A general OTLP ingestion service is not an initial requirement.

## What the repository contains

The active application uses React with Vite, FastAPI, asyncpg, and SQLite. Some documentation and older modules still describe an earlier architecture.

| Area | Present in the active code | Boundary |
|---|---|---|
| Deployment | Single image with static frontend and API; demo database and load scripts | Build definitions do not establish production readiness |
| Connections | Saved connections and one global active pool | Saved connections do not provide concurrent fleet monitoring or tenant isolation |
| Query monitoring | Polls `pg_stat_statements`, ranks queries, shows database vitals | Mostly cumulative statistics, without a complete historical query series |
| Query analysis | Reads schema and estimated plans, calls an LLM, routes index/rewrite/advisory responses | Recommendations depend on model output and available evidence |
| Index simulation | HypoPG creates session-local hypothetical indexes and compares planner costs | No measured runtime improvement follows from that comparison alone |
| Schema health | Rules for index usage, redundancy, table shape, foreign keys, and partition candidates | Heuristic findings require workload context |
| Database health | Lock checks, dead-tuple/configuration checks, deterministic score, optional AI explanation | A score is a prioritization heuristic, not an SLO |
| State | SQLite settings, saved analyses, health reports, token usage, index decommission snapshots | The optimization cart is in process memory |
| Change workflow | Cart, SQL export, and SQL apply endpoint | Current transaction handling needs correction before production use |
| OTel | No OTel SDK or OTLP pipeline found in the active application | JSON endpoints under `/api/metrics` are not a Prometheus or OTLP exporter |

Owning code: [application](../../backend/main.py), [frontend routes](../../frontend/src/App.tsx), [connections](../../backend/connection_manager.py), [metrics](../../backend/services/metric_service.py), [analysis](../../backend/services/analysis_orchestrator.py), [simulation](../../backend/services/simulation_service.py), [schema health](../../backend/services/schema_health_service.py), [health checks](../../backend/services/health_scan_service.py), [storage](../../backend/storage.py), and [cart](../../backend/routers/cart.py).

## Current limitations that affect trust

These are source findings. They are not a completed security audit or reproduced database incident.

1. **Estimated improvement appears as verified improvement.** `simulate_index` reports `verification_status="verified"` from EXPLAIN costs. PostgreSQL calls these costs “arbitrary units.” HypoPG supports estimated plans without constructing the real index. Use separate labels for planner estimates and measured results. [Implementation](../../backend/services/simulation_service.py), [PostgreSQL EXPLAIN](https://www.postgresql.org/docs/18/using-explain.html), [HypoPG usage](https://hypopg.readthedocs.io/en/rel1_stable/usage.html).
2. **Parameter substitution can change the plan.** Simulation tries values such as `1`, `'dummy'`, and `NULL`. A syntactically valid plan need not represent production selectivity. Preserve parameter types and record the evidence behind representative values. [Implementation](../../backend/services/simulation_service.py).
3. **Query identity is incomplete.** Query detail lookup uses `queryid` alone. The statistics query does not scope rows to the active database. PostgreSQL groups these records by database, user, query ID, and top-level status. Capture that identity and instance identity before correlation. [Implementation](../../backend/services/metric_service.py), [PostgreSQL statistics](https://www.postgresql.org/docs/18/pgstatstatements.html).
4. **Cache identity is incomplete.** Analysis cache keys use lowercased SQL text without database identity. Connection changes do not clear that cache. Identical SQL can therefore reuse another database's result. Lowercasing also merges case-sensitive literal differences. [Cache key](../../backend/routers/analysis.py), [connection routes](../../backend/routers/connection.py).
5. **QPS does not describe the latest interval.** Vitals divides cumulative calls by time since reset or startup. Its fallback uses transaction counts. Store reset-aware deltas and distinguish query rate from transaction rate. [Implementation](../../backend/services/metric_service.py).
6. **The latency chart is not an execution histogram.** Dashboard math buckets each query group by mean latency. It cannot establish per-execution percentiles. [Implementation](../../frontend/lib/dashboard-math.ts).
7. **Change execution can introduce blocking.** Cart apply strips `CONCURRENTLY` to fit index creation inside one transaction. Export preserves it but wraps commands in `BEGIN` and `COMMIT`, which conflicts with concurrent index creation. A database transaction does not make every operational change safe. [Implementation](../../backend/routers/cart.py), [PostgreSQL index creation](https://www.postgresql.org/docs/18/sql-createindex.html).
8. **Privacy is conditional.** Cloud providers receive prompts built from queries, schema, and plans. The service also writes full prompts to local files. The README claim that schema and queries never leave localhost needs qualification. [Prompt handling](../../backend/services/llm_service.py), [providers](../../backend/llm/factory.py), [README](../../README.md).
9. **Local application assumptions need explicit boundaries.** Mounted routers have no authentication dependency, and the active pool is global. Connection and simulation helpers can attempt extension creation. The startup log includes the configured database URL. Shared deployment needs access control, credential redaction, and explicit database permissions. [Application](../../backend/main.py), [connections](../../backend/connection_manager.py), [simulation](../../backend/services/simulation_service.py).

Older modules also import files absent from this checkout, such as `tenant_context` and `collector`. Their existence does not establish active tenancy or collection behavior. The active entry point is `main.py`.

## How PostgreSQL observability works

There are three distinct views:

| View | Collection path | Main question |
|---|---|---|
| Application calls | OTel instrumentation in the driver/application exports spans through a Collector | Which request or service spends time on database calls? |
| Server health and workload | Collector PostgreSQL receiver, Prometheus exporter, or provider integration reads statistics and logs | Is the database saturated, blocked, or dominated by particular queries? |
| Database diagnosis | Statistics, waits, plans, schema, and workload history feed a specialist tool or manual investigation | Why does this happen, and which change helps? |

OTel database spans describe caller-observed duration. They do not automatically separate network, server execution, retries, and other client overhead. Instrumentation determines the exact boundaries. [Database span conventions](https://opentelemetry.io/docs/specs/semconv/db/database-spans/).

PostgreSQL documents statistics views, logs, and dynamic tracing. The reviewed core documentation does not document a built-in OTLP exporter. OTel integration commonly happens around PostgreSQL through clients and collectors. This describes supported architectures, not a measured adoption percentage. [PostgreSQL monitoring](https://www.postgresql.org/docs/18/monitoring.html), [Psycopg instrumentation](https://opentelemetry-python-contrib.readthedocs.io/en/latest/instrumentation/psycopg/psycopg.html).

The current upstream OTel PostgreSQL receiver also supports optional query samples and top-query events. Metrics are beta, while logs are development status. It can correlate samples through trace context in SQL comments or `application_name`. This produces correlated records, not automatic server-internal spans. Check the deployed Collector distribution and release before relying on these features. [Receiver documentation](https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/main/receiver/postgresqlreceiver/README.md).

`pg_stat_statements` aggregates normalized queries. It does not retain one event for each request or automatically attach trace IDs. Its query IDs are not interchangeable with an application SQL hash. Installing the extension can require preload configuration and a database restart. [PostgreSQL extension documentation](https://www.postgresql.org/docs/18/pgstatstatements.html).

Separate extensions such as `pg_tracing` can expose server-internal OTel spans. Its upstream README warns about early development and lists limited PostgreSQL compatibility. It needs a separate deployment assessment. [pg_tracing](https://github.com/DataDog/pg_tracing).

## Why another tool might earn a place

| Existing system | Documented capability | Implication for OptiSchema |
|---|---|---|
| Grafana OSS with exporters | Database dashboards, metrics, logs, and alerts | A duplicate vitals dashboard adds little value |
| Grafana Cloud Database Observability | Query samples, waits, plans, schema, trace correlation, AI index/rewrite suggestions | It overlaps directly with much of the proposed tuning workflow |
| SigNoz | PostgreSQL metrics/logs plus application database spans and DB-call analysis | A tuning workbench could complement it, but a basic slow-query list is weak differentiation |
| pganalyze | Query history, EXPLAIN analysis, Query Advisor, workload-aware Index Advisor | Hypothetical index analysis and specialist PostgreSQL advice are established features |
| Cloud database services | AWS Database Insights, Cloud SQL Query Insights, Azure autonomous tuning | Teams may already have diagnosis or index advice through their database provider |

Sources: [Grafana integration](https://grafana.com/docs/grafana-cloud/observe-and-act/monitor-infrastructure/integrations/integration-reference/integration-postgres/), [Grafana DB Observability](https://grafana.com/products/cloud/database-observability/), [Grafana Assistant release](https://grafana.com/whats-new/2026-08-26-investigate-database-performance-with-grafana-assistant/), [SigNoz PostgreSQL integration](https://signoz.io/docs/integrations/postgresql/), [SigNoz DB calls](https://signoz.io/docs/apm-and-distributed-tracing/database-calls/), [pganalyze Index Advisor](https://pganalyze.com/docs/index-advisor/getting-started), [pganalyze Query Advisor](https://pganalyze.com/docs/query-advisor/getting-started), [AWS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PerfInsights.html), [Google Cloud](https://docs.cloud.google.com/sql/docs/postgres/using-query-insights), [Azure](https://learn.microsoft.com/en-us/azure/postgresql/flexible-server/concepts-index-tuning).

These products are not equivalent editions of the same feature set. Grafana Cloud features do not establish availability in Grafana OSS. Cloud SQL capabilities vary by edition. AWS execution-plan support has engine/version restrictions. The reviewed SigNoz documentation does not establish a native workload-aware index advisor.

A documented organization example is Notion's use of pganalyze alongside existing application logging and RDS tooling. The customer account describes deeper PostgreSQL diagnosis and staging checks before an index change. This is a vendor-published account, not an independent benchmark or proof of current AWS limitations. [Notion case study](https://pganalyze.com/customers/how-notion-runs-postgres-at-scale-on-amazon-rds).

Our likely initial users are developers with PostgreSQL performance problems who lack a specialist tool or want a small local investigation workflow. This remains a hypothesis. Teams already satisfied with Grafana Cloud DB Observability or pganalyze may have little reason to adopt another tool.

The product must demonstrate a workflow advantage: faster setup, private operation with a local model, useful exported evidence, or repeatable regression experiments. Neither low cost nor privacy is automatic. Both need measurement and explicit operating conditions.

## Proposed fit with an existing stack

```text
Application -- database-client spans --> Collector --> SigNoz / Tempo
PostgreSQL -- statistics and logs -----> Collector --> metrics / logs backend

Existing alert or trace investigation
                  |
                  v
OptiSchema -- direct PostgreSQL connection --> schema, statistics, EXPLAIN, HypoPG
                  |
                  v
Evidence + proposed migration --> staging experiment --> reviewed deployment
                  |
                  v
Compare measured results in the existing monitoring stack
```

This is a proposed workflow, not a claim that these integrations already work.

Example: a checkout trace identifies slow order lookups. OptiSchema gathers the query workload and plan, then compares a candidate index. A staging experiment measures representative reads and writes. The engineer deploys the reviewed migration and checks production results in the existing stack.

Direct database access still matters: a trace alone does not contain schema, index definitions, planner statistics, or a session for HypoPG. A read replica can support some investigations, but its workload and statistics need not represent the writer.

## What OTel support means for this project

| Integration | Recommendation | Reason |
|---|---|---|
| Instrument OptiSchema itself | Add optional OTLP export after baseline corrections | Operators need analysis latency, errors, LLM usage, and service traces |
| Re-export general PostgreSQL metrics | Defer | Existing receivers/exporters already do this |
| Export recommendation/experiment results | Consider structured events through an existing Collector | Existing alert and audit workflows can consume results |
| Link an incident to an analysis | Add after stable identity | Start with instance, database, time window, query context, and an opaque analysis ID |
| Correlate PostgreSQL samples and traces | Add only for a demonstrated use case | Requires propagated context and compatible collection paths |
| Accept arbitrary OTLP traffic | Defer | Adds ingestion, retention, identity, and operational scope without a demonstrated benefit |

Proposed application metrics include analysis duration, failures, LLM tokens, and simulation outcomes. Keep raw SQL, credentials, prompts, and unbounded query IDs out of metric labels. Attach sensitive details only to explicitly controlled analysis records.

Prefer a generic Collector endpoint over a SigNoz-specific exporter. Keep exports optional and document the data they contain. The same analysis workflow must remain usable without an observability backend.

## Next work and evidence gates

1. Correct query/cache identity, measurement labels, credential logging, and index migration handling.
2. Establish one supported demo with known query problems and repeatable expected findings.
3. Compare one workflow against existing tools: problem selection, diagnosis, proposed change, experiment, and exported review.
4. Store time windows and reset-aware query deltas. Preserve database identity and evidence timestamps.
5. Separate planner estimates, observed performance, and advisory statements throughout the UI and exports.
6. Test candidate indexes with representative reads and writes. Record runtime, buffers, storage, and operational constraints.
7. Add optional application OTLP export, then one incident handoff based on actual user needs.

Reconsider the product direction if target users cannot name a workflow their existing tool handles poorly. Reconsider ingestion if users repeatedly need historical evidence unavailable through direct access. Reconsider fleet support only after a single-database workflow proves useful.

## Verification record

- Repository cloned from `https://github.com/arnab2001/Optischema-Slim.git`.
- Frontend `npm ci --no-audit --no-fund` and `npm run build` passed. Build warnings include large chunks and old browser data.
- Backend dependencies installed in an isolated Python 3.12 environment. `import main` passed and registered 58 routes.
- Existing `tests/test_p0_fixes.py`: 64 passed, 26 warnings under Python 3.12. Some tests inspect source strings, so this does not establish runtime database safety.
- No target database connected. No migrations, extension installation, cloud LLM calls, or live tuning experiments ran.
- Docker packaging and runtime behavior remain untested. The Dockerfile uses Python 3.11, while the local import check used 3.12.
