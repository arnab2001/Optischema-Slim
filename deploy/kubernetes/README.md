# Run OptiSchema in Kubernetes

These manifests run one always-on OptiSchema instance next to your database, so collection keeps going when your laptop sleeps or a port-forward drops. Engineers open the UI when they need it.

| File | What it creates |
|---|---|
| `namespace.yaml` | The `optischema` namespace |
| `pvc.yaml` | A 1 GiB volume for the SQLite history: tracked queries, samples and reports |
| `deployment.yaml` | One replica, replaced (not rolled) on update, running as a non-root user |
| `service.yaml` | A `ClusterIP` service on port 8080. Nothing is exposed outside the cluster. |
| `secret.example.yaml` | Example only. The connection string Secret. |
| `networkpolicy.example.yaml` | Example only. Allows egress to PostgreSQL and DNS. |

## Install

1. Create a monitoring role in the database you want to watch. See [Permissions](../../docs/connect-database.md#permissions).

2. Create the namespace and the Secret with the connection string:

   ```sh
   kubectl create namespace optischema
   kubectl create secret generic optischema-database -n optischema \
     --from-literal=url='postgresql://optischema_monitor:PASSWORD@HOST:5432/app_db?sslmode=require'
   ```

   For a CloudNativePG cluster in the same Kubernetes cluster, the host is `CLUSTER-rw.NAMESPACE.svc`.

3. Apply the manifests:

   ```sh
   kubectl apply -k deploy/kubernetes
   kubectl -n optischema rollout status deploy/optischema
   ```

4. Open the UI:

   ```sh
   kubectl port-forward -n optischema svc/optischema 8080
   ```

   Then open `http://127.0.0.1:8080`. The port-forward is only for viewing. Collection runs in the pod whether or not it is open.

## How it behaves

- **The connection is fixed.** `OBSERVATION_ONLY=true` means the UI cannot change, disconnect or save the connection. To point at another database, update the Secret and restart the pod with `kubectl -n optischema rollout restart deploy/optischema`.
- **It waits for the database.** If PostgreSQL is not reachable at start, OptiSchema retries with backoff, up to 30 seconds apart. The pod is Ready as soon as the UI answers; until the database accepts, the connection status reports not connected and no samples are collected.
- **History survives restarts.** Tracked queries and samples are on the volume. A report whose windows span a restart is marked inconclusive and names the break, because the counters could have changed while nothing was watching.
- **One replica only.** One process owns the history file. A second process on the same volume refuses to start. Do not scale the Deployment or add a HorizontalPodAutoscaler.

## Settings

| Setting | Where | Default |
|---|---|---|
| Image tag | `images` in `kustomization.yaml` | `latest`. Pin a release, for example `0.3.0`, for an always-on install. |
| Connection limit | Add `DB_POOL_MAX_SIZE` to `deployment.yaml` | `4` per backend process; allowed range 1–20. |
| Sampling interval | `POLLING_INTERVAL` in `deployment.yaml` | `30` seconds |
| History size | `pvc.yaml` | 1 GiB. Samples are kept for 14 days. |
| AI analysis | Add `LLM_PROVIDER` and a key from a Secret to `deployment.yaml` | Off. Tracking and reports do not need it. |

See [Configuration](../../docs/setup.md#configuration) for every variable.

## Restrict network access

`networkpolicy.example.yaml` allows the pod to reach PostgreSQL on port 5432 in a `databases` namespace, and DNS, and nothing else. Edit the selector and port for your database, then apply it with `kubectl apply -f`. Your cluster's network plugin must enforce NetworkPolicy. If you use cloud AI analysis, also allow egress to your provider.

## Remove

```sh
kubectl delete -k deploy/kubernetes
```

This deletes the namespace, including the history volume and the Secret.

## Smoke test

`deploy/kubernetes-smoke/smoke-test.sh` creates a [kind](https://kind.sigs.k8s.io/) cluster, applies these manifests with a disposable PostgreSQL, tracks a query, deletes the pod, and checks that history survives and the report names the restart. CI runs it on pull requests that change these files.
