# Showcase demo

One command starts OptiSchema with every page showing data. Use it to demo the product, or to try a feature without your own database.

```bash
make showcase
# or: docker compose -f docker-compose.showcase.yml up -d --build
```

Open <http://127.0.0.1:8090>. The first start builds two images, which takes a few minutes, then seeds about 3.5 million rows, which took 44 seconds on an Apple Silicon laptop. Later starts take seconds.

The stack has five services:

| Service | What it does |
| --- | --- |
| `postgres` | PostgreSQL 18 with `pg_stat_statements` and `hypopg`, seeded with a small shop: customers, products, inventory, orders, order items, payments and events. The schema has known problems for the Health page to find. |
| `workload` | Six services of traffic through `pgbench`, each with its own application name: `checkout-api`, `catalog-api`, `search-api`, `customer-portal`, `reporting` and `events-ingest`. Client counts change every 90 seconds so the load chart has shape. |
| `locks` | Four lock scenarios, held for 10 minutes, released for 45 seconds, then staged again. |
| `app` | OptiSchema, sampling every 2 seconds for activity and every 5 seconds for load. |
| `seed` | Runs once. Tracks a query, adds an index, and leaves a finished Improvement report, then saves a Health scan. |

Give the load chart 5 minutes of history before you present. Leave the stack running and it fills the 1-hour and 6-hour views as well.

## Walkthrough

### Monitor: where database time goes

1. **Database load**, sliced by **Waits**: the bars split into `Lock:relation`, `Lock:transactionid`, `CPU` and `IO:DataFileRead`. Lock waits come and go with the lock scenarios.
2. Change **Sliced by** to **SQL**. Each color is now a statement. The tall red band is the sessions stuck behind the migration.
3. In **Dimensions**, open **Top SQL**. Point at calls/sec, rows/sec and ms/call. Select the `reporting` revenue query to filter the chart to it.
4. Open **Top applications**: every service has its own row because each sets `application_name`.

Talking point: this is the Amazon RDS Performance Insights view, for any PostgreSQL 14+ server, without an agent.

### Locks: which session blocks which

The page shows four chains:

| Root | Waiting on it | Story |
| --- | --- | --- |
| `billing-worker`, idle in transaction | `schema-migration` (`ALTER TABLE subscriptions`), then `storefront`, `fulfilment` and `admin-report` | A worker went idle holding one row. The migration queues for an ACCESS EXCLUSIVE lock, and every later query on the table queues behind the migration. The classic outage from a harmless `ALTER TABLE`. |
| `reconciliation` | `payments-api`, `refunds-api` | A job holds `LOCK TABLE ledger IN SHARE MODE`; inserts wait. |
| `inventory-sync` | `cart-api` | A row lock on one product. |
| `deadlock-a` and `deadlock-b` | each other | A deadlock, kept visible by a long `deadlock_timeout`. PostgreSQL would normally cancel one within a second. |

1. Click `billing-worker`. Show its query, its transaction age, and the copyable cancel and terminate SQL. OptiSchema never runs them.
2. Run the terminate command yourself to show the chain clearing:

   ```bash
   docker compose -f docker-compose.showcase.yml exec postgres \
     psql -U postgres -d optischema_showcase -c "SELECT pg_terminate_backend(<pid>)"
   ```

   The migration runs, the queue drains, and within 5 seconds the remaining scenarios are released. They come back 45 seconds later.

### Health: findings that slow every query

- **Runtime**: the seed saved a first scan; select **Run Diagnostic** for a fresh one. Expect a low score, table bloat on `events` (half its rows updated with autovacuum off), and configuration findings for `work_mem` and `autovacuum_vacuum_scale_factor`.
- **Schema design**: missing foreign keys on `order_items`, `payments` and `events`, the low-selectivity `orders_status_idx`, and `orders_customer_idx` made redundant by `orders_customer_created_idx`.
- **Unused indexes**: `events_session_token_idx` is never scanned. Show the staged path: monitor, disable, drop.

Each schema check runs with a 1-second `lock_timeout`, so the scan never stalls behind the lock scenarios. While the migration waits, `subscriptions` is counted as "1 skipped (locked)" under **Tables**: a talking point for why a monitoring tool must not queue behind application locks.

### Tracked queries: did the change work

Open the tracked query from the seed. The report compares a baseline window with a window after `CREATE INDEX` and calls it an Improvement, with mean time per call down by about 99%. Show **Copy PR summary**.

### AI analysis (optional)

Export a provider key before `up` to enable query analysis and the schema summary:

```bash
export GEMINI_API_KEY=...        # or OPENAI_API_KEY, DEEPSEEK_API_KEY
export LLM_PROVIDER=gemini       # gemini, openai, deepseek or ollama
docker compose -f docker-compose.showcase.yml up -d
```

For Ollama on the host, set `LLM_PROVIDER=ollama`; the app reaches it at `host.docker.internal:11434`.

## Settings

| Variable | Default | Effect |
| --- | --- | --- |
| `SHOWCASE_PORT` | `8090` | Port for the app on 127.0.0.1. |
| `SHOWCASE_DB_PORT` | `5434` | Port for PostgreSQL on 127.0.0.1, for `psql` or another client. The password is `showcase-only`. |
| `LOCK_HOLD_SECONDS` | `600` | How long the lock scenarios stay held. |
| `LOCK_PAUSE_SECONDS` | `45` | How long they stay released before they are staged again. |

Both ports bind to 127.0.0.1 only. The database password is for this demo; do not reuse it.

## Stop and reset

```bash
make showcase-down                                      # or:
docker compose -f docker-compose.showcase.yml down      # stop, keep data and history
docker compose -f docker-compose.showcase.yml down -v   # stop and delete both volumes
```

After `down -v`, the next `up` seeds again from scratch.
