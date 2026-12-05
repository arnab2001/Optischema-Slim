"""
Main FastAPI application for OptiSchema backend.
Provides health endpoints, CORS configuration.
"""

import asyncio
import logging
import os
import time
from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from config import settings
from connection_manager import connection_manager
from storage import init_db
from models import HealthCheck

# Configure logging
logging.basicConfig(
    level=getattr(logging, settings.log_level),
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Global variables
start_time = time.time()


async def _decommission_snapshot_loop():
    """Background task: take decommission snapshots every 24 hours."""
    import asyncio
    while True:
        await asyncio.sleep(24 * 60 * 60)  # 24 hours
        try:
            pool = await connection_manager.get_pool()
            if pool:
                from services.schema_health_service import schema_health_service
                result = await schema_health_service.refresh_decommission_snapshots()
                logger.info(f"Auto decommission snapshot: {result}")
        except Exception as e:
            logger.warning(f"Auto decommission snapshot failed: {e}")


async def connect_configured_database(url, connect=None, sleep=asyncio.sleep, max_delay=30, wait_first=False):
    """Connect to DATABASE_URL, retrying with backoff until PostgreSQL accepts.

    An always-on instance (for example a Kubernetes pod) can start before its
    database is reachable. Without retries it would stay disconnected until restarted.
    """
    generation = connection_manager.generation
    if connect is None:
        # Stop as soon as someone connects, switches or disconnects in the meantime.
        async def connect(url):
            return await connection_manager.connect(url, only_if_generation=generation)
    delay = 1
    if wait_first:
        await sleep(delay)
        delay = min(delay * 2, max_delay)
    while True:
        success, error = await connect(url)
        if success:
            logger.info("Connected to the configured database")
            return
        if connection_manager.generation != generation:
            logger.info("The connection changed, so the configured database is no longer retried")
            return
        logger.error(f"Could not connect to the configured database: {error} Retrying in {delay}s.")
        await sleep(delay)
        delay = min(delay * 2, max_delay)


@asynccontextmanager
async def _lifespan(app: FastAPI):
    """Application lifespan manager."""
    # Startup
    logger.info("Starting OptiSchema backend...")

    # Initialize SQLite database
    await init_db()

    # Connect to DATABASE_URL when it is set. The first attempt finishes before the
    # app serves requests; if it fails, keep retrying in the background.
    connect_task = None
    if settings.database_url:
        logger.info("Connecting to the configured database")
        success, error = await connection_manager.connect(settings.database_url)
        if success:
            logger.info("Connected to the configured database")
        else:
            logger.error(f"Could not connect to the configured database: {error} Retrying in the background.")
            connect_task = asyncio.create_task(connect_configured_database(settings.database_url, wait_first=True))
    else:
        # Target database connection will be established when user provides credentials
        logger.info("Target database connection will be established when user provides credentials")

    # Start background task for decommission snapshots (every 24h)
    from services.collector import collection_loop
    from services.load_sampler import sampling_loop
    collector = asyncio.create_task(collection_loop())
    load_task = asyncio.create_task(sampling_loop())
    snapshot_task = asyncio.create_task(_decommission_snapshot_loop())

    logger.info("OptiSchema backend started successfully")

    try:
        yield
    finally:

        # Shutdown
        logger.info("Shutting down OptiSchema backend...")
        tasks = [t for t in (collector, load_task, snapshot_task, connect_task) if t]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

        # Close target database connection pool
        await connection_manager.disconnect()
        logger.info("Target database connection pool closed")

        logger.info("OptiSchema backend shutdown complete")



@asynccontextmanager
async def lifespan(app: FastAPI):
    from services.collector import collector_ownership

    with collector_ownership():
        async with _lifespan(app):
            yield


# Create FastAPI application
app = FastAPI(
    title="OptiSchema API",
    description="AI-assisted PostgreSQL performance optimization service",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan
)

# The bundled UI is same-origin and needs no CORS; only the Vite dev server (or CORS_ORIGINS)
# may call the API cross-origin.
ALLOWED_ORIGINS = [o.strip() for o in os.getenv(
    "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def reject_cross_site_writes(request, call_next):
    """CORS only hides responses; a page on another site can still fire a bodiless POST such as
    /api/connection/disconnect. Browsers label those requests, so refuse them. Another port on
    localhost is "same-site", not "cross-site", so both labels count unless the origin is allowed."""
    if (request.method not in ("GET", "HEAD", "OPTIONS")
            and request.headers.get("sec-fetch-site") in ("cross-site", "same-site")
            and request.headers.get("origin") not in ALLOWED_ORIGINS):
        return JSONResponse({"detail": "Cross-site requests cannot change OptiSchema."}, status_code=403)
    return await call_next(request)


# Import routers
from routers import metrics, analysis, connection, settings as settings_router, health, ai_analysis, cart

# Include routers
from routers import tracking, locks
app.include_router(tracking.router)
app.include_router(locks.router)
app.include_router(metrics.router)
app.include_router(analysis.router)
app.include_router(connection.router, prefix="/api/connection", tags=["connection"])
app.include_router(settings_router.router)
app.include_router(health.router)
app.include_router(ai_analysis.router)
app.include_router(cart.router)


@app.get("/api")
async def api_info():
    """Root API info endpoint."""
    return {
        "message": "OptiSchema API",
        "version": "1.0.0",
        "docs": "/docs",
        "health": "/api/health/check"
    }


@app.get("/api/health/live")
async def health_live():
    """Process liveness for probes. Never touches the database, so a stalled database
    connection does not get a working process restarted."""
    return {"status": "alive"}


@app.get("/api/health/check", response_model=HealthCheck)
async def health_check():
    """Basic health check endpoint for monitoring and docker."""
    try:
        # Check database health
        db_healthy = await connection_manager.check_connection_health()
        
        # Check AI config
        if settings.llm_provider.lower() == "ollama":
            ai_healthy = True
        else:
            ai_healthy = bool(settings.openai_api_key or settings.gemini_api_key or settings.deepseek_api_key)
        
        # Determine overall status
        status = "healthy" if db_healthy else "unhealthy"
        
        return HealthCheck(
            status=status,
            timestamp=datetime.utcnow(),
            database=db_healthy,
            openai=ai_healthy,
            version="1.0.0",
            uptime=time.time() - start_time
        )
        
    except Exception as e:
        logger.error(f"Health check failed: {e}")
        return HealthCheck(
            status="unhealthy",
            timestamp=datetime.utcnow(),
            database=False,
            openai=False,
            version="1.0.0",
            uptime=time.time() - start_time
        )


# Error handlers
@app.exception_handler(Exception)
async def global_exception_handler(request, exc):
    """Global exception handler."""
    logger.error(f"Unhandled exception: {exc}")
    return JSONResponse(
        status_code=500,
        content={
            "success": False,
            "message": "Internal server error",
            "error": str(exc) if settings.debug else "An unexpected error occurred"
        }
    )


@app.exception_handler(HTTPException)
async def http_exception_handler(request, exc):
    """HTTP exception handler."""
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "message": exc.detail,
            "error": str(exc)
        }
    )


# Mount static files for the frontend (All-In-One image support)
# IMPORTANT: This must be done AFTER all API routes are defined
from fastapi.staticfiles import StaticFiles

static_dir = os.environ.get("OPTISCHEMA_STATIC_DIR", os.path.join(os.path.dirname(__file__), "static"))
if os.path.exists(static_dir):
    app.mount("/", StaticFiles(directory=static_dir, html=True), name="static")

    # Catch-all route for SPA routing
    # This ensures that refreshing on /dashboard or other routes serves index.html
    @app.exception_handler(404)
    async def spa_fallback(request, exc):
        if not request.url.path.startswith("/api"):
            # Try to serve index.html from the root of the static directory
            index_path = os.path.join(static_dir, "index.html")
            if os.path.exists(index_path):
                from fastapi.responses import FileResponse
                return FileResponse(index_path)
        return await http_exception_handler(request, exc)


if __name__ == "__main__":
    import uvicorn
    
    uvicorn.run(
        "main:app",
        host=settings.backend_host,
        port=settings.backend_port,
        reload=settings.backend_reload,
        log_level=settings.log_level.lower()
    )
 
