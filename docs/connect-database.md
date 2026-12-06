# Connect a database

OptiSchema reads statistics from one PostgreSQL database at a time. This guide covers where to point it, what the database needs, which role to use, and what each connection error means. To install OptiSchema first, see [Set up OptiSchema Slim](setup.md).

## Requirements

| What | Needed for | Notes |
|---|---|---|
| `pg_stat_statements` loaded and created | Monitor and tracking | Loaded through `shared_preload_libraries`, which needs a restart. |
| PostgreSQL 14 or later | Tracking a query's outcome | Tracking needs `pg_stat_statements` 1.9. The Monitor works on PostgreSQL 12 and later. |
| `pg_read_all_stats` (or `pg_monitor`) | Seeing every role's queries | Without it, other roles' statements are counted but their SQL is hidden. |
| `EXECUTE` on `pg_control_system()` | Tracking | Lets OptiSchema confirm it is still talking to the same database. |
| `hypopg` extension | Optional index simulation | Without it, suggested indexes are shown as not tested. See [Enable HypoPG](#enable-hypopg). |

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

The application user usually sees only its own statements. Ask a cluster administrator to run the [monitoring role script](#permissions), or to grant the application user `pg_read_all_stats`.

A port-forward stops when your laptop sleeps or the pod restarts, and OptiSchema collects samples only while it can reach the database. For a multi-day comparison, [run OptiSchema inside the cluster](../deploy/kubernetes/README.md) and connect it to `CLUSTER-rw.NAMESPACE.svc` directly.

## Managed services

Use TLS for any database you reach over a network. Add `sslmode=require` to the connection URL to encrypt the connection, or [verify the server certificate](#verify-the-server-certificate) so OptiSchema also checks it is talking to the right server. Amazon RDS host names turn TLS on automatically.

| Service | Enable `pg_stat_statements` | Notes |
|---|---|---|
| Amazon RDS and Aurora | Usually preloaded. Run `CREATE EXTENSION pg_stat_statements;` as the master user. | If it is not preloaded, add it to `shared_preload_libraries` in the parameter group and reboot. |
| Google Cloud SQL | Run `CREATE EXTENSION pg_stat_statements;` | |
| Azure Database for PostgreSQL | Allow it in the `azure.extensions` server parameter, add it to `shared_preload_libraries`, restart, then `CREATE EXTENSION`. | |
| Supabase | Enabled by default. | Connect directly to the database, not through the transaction pooler. |
| Neon | Run `CREATE EXTENSION pg_stat_statements;` | Statistics restart when a compute scales to zero, so a comparison across a suspend is inconclusive. |
| CloudNativePG | Set any `pg_stat_statements.*` parameter under `spec.postgresql.parameters`, and the operator loads the library. Then `CREATE EXTENSION`. | |

Some managed services do not let customers grant `EXECUTE` on `pg_control_system()`, because a provider account owns the function. If yours refuses, the Monitor and analysis still work, but tracking is unavailable. Please [tell us which service](https://github.com/arnab2001/Optischema-Slim/issues/new/choose) so we can prioritize a fallback.

## Verify the server certificate

`sslmode=require` encrypts the connection but accepts any certificate. To check that the server is the one you meant, use `sslmode=verify-full` and point `sslrootcert` at the certificate authority (CA) that signed the server's certificate:

```text
postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=verify-full&sslrootcert=/certs/ca.pem
```

| `sslmode` | Encrypted | Checks who signed the certificate | Checks the host name |
|---|---|---|---|
| `require` | Yes | No | No |
| `verify-ca` | Yes | Yes | No |
| `verify-full` | Yes | Yes | Yes |

`sslrootcert` is a path on the machine or container where OptiSchema runs. Paste the URL into the connection screen; a saved connection keeps its `sslmode` and `sslrootcert`.

For Amazon RDS and Aurora, download the CA bundle, either the one for your region or the global one:

```sh
curl -fsSO https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
```

### Give the container the CA file

With Docker, mount the directory that holds the file:

```sh
docker run --rm -p 127.0.0.1:8080:8080 -v optischema-history:/app/data \
  -v "$PWD/certs:/certs:ro" ghcr.io/arnab2001/optischema-slim:latest
```

In Kubernetes, store the CA in a Secret and mount it into the OptiSchema pod:

```sh
kubectl create secret generic optischema-ca -n optischema --from-file=ca.pem=global-bundle.pem
```

```yaml
# In the Deployment's pod spec
volumes:
  - name: ca
    secret:
      secretName: optischema-ca
containers:
  - name: optischema
    volumeMounts:
      - name: ca
        mountPath: /certs
        readOnly: true
```

Then use `sslrootcert=/certs/ca.pem` in the connection string. For a CloudNativePG cluster, the operator stores its CA in the `CLUSTER-ca` secret under `ca.crt`. Mount that secret and connect to `CLUSTER-rw.NAMESPACE.svc`, a name the server certificate lists.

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

## Enable HypoPG

Optional, recommended. [HypoPG](https://github.com/HypoPG/hypopg) creates hypothetical indexes: the planner sees them, but nothing is built. OptiSchema uses it to test a suggested index with `EXPLAIN` before you create it, and labels the suggestion **Planner uses it** or **Planner ignores it**. Without HypoPG, suggestions are labelled **Not tested**. Hypothetical indexes exist only in OptiSchema's session: they take no locks, write nothing to disk, and need no restart.

1. Install the package on the server:

   | Where PostgreSQL runs | Install |
   |---|---|
   | Debian or Ubuntu (PGDG packages) | `sudo apt install postgresql-18-hypopg`, with your major version |
   | RHEL or Fedora (PGDG packages) | `sudo dnf install hypopg_18`, with your major version |
   | Docker, from the `postgres` image | Add `RUN apt-get update && apt-get install -y postgresql-$PG_MAJOR-hypopg` to your Dockerfile, as [demo/showcase/Dockerfile](../demo/showcase/Dockerfile) does |
   | Amazon RDS for PostgreSQL | Included in 13.11, 14.8, 15.3 and later ([announcement](https://aws.amazon.com/about-aws/whats-new/2023/06/amazon-rds-postgresql-hypopg-hypothetical-indexes)) |
   | Azure Database for PostgreSQL | Allow `hypopg` in the `azure.extensions` server parameter |
   | Another managed service | Check the provider's list of supported extensions |

2. Create the extension in the database you monitor. HypoPG is not a trusted extension, so this needs a superuser, or on a managed service its administrative role (for example `rds_superuser` on Amazon RDS):

   ```sql
   CREATE EXTENSION hypopg;
   ```

   Or run the [monitoring role script](#permissions) with `-v hypopg=on`.

3. In OptiSchema, choose **Re-check** on the connection page. The **Index simulation** row turns green, and new analyses are tested against the planner. A suggestion already shown as **Not tested** is cached for up to 15 minutes; choose **Re-analyze** on it to test it now.

## Permissions

Use a dedicated role instead of an application or superuser login. [scripts/monitoring-role.sql](../scripts/monitoring-role.sql) creates one. Run it as an administrator, connected to the database you want to watch:

```sh
psql "postgresql://ADMIN@HOST:5432/app_db" -v password='a-strong-password' -f scripts/monitoring-role.sql
```

It creates `optischema_monitor` (change it with `-v role=NAME`), grants `pg_monitor`, `CONNECT` on the database and `EXECUTE` on `pg_control_system()`, and creates `pg_stat_statements` in the database. Running it again updates the password and keeps the grants. If your managed service refuses the `pg_control_system()` grant, the script stops there; see [Managed services](#managed-services). Two options are off by default:

| Option | Effect |
|---|---|
| `-v hypopg=on` | Creates the `hypopg` extension so suggested indexes can be tested. HypoPG must be installed on the server. |
| `-v explain_schema=public` | Grants `SELECT` on every table in that schema, so `EXPLAIN` and index suggestions work. The role can then read that schema's data. |

The lock tree needs `pg_read_all_stats` (included in `pg_monitor`) to see other roles' sessions. Without it, the tree warns that those sessions are hidden.

`pg_monitor` includes `pg_read_all_stats`, so OptiSchema sees every role's statements. The role cannot change data or schema, and cannot reset statistics. CI checks this on PostgreSQL 14 and 18: as the role, `CREATE TABLE`, `CREATE INDEX`, `INSERT` and `pg_stat_statements_reset()` all fail with a permission error.

To run the same grants by hand:

```sql
CREATE ROLE optischema_monitor LOGIN PASSWORD 'change-me';
GRANT pg_monitor TO optischema_monitor;
GRANT CONNECT ON DATABASE app_db TO optischema_monitor;
GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO optischema_monitor;
```

On PostgreSQL 14 and earlier, every role can create objects in the `public` schema. The script prints a warning in that case. To remove the right:

```sql
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
```

Check this first: applications that create tables in `public` with their own roles rely on that default.

### What you should see

Connected as this role, **Check what this database exposes** shows:

| Row | State |
|---|---|
| Statement statistics (required) | Reading `pg_stat_statements` |
| Hidden by permissions | Not shown, because the role reads every role's statements |
| Database identity (for tracking) | Not shown, because identity is verified |
| Index simulation (optional) | Can test an index with `hypopg` if you used `-v hypopg=on`. Otherwise suggested indexes are shown as not tested. |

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
| The server certificate is not valid for HOST. … | The host in the URL is not a name the certificate lists. Connect with the name the certificate was issued for, for example the RDS endpoint instead of an IP address. Or use `sslmode=verify-ca`, which checks only who signed it. |
| The server certificate is not signed by a certificate authority in sslrootcert. … | `sslrootcert` points at the wrong CA. For RDS, use the bundle for the instance's region or the global bundle. |
| The certificate authority file in sslrootcert cannot be read: PATH | The file is not at that path where OptiSchema runs. In a container, check the volume mount. |
| sslmode=verify-full and verify-ca need sslrootcert set to … | Add `sslrootcert=/path/to/ca.pem` to the URL. |
| TLS negotiation failed. Check the server certificate and connection TLS settings. | Whether the server requires TLS (`sslmode=require`) or does not support it (`sslmode=disable` for a local test server only). |
| The OptiSchema server could not resolve that hostname. Check the host and DNS. | The host name, as seen from where OptiSchema runs. A container cannot resolve names that only your machine's VPN resolves. |
| The connection timed out. Check the port, firewall and network route from OptiSchema. | Security groups, firewall rules, and that the port-forward is still running. |
| OptiSchema runs in a container, so localhost is the container itself. Use host.docker.internal to reach a database on your machine. | Use `host.docker.internal`, or `--network host` on Linux. |
| The OptiSchema server could not reach PostgreSQL. Check the host, port and network route. | That PostgreSQL is running and listening on that address and port. |

If the checklist says **Statement statistics** is missing after you created the extension, confirm the library is loaded with `SHOW shared_preload_libraries;` and that you created the extension in the database you connected to.

Still stuck? [Open an issue](https://github.com/arnab2001/Optischema-Slim/issues/new/choose) with the message, where OptiSchema runs and where the database runs. Leave out passwords and host names you cannot share.

## Through PgBouncer or RDS Proxy

Set `DB_POOLER=transaction` in the backend environment and restart OptiSchema. Point the connection URL at the pooler endpoint and port. This disables asyncpg's prepared statement cache and sends only `application_name` as a server startup setting, avoiding PgBouncer's rejection of `search_path`.

OptiSchema defaults to a pool of 1–4 connections per backend process. Set `DB_POOL_MIN_SIZE`, `DB_POOL_MAX_SIZE` (at most 20), and `DB_POOL_MAX_IDLE_SECONDS` to adjust it. The sidebar shows the current client connection count, maximum and pooler mode; these are connections to the proxy, not its server-side pool size.

Transaction mode uses the server's search path. The PostgreSQL default, `"$user", public`, resolves the backend's unqualified `pg_stat_statements`, `pg_stat_statements_info` and HypoPG functions when those extensions are installed in `public`; PostgreSQL catalogs remain available through the implicit `pg_catalog` path. If the monitoring role has a custom search path, ensure it includes `public`. A same-named object in the role's own schema takes precedence over `public`.

If a connection reports a missing or duplicate prepared statement, or an unsupported startup parameter, check that `DB_POOLER=transaction` is set on the backend process.
