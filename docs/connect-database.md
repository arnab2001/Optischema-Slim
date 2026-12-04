# Connect a database

OptiSchema reads statistics from one PostgreSQL database at a time. This guide covers where to point it, what the database needs, which role to use, and what each connection error means. To install OptiSchema first, see [Set up OptiSchema Slim](setup.md).

## Requirements

| What | Needed for | Notes |
|---|---|---|
| `pg_stat_statements` loaded and created | Monitor and tracking | Loaded through `shared_preload_libraries`, which needs a restart. |
| PostgreSQL 14 or later | Tracking a query's outcome | Tracking needs `pg_stat_statements` 1.9. The Monitor works on PostgreSQL 12 and later. |
| `pg_read_all_stats` (or `pg_monitor`) | Seeing every role's queries | Without it, other roles' statements are counted but their SQL is hidden. |
| `EXECUTE` on `pg_control_system()` | Tracking | Lets OptiSchema confirm it is still talking to the same database. |
| `hypopg` extension | Optional index simulation | Without it, suggested indexes are shown as not tested. |

## Choose the address

Where OptiSchema runs decides which host name reaches your database.

| OptiSchema runs | Database runs | Host to enter |
|---|---|---|
| Docker container (macOS or Windows) | On your machine | `host.docker.internal` |
| Docker container (Linux) | On your machine | Start the container with `--network host` and use `localhost` |
| Docker container | Another server | That server's host name or IP |
| `make dev-backend` on your machine | On your machine | `localhost` |
| Any | In Kubernetes | A port-forward, see [Kubernetes](#kubernetes) |

Inside a container, `localhost` is the container itself. If you enter `localhost` there, OptiSchema says so and suggests `host.docker.internal`.

You can paste a connection URL or fill in the fields:

```text
postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require
```

URL-encode special characters in the password, for example `@` as `%40`.

### Connecting to the `postgres` database

Many people connect to the default `postgres` database, while the application's queries run in another database. When most of the server's statement time runs elsewhere, OptiSchema connects to that database instead and tells you. Choose **Use postgres** to go back. If you connect to a database that is not the busiest, a **Wrong database** note offers **Switch to** the busy one.

## Kubernetes

For a database in a cluster, forward a local port to its service. With [CloudNativePG](https://cloudnative-pg.io/), use the `-rw` service, which always points at the primary:

```sh
kubectl port-forward -n NAMESPACE svc/CLUSTER-rw 15432:5432
```

Then connect to port `15432`. Use `host.docker.internal` if OptiSchema runs in Docker on macOS or Windows, or `localhost` if it runs on your machine directly.

CloudNativePG stores the application user's credentials in the `CLUSTER-app` secret:

```sh
kubectl get secret -n NAMESPACE CLUSTER-app -o jsonpath='{.data.username}' | base64 -d; echo
kubectl get secret -n NAMESPACE CLUSTER-app -o jsonpath='{.data.password}' | base64 -d; echo
```

The application user usually sees only its own statements. Ask a cluster administrator to grant it `pg_read_all_stats`, or create a [monitoring role](#permissions).

A port-forward stops when your laptop sleeps or the pod restarts, and OptiSchema collects samples only while it can reach the database. For a multi-day comparison, keep both running, or run OptiSchema inside the cluster, which is the next planned milestone (see the [roadmap](product/roadmap.md#next-milestones)).

## Managed services

Use TLS for any database you reach over a network. Add `sslmode=require` to the connection URL. Amazon RDS host names turn TLS on automatically.

| Service | Enable `pg_stat_statements` | Notes |
|---|---|---|
| Amazon RDS and Aurora | Usually preloaded. Run `CREATE EXTENSION pg_stat_statements;` as the master user. | If it is not preloaded, add it to `shared_preload_libraries` in the parameter group and reboot. |
| Google Cloud SQL | Run `CREATE EXTENSION pg_stat_statements;` | |
| Azure Database for PostgreSQL | Allow it in the `azure.extensions` server parameter, add it to `shared_preload_libraries`, restart, then `CREATE EXTENSION`. | |
| Supabase | Enabled by default. | Connect directly to the database, not through the transaction pooler. |
| Neon | Run `CREATE EXTENSION pg_stat_statements;` | Statistics restart when a compute scales to zero, so a comparison across a suspend is inconclusive. |
| CloudNativePG | Set any `pg_stat_statements.*` parameter under `spec.postgresql.parameters`, and the operator loads the library. Then `CREATE EXTENSION`. | |

Some managed services do not let customers grant `EXECUTE` on `pg_control_system()`, because a provider account owns the function. If yours refuses, the Monitor and analysis still work, but tracking is unavailable. Please [tell us which service](https://github.com/arnab2001/Optischema-Slim/issues/new/choose) so we can prioritize a fallback.

## Enable pg_stat_statements

On a server you manage, add the library and restart:

```sql
ALTER SYSTEM SET shared_preload_libraries = 'pg_stat_statements';
```

If `shared_preload_libraries` already lists other libraries, keep them in the list. After the restart, in the database you want to monitor:

```sql
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
```

The readiness checklist shows the exact command for your server and an **Enable** button when your role is allowed to run it.

## Permissions

Use a dedicated role instead of an application or superuser login. Run this as an administrator, replacing the name, password and database:

```sql
CREATE ROLE optischema_monitor LOGIN PASSWORD 'change-me';
GRANT pg_monitor TO optischema_monitor;
GRANT CONNECT ON DATABASE app_db TO optischema_monitor;
GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO optischema_monitor;
```

`pg_monitor` includes `pg_read_all_stats`, so OptiSchema sees every role's statements. The role cannot change data or schema. On PostgreSQL 14 and earlier, also revoke the default right to create objects in `public`:

```sql
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
```

Check this first: applications that create tables in `public` with their own roles rely on that default.

### What each permission unlocks

| Without | What you see |
|---|---|
| `pg_read_all_stats` | **Hidden by permissions.** The share of statement time from other roles, which roles they are, and a copyable `GRANT`. Those statements are left out of the list and the health score. |
| `pg_control_system()` | **Database identity.** Tracking is unavailable; the Monitor still works. |
| `SELECT` on a table | `EXPLAIN` and index suggestions fail for queries on that table. Grant `SELECT` on the tables you want analysed. |
| `hypopg` | Suggested indexes are labelled not tested. |

## Troubleshooting

These are the messages OptiSchema shows when a connection fails.

| Message | What to check |
|---|---|
| PostgreSQL rejected the credentials. Check the user and password. | The user name and password, and that the password is URL-encoded in a connection URL. |
| The database does not exist on that server. Check its name. | The database name. List databases with `\l` in `psql`. |
| TLS negotiation failed. Check the server certificate and connection TLS settings. | Whether the server requires TLS (`sslmode=require`) or does not support it (`sslmode=disable` for a local test server only). |
| The OptiSchema server could not resolve that hostname. Check the host and DNS. | The host name, as seen from where OptiSchema runs. A container cannot resolve names that only your machine's VPN resolves. |
| The connection timed out. Check the port, firewall and network route from OptiSchema. | Security groups, firewall rules, and that the port-forward is still running. |
| OptiSchema runs in a container, so localhost is the container itself. Use host.docker.internal to reach a database on your machine. | Use `host.docker.internal`, or `--network host` on Linux. |
| The OptiSchema server could not reach PostgreSQL. Check the host, port and network route. | That PostgreSQL is running and listening on that address and port. |

If the checklist says **Statement statistics** is missing after you created the extension, confirm the library is loaded with `SHOW shared_preload_libraries;` and that you created the extension in the database you connected to.

Still stuck? [Open an issue](https://github.com/arnab2001/Optischema-Slim/issues/new/choose) with the message, where OptiSchema runs and where the database runs. Leave out passwords and host names you cannot share.
