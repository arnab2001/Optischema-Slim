# OptiSchema: proposed product roadmap

**Date:** December 2, 2026
**Updated:** December 6, 2026
**Status:** Product direction agreed. The first release is scoped to one maintainer working in spare time.
**Baseline:** Local checkout at `a945676`, inspected on December 2, 2026.

## Product promise and first user

Help a developer or SRE choose a PostgreSQL performance change, test it, and track the observed result.

The agreed first audience is a developer/SRE team with a few PostgreSQL clusters and an existing monitoring stack. The user selected this audience on December 2, 2026.

The first complete workflow is:

**Connect → capture a baseline → select a costly query → assess a candidate → export a migration → mark the deployment → track the result.**

Success means a user can explain the change, its evidence, its measured effects, and its remaining uncertainty. An index suggestion alone is insufficient.

Grafana Cloud already advertises plans, waits, trace correlation, and AI tuning suggestions. pganalyze already provides workload-aware index advice. Product viability depends on a better workflow for a specific audience. [Grafana](https://grafana.com/products/cloud/database-observability/), [pganalyze](https://pganalyze.com/docs/index-advisor/getting-started).

## Next milestones

Decided on December 4, 2026, after v0.2.0 closed the first milestone. There are no known users yet, so feedback comes before the next large feature.

| Milestone | Outcome | Status / starts when |
|---|---|---|
| M2: Make v0.2.0 easy to try and ask for feedback | Setup and connection guides, an accurate landing page, a feedback form, small known defects fixed. Tracked in [#19](https://github.com/arnab2001/Optischema-Slim/issues/19). | Shipped with the v0.2.0 docs on 2026-12-04; usability check [#11](https://github.com/arnab2001/Optischema-Slim/issues/11) is still open. |
| M3: Keep collecting without a laptop | A published image and Kubernetes manifests for one always-on instance next to any reachable PostgreSQL (in-cluster, CloudNativePG or RDS), a monitoring-role script and certificate verification. Tracked in [#29](https://github.com/arnab2001/Optischema-Slim/issues/29). | Shipped in v0.3.0 on 2026-12-05. |
| v0.4.0-rc1: Safer to leave running | Database load at a glance (the M5 sampler and chart), a 1–4 connection pool that works through PgBouncer and RDS Proxy, and builds from locked, hash-verified dependencies. Tracked in [#39](https://github.com/arnab2001/Optischema-Slim/issues/39). | Release candidate on 2026-12-05. |
| v0.4.0-rc2: See load and locks | Database load sliced by SQL, wait event, user, host, application or database, with Top SQL (the rest of M5's top statements); a lock tree and blocking graph (M6's live view); a HypoPG setup hint; a showcase demo with live data. | Release candidate on 2026-12-06. Backends and connection usage ([#67](https://github.com/arnab2001/Optischema-Slim/issues/67)) and health checks ([#68](https://github.com/arnab2001/Optischema-Slim/issues/68)) come before v0.4.0. |
| v0.4.0: See load and locks | Everything in v0.4.0-rc1 and rc2, as a stable release. | Shipped on 2026-12-06. |
| M4: Post the measured verdict to the pull request | CI marks the deployment and comments the before/after verdict on the PR. | Only if at least three people outside the project ask for it in M2 feedback |

Candidate next milestones are in [future directions](future-directions.md): the rest of M5 load at a glance (per-query wait profile, connection saturation) and the rest of M6 locks and blocking (blocking history, migration lock warnings).

Options kept for later, each started only on a concrete request: CloudNativePG writer/reader member separation, OTLP export of OptiSchema's own events, RDS IAM authentication and an ECS example. Accepting OTLP data is not planned, because existing collectors already send PostgreSQL query statistics to existing backends.

## How the product runs

**Team mode** runs one OptiSchema service inside the customer's network. It collects bounded PostgreSQL statistics on a schedule and stores the history needed to compare changes. An engineer opens an investigation and requests AI help with the evidence, candidate changes, or experiments. The engineer reviews the proposed migration and deploys it through the team's existing process. OptiSchema uses the deployment marker to follow the outcome.

**Laptop mode** uses the same investigation and reporting workflow for a demo or a temporary connection through approved access. Local collection covers the time OptiSchema is running. Gaps remain visible in the result.

Start with the existing Python backend and React UI in one deployment. The backend runs collection with a limited database role and explicit per-target time and connection budgets. The first result report works with AI disabled. When an engineer requests AI analysis, the configured data policy controls what context the model receives.

Separate the collector from the service if pilots identify database networks that one deployment cannot reach. Consider automatic regression detection after teams regularly return to review results. Engineers retain control of production changes.

## Roadmap and release gates

Stages 0 and 1 form one release milestone, [Track the outcome of one PostgreSQL change](https://github.com/arnab2001/Optischema-Slim/issues/7). Follow the six linked stories in dependency order as spare time allows. Stages 2–5 are options to revisit one at a time after the demo proves useful.

| Stage | User outcome | Required work | Exit evidence |
|---|---|---|---|
| 0. Establish trust | Understand exactly what the tool can observe and do | Fix query/cache identity, credential exposure, planner-estimate labels, and migration handling; add capability checks | Unsupported capabilities produce explanations; no cross-target results; no automatic extension installation or DDL in observation mode |
| 1. Prove one improvement | Compare one change against a defensible baseline | Scheduled collection for one target, durable query snapshots, reset-aware deltas, experiment records, change markers, comparison UI, report export | Collection continues with the UI closed. Controlled cases report improvement, regression, and inconclusive results correctly. The report works with AI disabled. |
| 2. Fit the existing stack | Follow an incident into an experiment and return to existing monitoring | OTLP export, Prometheus-compatible service metrics where useful, bounded labels, dashboard links, deployment/change events | End-to-end example works with a pinned Collector and one documented SigNoz or Grafana configuration |
| 3. Support team deployment and one replicated cluster | Keep evidence online and survive a primary change | Helm package, persistent state, team access, topology/instance identity, CNPG discovery adapter | Collection survives restart and switchover; charts preserve identity and show evidence gaps |
| 4. Support private cloud operation | Use a private managed database from a laptop or internal service | Tested AWS connectivity guide, TLS/CA handling, workload credentials, credential renewal, ECS/Fargate deployment example | Private RDS pilot works without public database exposure; credentials renew on new connections |
| 5. Expand to a fleet | Prioritize work across independent clusters | Bounded scheduling, target budgets, ownership, retention, fleet reports, collector deduplication | A documented load test and real pilot establish supported scale and collection overhead |

Ship the local demo after Stage 1. Consider private deployment only if a specific use case warrants the support work.

For the first demo, use one standalone PostgreSQL database and a seeded read/write workload. Show a candidate index, record its deployment, and compare before and after windows. Include a known regression and a counter reset that produces an inconclusive result. Restart OptiSchema and check that it preserves the baseline and shows the collection gap.

## Measurement is the central feature

Each experiment records target identity, affected query groups, baseline window, change time, migration digest, comparison window, and evidence quality.

Maintain separate result classes:

- **Planner estimate:** Estimated cost or plan changes with HypoPG or EXPLAIN.
- **Controlled measurement:** Repeated execution on representative staging data and parameters.
- **Production observation:** Comparable before/after windows after a change.
- **Inconclusive:** Insufficient calls, missing data, changed workload, reset, or topology disruption.

Production before/after observations do not prove causality. Record confounders such as traffic mix, data growth, deployments, cache state, and infrastructure changes. An automated confidence percentage needs a defined statistical method and calibration.

For valid cumulative-counter samples:

```text
window_calls = calls_after - calls_before
window_execution_ms = total_exec_time_after - total_exec_time_before
mean_execution_ms = window_execution_ms / window_calls
calls_per_second = window_calls / elapsed_seconds
observed_reduction_pct = 100 * (baseline_mean - comparison_mean) / baseline_mean
```

Require positive calls and baseline mean. Reject reset, replacement, missing-entry, and invalid-epoch comparisons. Detect counter decreases and use version-supported reset/deallocation metadata. Evicted and reintroduced statements need explicit treatment.

Never average per-node means directly. Aggregate compatible execution-time and call deltas, then divide. Preserve role and workload context. `pg_stat_statements` supplies aggregates, not an execution latency distribution. [PostgreSQL statistics](https://www.postgresql.org/docs/18/pgstatstatements.html).

Use application histograms or suitable execution events for p95/p99. Distinguish sampled trace percentiles from full-traffic histograms. Record the telemetry source and sampling limits.

Track both benefit and tradeoffs: execution time per call, blocks per call, throughput, errors, write latency, storage, and replica lag. Resource and application metrics can stay in the existing stack.

Do not equate lower query execution time with CPU time saved or a lower cloud bill. Savings require resource and billing evidence.

### Proposed result view

This is an illustrative screen, not measured project performance:

```text
Order lookup · production · writer
Change: add orders_customer_created_idx · migration 4b7…
Evidence: production observation · workload differs by 6%

                            Baseline          After
DB execution mean           120 ms            45 ms
Calls/min                   1,000             1,030
Application p95             310 ms            190 ms  [external source]
Write latency               12 ms             13 ms
Index size                  —                 420 MB

Observed mean reduction: 62.5%
Timeline: baseline | migration | warmup | comparison
Context: traffic, deployments, instance changes, replica lag
Actions: inspect evidence · open existing dashboard · export report
```

The view needs time-series charts, query-level comparisons, a change timeline, and a clear evidence-quality explanation. Warmup exclusion and window selection remain visible and editable.

## Replicas, CNPG, and multiple writers

CNPG uses one primary and optional read-only standbys. Its `-rw` endpoint follows the primary; `-ro` routes to standbys. That is different from a multi-writer database. [CNPG architecture](https://cloudnative-pg.io/docs/current/architecture/).

Represent these separately:

```text
Organization / environment
  Logical PostgreSQL cluster
    Database
    Member instances and observed roles
    Writer, reader, and pooler endpoints
    Observation epochs, queries, experiments, and changes
```

A service endpoint is a route, not an instance identity. Record logical cluster ID, provider/Kubernetes identity, member identity, database, observed role, and collection epoch. Physical replicas can share PostgreSQL system identity, so it cannot uniquely identify members.

Collect query statistics per member where supported. Physical replication does not provide a merged record of all SQL executed against every member. A connection to a load-balanced reader service alone cannot supply reliable per-replica accounting.

For CNPG, use the operator API and existing per-instance exporter for topology and health. Define an explicit member-targeting strategy. Prefer supported operator networking mechanisms and test that SQL samples reach the intended member. Do not assume pod IPs are stable. [CNPG monitoring](https://cloudnative-pg.io/documentation/current/monitoring/), [service management](https://cloudnative-pg.io/docs/current/service_management/).

Collect writer and reader workloads separately. Mark role transitions and new observation epochs. Retry observation after reconnect, but do not blindly retry a migration whose outcome is unknown.

For physical replicas, create ordinary persistent indexes through the writer and measure reader effects separately. Hot standbys reject DDL. Logical subscribers can have separate schema/index management and need another support profile. HypoPG support on a standby needs explicit testing and an installed extension. [PostgreSQL hot standby](https://www.postgresql.org/docs/18/hot-standby.html).

Scope true multi-writer engines, sharded systems, and conflict resolution as separate future work. Multiple independent writable PostgreSQL clusters can enter the fleet inventory without claiming multi-writer topology support.

## Deployment and connectivity

Application location and database location are independent. An application on ECS can use RDS, a VM database, or another reachable PostgreSQL service.

| Mode | Connection path | Initial product support |
|---|---|---|
| Laptop | Existing VPN, approved tunnel, or private route → PostgreSQL | Local container, TLS configuration, reachability diagnostics, local sessions with visible collection gaps |
| Laptop browser with internal service | Browser → forwarded/private UI; OptiSchema inside network → database | Recommended evaluation when direct database access is restricted |
| Kubernetes/EKS | Internal Deployment → service or private DB endpoint | Helm values, Secret references, CA mount, PVC, resource limits, probes, NetworkPolicy examples |
| ECS/Fargate | Task ENI → private database endpoint | Task definition, subnets/security groups, workload role, secrets, external persistent state |
| Separate networks | Collector in each approved network → authenticated central service | Later, only after pilots justify a remote collection protocol |

`kubectl port-forward` supports authorized temporary access. It is not a durable collection tunnel. A pod replacement can interrupt the session. Prefer forwarding the OptiSchema UI when collection runs inside the cluster. [Kubernetes access](https://kubernetes.io/docs/tasks/access-application-cluster/port-forward-access-application-cluster/).

AWS Session Manager supports forwarding to a remote host through a managed node. The node still needs database connectivity. Fargate tasks use VPC networking and security groups. IAM permission alone does not establish a network route. [Session Manager](https://docs.aws.amazon.com/en_en/systems-manager/latest/userguide/session-manager-working-with-sessions-start.html), [Fargate networking](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html).

Tunnel support must preserve certificate hostname checks against the database identity. Local-container access to host tunnels also needs a documented, tested address/bind configuration.

For RDS IAM authentication, generate credentials for new connections and test pool renewal. Tokens are valid for 15 minutes at authentication. Do not treat a pasted token as a durable saved password. [RDS IAM authentication](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.IAMDBAuth.Connecting.html).

Start team deployment with one service instance and a persistent volume where appropriate. Do not scale replicas over process-local state or copy SQLite files between tasks. ECS and future multi-worker deployments need an explicit durable-state design. A PostgreSQL metadata store is a proposal to assess then.

Shared deployment requires authenticated access, target authorization, audit records, credential references, and explicit data retention. Observation and change execution need separate privileges. Initial production workflow exports migrations into the team's existing deployment process.

## Integration contract with an existing stack

Keep general metrics, logs, traces, alerting, and SLOs in the existing stack. OptiSchema stores the bounded history needed for experiments and records its evidence provenance.

Proposed integration layers:

1. **Links:** Preserve cluster/database identity and time range between a dashboard and an experiment.
2. **Export:** Send analysis/change/result events through OTLP and publish service-health metrics with bounded labels.
3. **Context:** Add adapters for selected existing metrics/histograms when users need in-product comparisons.
4. **Correlation:** Support trace/sample links only with a tested context propagation and query-identity mapping.

OTLP export does not provide historical reads from SigNoz or Grafana. History needs backend query APIs and authentication. Start with links, then implement one read adapter demonstrated by a pilot.

Keep raw SQL and unbounded query/experiment IDs out of ordinary metric labels. Use controlled events or analysis records for those details. Avoid duplicate server-health collection where CNPG or existing collectors already supply it. SigNoz documents a PostgreSQL Collector integration. [SigNoz integration](https://signoz.io/docs/integrations/postgresql/).

## Capability and compatibility contract

Onboarding checks PostgreSQL version, role, access, extensions, query statistics, topology visibility, LLM data policy, and telemetry availability.

The result lists available features and missing requirements. Missing HypoPG disables hypothetical-index simulation without disabling observation. Missing query history produces an explicit collection period. Read-only access does not imply that every installed function or extension is safe to call.

Begin with documented PostgreSQL versions and two tested environments: one standalone server and one CNPG topology. Add private RDS as the first managed-cloud profile. Document ECS deployment separately from engine compatibility. Expand cloud profiles after testing permissions, authentication, and extension availability.

## First release evidence

Use a seeded local workload to reproduce a gain, a regression, and an inconclusive comparison. Check that the result works with AI disabled and persists across an app restart. Document the tested PostgreSQL version, setup steps, example report, and measured collection overhead.

Use optional repository feedback to decide what to build next. A specific request and available maintenance time can justify one integration or deployment profile.

## First delivery slice

The first slice covers one standalone PostgreSQL target and one change tracked from baseline to result. The engineer supplies the migration and marks its deployment. The UI shows the before and after windows, observed change, and reason for any inconclusive result.

Use the reproducible Stage 1 workload to test collection and reporting before adding dashboard integration, replica discovery, or fleet scheduling.
