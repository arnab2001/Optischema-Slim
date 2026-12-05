"""
Metrics Router for OptiSchema Slim.
Exposes endpoints for fetching query metrics.
"""

import time

from fastapi import APIRouter, HTTPException, Query
from typing import List, Dict, Any, Optional

from config import settings
from connection_manager import connection_manager
from services.tracking import target_id
from services.metric_service import metric_service

router = APIRouter(
    prefix="/api/metrics",
    tags=["metrics"]
)

@router.get("/")
async def get_metrics(
    sample_size: int = Query(default=50, ge=10, le=500, description="Number of queries to fetch"),
    include_system: bool = Query(default=False, description="Include system/control queries (COMMIT, ROLLBACK, etc.)")
):
    """
    Get query metrics from pg_stat_statements.
    Returns both sampled metrics and total count.
    """
    result = await metric_service.fetch_query_metrics(
        sample_size=sample_size,
        include_system_queries=include_system
    )
    return result

@router.get("/vitals")
async def get_vitals():
    """
    Get database vitals: QPS, Cache Hit Ratio, Active Connections.
    """
    vitals = await metric_service.fetch_vitals()
    return vitals

@router.get("/db-info")
async def get_db_info():
    """
    Get database information: version, extensions, size, etc.
    """
    db_info = await metric_service.fetch_db_info()
    return db_info

def validate_load(window, dimension, filter_dimension, filter_value):
    from services.load_sampler import BUCKET_SECONDS, DIMENSIONS
    if window not in BUCKET_SECONDS:
        raise HTTPException(422, "Window must be 900, 3600, 21600, or 86400 seconds.")
    for value in (dimension, filter_dimension):
        if value is not None and value not in DIMENSIONS:
            raise HTTPException(422, "Dimension must be one of: " + ", ".join(DIMENSIONS))
    if (filter_dimension is None) != (filter_value is None):
        raise HTTPException(422, "filter_dimension and filter_value must be supplied together.")


async def load_response(window, dimension, filter_dimension, filter_value, top=False):
    from services.load_sampler import read_load, read_top, sampler
    validate_load(window, dimension, filter_dimension, filter_value)
    pool = await connection_manager.get_pool()
    generation = connection_manager.generation
    target = target_id(pool) if pool else None
    if not target:
        raise HTTPException(409, "Connect to a database with tracking identity access to view load.")
    args = (target, window, time.time(), dimension, filter_dimension, filter_value)
    if top:
        note = sampler.rates_note if pool is sampler.pool and generation == sampler.generation else None
        result = await read_top(*args, rates_note=note)
    else:
        result = await read_load(*args)
    if generation != connection_manager.generation or target_id(pool) != target:
        raise HTTPException(409, "The connected database changed. Refresh to view its load.")
    if top:
        return result
    return dict(target=target, window=window, interval_seconds=settings.load_sample_interval,
                **sampler.metadata(pool, generation), **result)


@router.get("/load")
async def get_load(window: int = Query(default=3600), slice: str = "waits",
                   filter_dimension: str | None = None, filter_value: str | None = None):
    return await load_response(window, slice, filter_dimension, filter_value)


@router.get("/load/top")
async def get_load_top(window: int = Query(default=3600), dimension: str = "sql",
                       filter_dimension: str | None = None, filter_value: str | None = None):
    return await load_response(window, dimension, filter_dimension, filter_value, top=True)


@router.get("/{queryid}")
async def get_query_detail(
    queryid: str,
    target: str | None = None,
    userid: int | None = Query(default=None, ge=0, le=4294967295),
    toplevel: bool | None = None,
):
    """Find a visible statement, optionally pinned to an exact target and role."""
    if target is not None and (userid is None or toplevel is None):
        raise HTTPException(422, "The query link is missing its role or statement scope.")
    pool = await connection_manager.get_pool()
    if target is not None and (not pool or target_id(pool) != target):
        raise HTTPException(409, "Switch to the database that this query link belongs to.")
    result = await metric_service.fetch_single_query(queryid, pool=pool, userid=userid, toplevel=toplevel)
    if target is not None and target_id(pool) != target:
        raise HTTPException(409, "The connected database changed. Reopen the query link.")
    if not result:
        raise HTTPException(404, "Statement is no longer visible. Check statistics access or look for it again in Monitor.")
    return result

@router.post("/reset")
async def reset_metrics():
    """
    Reset pg_stat_statements statistics.
    """
    if settings.observation_only:
        raise HTTPException(403, "Statistics reset is disabled in observation-only mode.")
    success = await metric_service.reset_stats()
    if not success:
        raise HTTPException(status_code=400, detail="Failed to reset statistics or extension not enabled")
    return {"status": "success", "message": "Statistics reset successfully"}
