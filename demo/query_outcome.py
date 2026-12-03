"""Exercise the running app against a disposable, privately created demo database."""
import asyncio
import os
import time

import asyncpg
import httpx


async def main():
    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    if await conn.fetchval("SELECT current_database()") != "optischema_outcome_demo":
        raise RuntimeError("This fixture requires the isolated outcome demo database.")
    async with httpx.AsyncClient(base_url=os.environ["DEMO_APP_URL"], timeout=10) as api:
        for scenario, expected in [("add_index", "Improvement"), ("drop_index", "Regression"), ("reset", "Inconclusive")]:
            table = "demo_" + scenario
            await conn.execute(f"CREATE TABLE {table} AS SELECT i AS id FROM generate_series(1,150000) i")
            await conn.execute(f"ANALYZE {table}")
            index = f"CREATE INDEX {table}_idx ON {table}(id)"
            if scenario == "drop_index":
                await conn.execute(index)
            sql = f"SELECT count(*) FROM {table} WHERE id = $1"
            await conn.fetchval(sql, 130001)
            metrics = (await api.get("/api/metrics/", params={"sample_size":500, "include_system":"true"})).raise_for_status().json()
            row = next(item for item in metrics["metrics"] if item["query"] == sql)
            key = {k: row[k] for k in ("userid", "queryid", "toplevel")}
            track = (await api.post("/api/tracking", json={**key, "target":metrics["target"]})).raise_for_status().json()
            path = "/api/tracking/" + str(track["id"])

            async def workload():
                start = time.time()
                while time.time() - start < 8:
                    await conn.fetchval(sql, 130001)
                    await asyncio.sleep(0.025)
                return start, time.time()

            before_start, before_end = await workload()
            if scenario == "add_index":
                await conn.execute(index)
            elif scenario == "drop_index":
                await conn.execute(f"DROP INDEX {table}_idx")
            else:
                await conn.fetchval("SELECT pg_stat_statements_reset()")
            deployed = time.time()
            if scenario == "reset":
                # Include a sampled absence in the comparison before resuming traffic.
                await asyncio.sleep(4.5)
            after_start, after_end = await workload()
            change = dict(reference=scenario, deployed=deployed, before_start=before_start,
                          before_end=before_end, after_start=deployed if scenario=="reset" else after_start, after_end=after_end)
            (await api.put(path + "/change", json=change)).raise_for_status()
            report = (await api.get(path + "/report")).raise_for_status().json()
            print(f"{scenario}: {report['status']} | {report['difference_pct']}% | {report['reason'] or 'ms/call'}", flush=True)
            if report["status"] != expected:
                raise RuntimeError(f"Expected {expected}. Inspect this fixture on an idle machine.")
        stat = await conn.fetchrow("""SELECT calls,total_exec_time/calls AS mean_ms FROM pg_stat_statements
            WHERE query LIKE '%FROM pg_stat_statements s CROSS JOIN pg_stat_statements_info i%'
            AND query LIKE 'SELECT s.queryid%' ORDER BY calls DESC LIMIT 1""")
        if stat:
            print(f"Collector SQL: {stat['calls']} polls, {stat['mean_ms']:.3f} ms/poll on this run.")
    await conn.close()

if __name__ == "__main__":
    asyncio.run(main())
