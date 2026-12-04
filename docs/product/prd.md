# OptiSchema Slim product requirements

## 1. Header

**Status:** Draft · December 3, 2026  
**Audience:** Developer and SRE teams operating a few PostgreSQL clusters  
**Maintainer:** One developer, working on the project alongside a day job  
[Roadmap](roadmap.md) · [Scope research](scope-research.md)

## 2. Terminologies

| Term | Meaning |
|---|---|
| Observation epoch | A series of compatible counter samples from one database member |
| Baseline | A selected observation window before a change |
| Deployment marker | The recorded time and migration reference for a deployed change |
| Planner estimate | Estimated cost or plan shape from PostgreSQL |
| Controlled measurement | Runtime evidence from a representative experiment |
| Production observation | An observed difference between windows after an external change |
| CNPG | CloudNativePG, the operator used in the first replicated profile |

## 3. Problem & context

Teams can see slow requests and expensive SQL in existing monitoring tools. They still need a repeatable way to review a change and see its effects after deployment. The current OptiSchema alpha can rank statements and show HypoPG estimates. The [code assessment](scope-research.md) identifies gaps in measurement, target identity, credentials and migration handling.

## 4. Target users / personas

- A developer investigates a slow operation and prepares a migration.
- An SRE owns evidence quality, private deployment and regression checks.
- A database owner grants scoped access and reviews operational tradeoffs.
- A platform operator manages several independent clusters in the fleet phase.

## 5. Architecture & flows

```mermaid
flowchart LR
  Engineer[Developer or SRE] --> App[OptiSchema local app]
  App --> PG[(PostgreSQL)]
  App --> Model[Optional approved model]
  Engineer --> Delivery[Existing migration process]
  Delivery --> PG
```

The first release runs locally with background collection. A later team deployment can use the same workflow. Existing AI assistance runs on demand when configured. The team deploys migrations and records a deployment marker. OptiSchema compares the chosen windows and links to the existing stack.

## 6. Goals & non-goals

- Show a reviewable baseline, change and measured outcome.
- Surface write or replica tradeoffs where evidence exists.
- Keep the team workflow usable without AI.
- Start with one standalone target and grow into private team deployment.
- Keep automated production migration execution and general telemetry storage outside this delivery scope.

## 7. Success metrics

| First release check | Evidence |
|---|---|
| Reproducible demo | A fresh checkout can generate one report from a seeded workload |
| Continuous evidence | Collection continues with the browser closed and retains history across restart |
| Report integrity | Controlled improvement, regression and invalid-window cases report correctly with AI disabled |
| Collection cost | Record poll duration, connections and storage growth on the demo workload |

Feedback from anyone who tries the demo can guide the next milestone. Release does not depend on external participants.

## 8. User stories & scenarios

### Story EPIC-1-S1 — [Track a query from the existing query list](https://github.com/arnab2001/Optischema-Slim/issues/1)

Give an engineer a single action to start tracking a query on the connected database. Surface target identity and collection readiness in that flow.

**Milestone:** M1

- Two databases with the same query ID keep independent tracking and cached results.
- A repeated click tracks the query once. A missing extension or permission shows the reason and next action without changing the database.
- Connection diagnostics omit credentials.

### Story EPIC-1-S2 — [Collect durable query samples in the background](https://github.com/arnab2001/Optischema-Slim/issues/2)

Build the baseline while the app is running, including when the browser is closed.

**Milestone:** M1

- Closing the browser leaves samples accumulating. Restarting the app preserves history and marks the gap.
- Missing entries and resets are distinguishable from zero calls. Duplicate observations do not double-count executions.

### Story EPIC-1-S3 — [Mark a deployment and select comparison windows](https://github.com/arnab2001/Optischema-Slim/issues/3)

Let an engineer record when they shipped a migration through their normal workflow and choose the periods to compare.

**Milestone:** M1

- Reopening the investigation restores the saved marker and windows. Retrying the save creates one change record.
- Invalid or overlapping windows explain the error inline. Warmup time can be excluded.

### Story EPIC-1-S4 — [Calculate observed changes from compatible samples](https://github.com/arnab2001/Optischema-Slim/issues/4)

Calculate the change in mean execution time per call and retain enough evidence for someone to check the calculation.

**Milestone:** M1

- A fixture moving from 120 ms/call to 45 ms/call reports 75 ms/call lower and a 62.5% reduction. Reversing the windows in a separate fixture reports a regression.
- Zero calls, incompatible epochs or missing coverage give a specific inconclusive reason. Zero baseline never produces an infinite percentage.
- Equal observed means show no observed change. Planner estimates cannot produce a runtime result.

### Story EPIC-1-S5 — [Visualize and export the before-and-after result](https://github.com/arnab2001/Optischema-Slim/issues/5)

Help a developer see whether the query improved, how much traffic each window saw and how much evidence supports the result.

**Milestone:** M1

- Improvement, regression, no change and inconclusive states are distinguishable without color. Empty or collecting states explain what the user can do next.
- The chart leaves missing intervals visible. Exported numbers match the screen and work with AI disabled.
- Keyboard users can inspect the result and export it. Production comparisons use observed-change language.

### Story EPIC-1-S6 — [Ship a reproducible local tuning demo](https://github.com/arnab2001/Optischema-Slim/issues/6)

Let a developer try the whole workflow from a fresh checkout without cloud credentials or a model key.

**Milestone:** M1

- Following the quickstart produces a before-and-after report with AI disabled. Document prerequisites, observed setup time and collection overhead on the tested machine.
- A repeat run starts with clean demo evidence. Fixtures also exercise a regression and an inconclusive reset.

## 9. Functional requirements

A report records the target, member, query group, UTC windows, change reference and evidence source. Missing, reset or incomparable samples produce an explicit inconclusive state. The service keeps observation privileges separate from the team's migration process. The model data policy applies before outbound context leaves the deployment.

## 10. Non-functional requirements

Use TLS with hostname verification on supported private connections. Bound collection connections, query duration, retention and export retries. Persist observations across service restart and display gaps. Document the tested local workload and measured overhead.

## 11. RBAC & permissions matrix

| Role | Access |
|---|---|
| Viewer | Read authorized target evidence and reports |
| Investigator | Start a comparison, request AI help and record a change for authorized targets |
| Deployment administrator | Configure targets, secrets and retention |
| Database observation role | Read approved statistics and metadata |
| Migration operator | Uses the existing deployment process with separately managed credentials |

## 12. Dependencies

The local demo needs a reachable standalone PostgreSQL database and a limited role. Query monitoring needs usable `pg_stat_statements`. HypoPG is optional. Keep demo history in a persistent local volume.

## 13. Risks & mitigations

| Risk | Response |
|---|---|
| Traffic shifts are mistaken for gains | Show call volume, context, windows and evidence class |
| Extension is unavailable | Report capabilities and allow supported workflows to continue |
| SQL or secrets leave the deployment | Redact exports, control model context and restrict log fields |
| Monitoring adds database load | Enforce budgets and measure overhead on the demo workload |
| Failover mixes counter histories | Record member identity and split observation epochs |

## 14. Assumptions

The maintainer can run one local PostgreSQL demo. The intended users still operate a few clusters and an existing monitoring stack. A shared deployment depends on a concrete use case and available maintenance time.

## 15. Rollout plan

### Milestones

| ID | Milestone | Outcome | Depends on |
|---|---|---|---|
| M1 | Track the outcome of one PostgreSQL change | Share a measured before-and-after report. | None |

### Rollout mechanics

Ship a documented local demo after M1. Use one standalone PostgreSQL target. The backend collects while it is running. Existing-stack integration and private deployment are options to revisit after the first release.

## 16. Cost & resource impact

Measure poll duration, connection count and storage growth on the demo workload. Use those measurements to set local retention and collection defaults. Use local infrastructure for the demo.

## 17. GTM & customer-comms

Release materials consist of a repository quickstart, a seeded demo and an example report. Capture feedback through normal repository issues when it arrives.

## 18. Support / CX impact

Onboarding diagnostics explain reachability, TLS, access and extension failures. Reports identify missing evidence. Document local setup, disconnect, and data handling for existing model options.

## 19. Open questions

- Which supported PostgreSQL major is simplest to pin for the first demo?
- Which deployment or observability integration, if any, does actual use justify?

## 20. Out of scope / Non-goals

Shared deployment and access control, new AI features, observability exporters, CNPG, private AWS packaging and fleet scheduling are later options. Automatic production tuning remains outside the product direction.

