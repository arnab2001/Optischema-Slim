"""
Connection Router for OptiSchema Slim.
Handles database connection management.
"""

import logging
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import Literal, Optional, Dict, Any

from config import settings
from connection_manager import connection_manager, running_in_container
from storage import (
    save_connection,
    get_saved_connections,
    get_connection_with_password,
    delete_saved_connection,
    update_last_used,
    DuplicateConnectionError
)

logger = logging.getLogger(__name__)

router = APIRouter()

class ConnectionRequest(BaseModel):
    connection_string: str

class ConnectionResponse(BaseModel):
    success: bool
    message: str

class DatabaseSwitchRequest(BaseModel):
    database: str = Field(min_length=1, max_length=63)

class SaveConnectionRequest(BaseModel):
    name: str
    host: str
    port: str
    database: str
    username: str
    password: str
    ssl: bool = False
    sslmode: Optional[Literal["disable", "allow", "prefer", "require", "verify-ca", "verify-full"]] = None
    sslrootcert: Optional[str] = Field(default=None, max_length=1024)

@router.post("/connect", response_model=ConnectionResponse)
async def connect_database(request: ConnectionRequest):
    """
    Connect to a database using a connection string.
    """
    if settings.observation_only:
        raise HTTPException(403, "Set DATABASE_URL and restart to change an observation-only connection.")
    success, error_message = await connection_manager.connect(request.connection_string, prefer_workload=True)
    if success:
        return ConnectionResponse(success=True, message="Connected successfully")
    else:
        detail = error_message or "Failed to connect to database"
        raise HTTPException(status_code=400, detail=detail)

@router.post("/database", response_model=ConnectionResponse)
async def switch_database(request: DatabaseSwitchRequest):
    """Reconnect to another database on the same server with the same credentials.

    Offered when pg_stat_statements shows the workload runs in a database other than the
    connected one. If the new database refuses the role, the current connection is kept."""
    if settings.observation_only:
        raise HTTPException(403, "Set DATABASE_URL and restart to change an observation-only connection.")
    success, error_message = await connection_manager.switch_database(request.database)
    if not success:
        raise HTTPException(400, error_message or f"Could not connect to {request.database}. The current connection is unchanged.")
    return ConnectionResponse(success=True, message=f"Connected to {request.database}")

@router.post("/disconnect", response_model=ConnectionResponse)
async def disconnect_database():
    """
    Disconnect from the current database.
    """
    if settings.observation_only:
        raise HTTPException(403, "Set DATABASE_URL and restart to change an observation-only connection.")
    await connection_manager.disconnect()
    return ConnectionResponse(success=True, message="Disconnected successfully")

@router.get("/status")
async def get_status():
    """
    Get current connection status with connection details.
    """
    is_healthy = await connection_manager.check_connection_health()
    config = connection_manager.get_connection_config()
    
    # Check if current connection matches a saved connection
    saved_connection_id = None
    if config:
        saved_connections = await get_saved_connections()
        for saved in saved_connections:
            if (saved["host"] == config.get("host") and
                saved["port"] == config.get("port") and
                saved["database"] in (config.get("database"), (connection_manager.redirected_from or {}).get("from")) and
                saved["username"] == config.get("username")):
                saved_connection_id = saved["id"]
                break
    
    return {
        "connected": is_healthy,
        "pool": connection_manager.pool_usage() if is_healthy else None,
        "observation_only": settings.observation_only,
        "outcome_demo": settings.outcome_demo,
        "current_config": {k: config[k] for k in ("host", "port", "database", "username", "ssl") if k in config} if config and is_healthy else None,
        "saved_connection_id": saved_connection_id,
        "redirected_from": connection_manager.redirected_from if is_healthy else None,
        "in_container": running_in_container(),
        "connection_history": []  # For future implementation
    }

@router.get("/saved")
async def list_saved_connections():
    """
    List all saved connections (without passwords).
    """
    connections = await get_saved_connections()
    return {"connections": connections}

@router.post("/save")
async def save_current_connection(request: SaveConnectionRequest):
    """
    Save a connection with a name. Can be current connection or a new one.
    If password is empty and we have a current connection, extract from connection string.
    """
    if settings.observation_only:
        raise HTTPException(403, "This operation is disabled in observation-only mode.")
    password = request.password
    
    # If password not provided, try to extract from current connection string
    if not password:
        config = connection_manager.get_connection_config()
        if config:
            # Try connection_string first
            if config.get("connection_string"):
                from urllib.parse import urlparse, unquote
                try:
                    parsed = urlparse(config["connection_string"])
                    if parsed.password:
                        password = unquote(parsed.password)
                except Exception as e:
                    logger.warning("Could not parse connection settings")
            

    if not password:
        raise HTTPException(
            status_code=400, 
            detail="Password is required to save connection. Please provide the password or ensure you're connected to the database."
        )
    
    # Saving the current connection keeps its certificate verification settings.
    sslmode, sslrootcert = request.sslmode, request.sslrootcert
    config = connection_manager.get_connection_config() or {}
    if sslmode is None and config.get("connection_string") and all(
            str(config.get(key)) == str(getattr(request, key)) for key in ("host", "port", "database", "username")):
        current = connection_manager._parse_connection_string(config["connection_string"])
        sslmode, sslrootcert = current.get("sslmode"), current.get("sslrootcert")

    try:
        connection_id = await save_connection(
            name=request.name,
            host=request.host,
            port=request.port,
            database=request.database,
            username=request.username,
            password=password,
            ssl=request.ssl,
            sslmode=sslmode,
            sslrootcert=sslrootcert,
        )
        return {
            "success": True,
            "message": f"Connection '{request.name}' saved successfully",
            "connection_id": connection_id
        }
    except DuplicateConnectionError as e:
        # Same credentials already exist under a different name
        raise HTTPException(
            status_code=409,
            detail={
                "error": "duplicate_credentials",
                "message": f"This database connection already exists as '{e.existing_name}'.",
                "existing_name": e.existing_name,
                "existing_id": e.existing_id
            }
        )
    except Exception as e:
        error_msg = str(e)
        # Check if it's a unique constraint violation (duplicate name)
        if "UNIQUE constraint failed" in error_msg:
            if "saved_connections.name" in error_msg:
                raise HTTPException(
                    status_code=400,
                    detail={
                        "error": "duplicate_name",
                        "message": f"A connection with the name '{request.name}' already exists. Please use a different name."
                    }
                )
            # Handle unique index on credentials (fallback)
            raise HTTPException(
                status_code=409,
                detail={
                    "error": "duplicate_credentials",
                    "message": "A connection with these credentials already exists."
                }
            )
        raise HTTPException(status_code=400, detail=f"Failed to save connection: {error_msg}")

@router.post("/switch/{connection_id}")
async def switch_to_saved_connection(connection_id: int):
    """
    Switch to a saved connection by ID.
    """
    if settings.observation_only:
        raise HTTPException(403, "This operation is disabled in observation-only mode.")
    connection = await get_connection_with_password(connection_id)
    if not connection:
        raise HTTPException(status_code=404, detail="Connection not found")
    
    # Build connection string
    from urllib.parse import quote
    user = quote(connection["username"], safe="")
    password = quote(connection["password"], safe="")
    db = quote(connection["database"], safe="")
    
    # Auto-detect RDS hosts and require SSL
    is_rds_host = ".rds.amazonaws.com" in connection["host"] or ".rds.amazonaws.com.cn" in connection["host"]
    needs_ssl = connection.get("ssl", False) or is_rds_host
    
    conn_string = f"postgresql://{user}:{password}@{connection['host']}:{connection['port']}/{db}"
    params = {}
    if connection.get("sslmode"):
        params["sslmode"] = connection["sslmode"]
    elif needs_ssl:
        params["sslmode"] = "require"
    if connection.get("sslrootcert"):
        params["sslrootcert"] = connection["sslrootcert"]
    if params:
        from urllib.parse import urlencode
        conn_string += "?" + urlencode(params)
    
    # Connect using the connection string
    success, error_message = await connection_manager.connect(conn_string, prefer_workload=True)
    if success:
        await update_last_used(connection_id)
        return {
            "success": True,
            "message": f"Switched to connection '{connection['name']}'"
        }
    else:
        raise HTTPException(status_code=400, detail=error_message or "Failed to connect")

@router.delete("/saved/{connection_id}")
async def delete_saved_connection_endpoint(connection_id: int):
    """
    Delete a saved connection.
    """
    if settings.observation_only:
        raise HTTPException(403, "Set DATABASE_URL and restart to change an observation-only connection.")
    try:
        await delete_saved_connection(connection_id)
        return {"success": True, "message": "Connection deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to delete connection: {str(e)}")

@router.get("/extension/status")
async def get_extensions_status():
    """
    Get status of all relevant Postgres extensions.
    """
    from services.extension_service import extension_service
    status = await extension_service.get_extensions_status()
    access = await extension_service.get_access_status()
    config = connection_manager.get_connection_config() or {}
    return {"extensions": status, "access": access, "target_verified": bool(config.get("target_id"))}

@router.post("/extension/enable/{name}")
async def enable_extension(name: str):
    """
    Enable a specific extension.
    """
    from services.extension_service import extension_service
    if settings.observation_only:
        raise HTTPException(403, "This operation is disabled in observation-only mode.")
    result = await extension_service.enable_extension(name)
    if result["success"]:
        return result
    else:
        raise HTTPException(status_code=400, detail=result["message"])

@router.get("/extension/check")
async def legacy_check_extension():
    """Legacy endpoint for backward compatibility."""
    from services.extension_service import extension_service
    status = await extension_service.get_extensions_status()
    enabled = any(e['name'] == 'pg_stat_statements' and e['enabled'] for e in status)
    return {"enabled": enabled}

@router.post("/extension/enable")
async def legacy_enable_extension():
    """Legacy endpoint for backward compatibility."""
    from services.extension_service import extension_service
    if settings.observation_only:
        raise HTTPException(403, "This operation is disabled in observation-only mode.")
    result = await extension_service.enable_extension("pg_stat_statements")
    if result["success"]:
        return {"success": True, "message": "Extension enabled successfully"}
    else:
        raise HTTPException(status_code=400, detail=result["message"])

@router.get("/extension/hypopg/check")
async def legacy_check_hypopg():
    """Legacy endpoint for backward compatibility."""
    from services.extension_service import extension_service
    status = await extension_service.get_extensions_status()
    enabled = any(e['name'] == 'hypopg' and e['enabled'] for e in status)
    return {"enabled": enabled, "extension": "hypopg"}

@router.post("/extension/hypopg/enable")
async def legacy_enable_hypopg():
    """Legacy endpoint for backward compatibility."""
    from services.extension_service import extension_service
    if settings.observation_only:
        raise HTTPException(403, "This operation is disabled in observation-only mode.")
    result = await extension_service.enable_extension("hypopg")
    if result["success"]:
        return {"success": True, "message": "HypoPG extension enabled successfully"}
    else:
        raise HTTPException(status_code=400, detail=result["message"])