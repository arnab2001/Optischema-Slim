"""Exercise the running app against a disposable, privately created demo database."""
import asyncio
import os
import sqlite3
import time

import asyncpg
import httpx


async def main():
    conn = await asyncpg.connect(os.environ["DATABASE_URL"])
    # Only ever run against a database created for a demo: the fixture creates and drops tables.
    expected_db = os.environ.get("DEMO_DATABASE", "optischema_outcome_demo")
    if expected_db not in ("optischema_outcome_demo", "optischema_showcase"):
        raise RuntimeError("DEMO_DATABASE must name a demo database.")
    if await conn.fetchval("SELECT current_database()") != expected_db:
        raise RuntimeError("This fixture requires the isolated outcome demo database.")
    seed_only = os.environ.get("DEMO_SEED_ONLY") == "1"
    if seed_only:
        await conn.execute("CREATE EXTENSION IF NOT EXISTS pg_stat_statements")
    async with httpx.AsyncClient(base_url=os.environ["DEMO_APP_URL"], timeout=10) as api:
        for scenario, expected in [("add_index", "Improvement"), ("drop_index", "Regression"), ("reset", "Inconclusive"), ("selective_reset", "Inconclusive")]:
            if seed_only and scenario != "add_index":
                break
            table = "demo_" + scenario
            await conn.execute(f"CREATE TABLE IF NOT EXISTS {table} AS SELECT i AS id FROM generate_series(1,150000) i")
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
            if seed_only:
                existing = await api.get(path + "/report")
                if existing.is_success and existing.json()["status"] == "Improvement":
                    print("The seeded investigation already exists.", flush=True)
                    break
                await conn.execute(f"DROP INDEX IF EXISTS {table}_idx")

            async def workload(after):
                # Match the fixture windows to completed polls. A busy machine
                # can delay those polls, so a fixed workload duration is brittle.
                deadline = time.monotonic() + 35
                while time.monotonic() < deadline:
                    await conn.fetchval(sql, 130001)
                    with sqlite3.connect(os.environ["DATABASE_PATH"]) as history:
                        samples = history.execute("""
                            SELECT at FROM query_samples WHERE track_id=? AND at>=?
                            ORDER BY at LIMIT 3
                        """, (track["id"], after)).fetchall()
                    if len(samples) == 3:
                        return samples[0][0] - 0.005, samples[-1][0] + 0.005
                    await asyncio.sleep(0.025)
                raise RuntimeError(f"Timed out collecting samples for {scenario}.")

            before_start, before_end = await workload(time.time())
            if scenario == "add_index":
                await conn.execute(index)
            elif scenario == "drop_index":
                await conn.execute(f"DROP INDEX {table}_idx")
            elif scenario == "reset":
                await conn.fetchval("SELECT pg_stat_statements_reset()")
            else:
                await conn.fetchval("""
                    SELECT pg_stat_statements_reset(
                        $1::oid, (SELECT oid FROM pg_database WHERE datname=current_database()), $2::bigint
                    )
                """, key["userid"], int(key["queryid"]))
                await conn.fetchval(sql, 130001)
            deployed = max(time.time(), before_end)
            if scenario == "reset":
                await asyncio.sleep(4.5)
            after_start, after_end = await workload(deployed)
            change = dict(reference=scenario, deployed=deployed, before_start=before_start,
                          before_end=before_end, after_start=max(deployed, after_start), after_end=after_end)
            (await api.put(path + "/change", json=change)).raise_for_status()
            report = (await api.get(path + "/report")).raise_for_status().json()
            print(f"{scenario}: {report['status']} | {report['difference_pct']}% | {report['reason'] or 'ms/call'}", flush=True)
            if scenario == "selective_reset" and os.environ.get("DEMO_PGSS_VERSION") == "1.10":
                assert "Statement counters reset" in report["reason"], report["reason"]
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
