"""
Database connection manager for OptiSchema Slim.
Handles the single active database connection.
"""

import asyncio
import logging
import os
import socket
import ssl
import asyncpg
from asyncpg import Pool, Connection
from typing import Optional, Dict, Any, Tuple
from urllib.parse import urlparse, parse_qs


from config import Settings, settings


logger = logging.getLogger(__name__)

LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}


def pool_options(settings: Settings) -> Dict[str, Any]:
    """Connection pool limits and startup options for the configured pooler."""
    options = {
        "min_size": settings.db_pool_min_size,
        "max_size": settings.db_pool_max_size,
        "max_inactive_connection_lifetime": settings.db_pool_max_idle_seconds,
        "timeout": 15,
        "command_timeout": 60,
        "server_settings": {"application_name": "optischema_slim"},
    }
    if settings.db_pooler == "transaction":
        options["statement_cache_size"] = 0
    else:
        options["server_settings"]["search_path"] = "public"
    return options


def with_database(connection_string: str, database: str) -> str:
    """The same connection URL pointed at another database; query parameters are kept."""
    from urllib.parse import quote, urlsplit, urlunsplit
    return urlunsplit(urlsplit(connection_string)._replace(path="/" + quote(database, safe="")))


# OpenSSL verification codes (X509_V_ERR_*) that mean the issuer is not trusted.
UNTRUSTED_ISSUER_CODES = {2, 18, 19, 20, 21}
EXPIRED_CODE = 10
NAME_MISMATCH_CODES = {62, 64}


def describe_connection_error(error: BaseException, connection_string: str) -> str:
    """A plain message for a failed connection, naming the setting to check."""
    if (isinstance(error, (asyncpg.InvalidSQLStatementNameError, asyncpg.DuplicatePreparedStatementError))
            or "unsupported startup parameter" in str(error).lower()):
        return ("The connection pooler rejected a prepared statement or startup parameter. "
                "Set DB_POOLER=transaction and restart OptiSchema when using PgBouncer or RDS Proxy.")
    try:
        url = urlparse(connection_string)
        params = parse_qs(url.query)
        hostname = url.hostname or ""
    except ValueError:  # for example unbalanced IPv6 brackets
        params, hostname = {}, ""
    host = (params.get("host") or [hostname])[-1]
    rootcert = (params.get("sslrootcert") or [None])[-1]
    if isinstance(error, asyncpg.InvalidPasswordError):
        return "PostgreSQL rejected the credentials. Check the user and password."
    if isinstance(error, asyncpg.InvalidCatalogNameError):
        return "The database does not exist on that server. Check its name."
    if isinstance(error, ssl.SSLCertVerificationError):
        code = getattr(error, "verify_code", None)
        if code in NAME_MISMATCH_CODES:
            return (f"The server certificate is not valid for {host}. Connect with a host name the "
                    "certificate lists, or use sslmode=verify-ca to check only who signed it.")
        if code in UNTRUSTED_ISSUER_CODES:
            where = f" ({rootcert})" if rootcert else ""
            return (f"The server certificate is not signed by a certificate authority in sslrootcert{where}. "
                    "Use your provider's CA bundle, for example the Amazon RDS bundle for your region.")
        if code == EXPIRED_CODE:
            return "The server certificate has expired. Ask the database administrator to renew it."
        detail = getattr(error, "verify_message", None) or "verification failed"
        return f"The server certificate could not be verified: {detail}"
    if isinstance(error, ssl.SSLError):
        return "TLS negotiation failed. Check the server certificate and connection TLS settings."
    if isinstance(error, asyncpg.exceptions.ClientConfigurationError) and "root certificate" in str(error):
        return ("sslmode=verify-full and verify-ca need sslrootcert set to the file with the certificate "
                "authority that signed the server certificate.")
    if isinstance(error, (FileNotFoundError, PermissionError)) and rootcert:
        return f"The certificate authority file in sslrootcert cannot be read: {rootcert}"
    if isinstance(error, socket.gaierror):
        return "The OptiSchema server could not resolve that hostname. Check the host and DNS."
    if isinstance(error, TimeoutError):
        return "The connection timed out. Check the port, firewall and network route from OptiSchema."
    if isinstance(error, OSError):
        if running_in_container() and hostname in LOOPBACK_HOSTS:
            return ("OptiSchema runs in a container, so localhost is the container itself. "
                    "Use host.docker.internal to reach a database on your machine.")
        return "The OptiSchema server could not reach PostgreSQL. Check the host, port and network route."
    return "Connection failed. Check the host, port, credentials and TLS settings."


def running_in_container() -> bool:
    """True when OptiSchema itself runs in a container, where localhost is the container."""
    return os.path.exists("/.dockerenv") or os.path.exists("/run/.containerenv")

async def read_target_id(conn):
    """Identify the PostgreSQL cluster and database using catalog values."""
    try:
        return await conn.fetchval("""
            SELECT 'pg:' || control.system_identifier || ':' || db.oid
            FROM pg_catalog.pg_control_system() AS control
            CROSS JOIN pg_catalog.pg_database AS db
            WHERE db.datname = current_database()
        """)
    except (asyncpg.InsufficientPrivilegeError, asyncpg.UndefinedFunctionError):
        return None


class ConnectionManager:
    """Manages the single active database connection."""
    
    def __init__(self):
        self._lock = asyncio.Lock()
        self._pool: Optional[Pool] = None
        self._config: Optional[Dict[str, Any]] = None
        self._pg_version: Optional[int] = None  # Cached PostgreSQL version number
        # Set when a "postgres" connection was moved to the database where the workload runs.
        self.redirected_from: Optional[Dict[str, Any]] = None
        # Moves on with every successful connect, switch or disconnect. A background
        # retry passes the value it started from, so it never replaces a newer choice.
        self.generation = 0

    async def connect(self, connection_string: str, prefer_workload: bool = False,
                      only_if_generation: Optional[int] = None) -> Tuple[bool, Optional[str]]:
        """Connect; with prefer_workload, a connection to the default "postgres" database moves
        to the database where this server's statement time is, all under one lock.
        With only_if_generation, do nothing and return (False, None) if the connection
        changed since that generation."""
        async with self._lock:
            if only_if_generation is not None and only_if_generation != self.generation:
                return False, None
            self.redirected_from = None
            ok, error = await self._connect(connection_string)
            if ok:
                self.generation += 1
                if prefer_workload:
                    await self._move_to_workload_database()
            return ok, error

    async def switch_database(self, database: str) -> Tuple[bool, Optional[str]]:
        """Same server and credentials, another database. The current connection stays on failure."""
        async with self._lock:
            if not self._config:
                return False, "Connect a database first."
            ok, error = await self._connect(with_database(self._config["connection_string"], database))
            if ok:
                self.generation += 1
                self.redirected_from = None
            return ok, error

    async def _move_to_workload_database(self) -> None:
        if self._config.get("database") != "postgres":
            return
        from services.metric_service import busiest_other_database
        try:
            async with self._pool.acquire() as conn:
                target = await busiest_other_database(conn)
        except Exception:
            return
        if not target:
            return
        ok, _ = await self._connect(with_database(self._config["connection_string"], target["database"]))
        if ok:
            self.redirected_from = {"from": "postgres", "share": target["share"]}

    async def _connect(self, connection_string: str) -> Tuple[bool, Optional[str]]:
        """
        Connect to a database using a connection string.
        
        Args:
            connection_string: PostgreSQL connection string
            
        Returns:
            Tuple of (success: bool, error_message: Optional[str])
        """
        pool = None
        target_id = None

        async def verify_pool_member(conn):
            nonlocal target_id
            observed_id = await read_target_id(conn)
            if target_id is None:
                target_id = observed_id
            elif observed_id != target_id:
                raise asyncpg.PostgresConnectionError("PostgreSQL target changed. Reconnect to continue.")

        try:
            # Parse connection string (basic validation)
            # asyncpg handles parsing well, but we might want to extract components for UI
            # For now, we just pass it to asyncpg
            
            # The current pool keeps serving until the new one is proven; then it is swapped out.
            pg_version = None
            # Create new pool
            pool = await asyncpg.create_pool(
                connection_string,
                init=verify_pool_member,
                **pool_options(settings)
            )
            
            # Test connection and extensions
            async with pool.acquire() as conn:
                # Detect and cache PostgreSQL version (once per connection)
                try:
                    version_num = await conn.fetchval("SHOW server_version_num")
                    if version_num:
                        pg_version = int(version_num)
                        logger.info(f"Detected PostgreSQL version: {pg_version}")
                    else:
                        # Fallback: try to parse from version string
                        version_str = await conn.fetchval("SELECT version()")
                        if version_str:
                            import re
                            match = re.search(r'PostgreSQL (\d+)\.(\d+)', version_str)
                            if match:
                                major, minor = int(match.group(1)), int(match.group(2))
                                pg_version = major * 10000 + minor * 100
                                logger.info(f"Detected PostgreSQL version (parsed): {pg_version}")
                except Exception as e:
                    logger.warning(f"Could not detect PostgreSQL version: {e}")

                # Conservative default if all detection methods failed
                if pg_version is None:
                    pg_version = 120000  # Default to PG12 syntax (safest)
                    logger.warning("Could not detect PostgreSQL version, defaulting to 12 (120000)")
                
            # Parse connection string to extract components for UI display
            # Keep the original hostname from connection string for UI/saving
            parsed_config = self._parse_connection_string(connection_string)
            original_host = parsed_config.get('host', 'localhost')
            original_port = parsed_config.get('port', '5432')
            
            # Get actual database name and user from the database (but keep original host/port)
            try:
                async with pool.acquire() as conn:
                    # Get the actual database name (most reliable)
                    actual_db_name = await conn.fetchval("SELECT current_database()")
                    if actual_db_name:
                        parsed_config['database'] = actual_db_name
                    
                    # Get current user
                    current_user = await conn.fetchval("SELECT current_user")
                    if current_user:
                        parsed_config['username'] = current_user
                        parsed_config['user'] = current_user
                    
                    # Store server IP separately (not overwriting original host)
                    server_info = await conn.fetchrow("SELECT inet_server_addr(), inet_server_port()")
                    if server_info:
                        parsed_config['server_ip'] = server_info['inet_server_addr']
                        parsed_config['server_port'] = str(server_info['inet_server_port']) if server_info['inet_server_port'] else original_port
            except Exception as e:
                logger.warning(f"Could not fetch connection details: {e}")
            
            # Ensure original host/port are preserved (important for saving connections)
            parsed_config['host'] = original_host
            parsed_config['port'] = original_port
            
            previous_pool, self._pool, self._pg_version = self._pool, pool, pg_version
            if previous_pool:
                await previous_pool.close()
            self._config = {
                "target_id": target_id,
                'connection_string': connection_string,
                **parsed_config
            }
            
            logger.info("Successfully connected to database")
            return True, None
            
        except Exception as e:
            if pool is not None:
                pool.terminate()
            error_msg = describe_connection_error(e, connection_string)
            logger.error("Failed to connect to database (%s)", type(e).__name__)
            return False, error_msg

    async def get_pool(self) -> Optional[Pool]:
        """Get the current connection pool."""
        return self._pool

    def current_pool(self) -> Optional[Pool]:
        return self._pool

    def pool_usage(self) -> Optional[Dict[str, Any]]:
        """Snapshot of the active client pool using asyncpg's public APIs."""
        pool = self._pool
        if pool is None:
            return None
        size, idle = pool.get_size(), pool.get_idle_size()
        return {
            "min_size": pool.get_min_size(),
            "max_size": pool.get_max_size(),
            "size": size,
            "in_use": size - idle,
            "idle": idle,
            "pooler": settings.db_pooler,
        }

    async def get_connection(self) -> Optional[Connection]:
        """Get a connection from the pool."""
        pool = await self.get_pool()
        if pool:
            return await pool.acquire()
        return None

    async def disconnect(self):
        async with self._lock:
            if self._pool:
                await self._pool.close()
            self._pool = None
            self._config = None
            self._pg_version = None
            self.redirected_from = None
            self.generation += 1
        logger.info("Disconnected from database")

    def get_pg_version(self) -> Optional[int]:
        """Get cached PostgreSQL version number."""
        return self._pg_version
    
    def _parse_connection_string(self, connection_string: str) -> Dict[str, Any]:
        """
        Parse PostgreSQL connection string to extract components.
        Supports both postgresql:// and postgres:// schemes.
        
        Args:
            connection_string: PostgreSQL connection string
            
        Returns:
            Dictionary with parsed connection components
        """
        config: Dict[str, Any] = {
            'host': 'localhost',
            'port': '5432',
            'database': 'postgres',
            'username': 'postgres',
            'user': 'postgres',
        }
        
        try:
            # Handle postgres:// scheme (should be postgresql:// but some drivers use postgres://)
            normalized = connection_string
            if normalized.startswith('postgres://'):
                normalized = normalized.replace('postgres://', 'postgresql://', 1)
            
            # Parse the connection string
            parsed = urlparse(normalized)
            
            if parsed.hostname:
                config['host'] = parsed.hostname
            if parsed.port:
                config['port'] = str(parsed.port)
            if parsed.username:
                config['username'] = parsed.username
                config['user'] = parsed.username
            
            # Database name is in the path (remove leading /)
            if parsed.path:
                db_name = parsed.path.lstrip('/')
                # Remove query parameters if they're in the path (shouldn't happen but handle it)
                if '?' in db_name:
                    db_name = db_name.split('?')[0]
                if db_name:
                    config['database'] = db_name
            
            # Check for SSL in query parameters
            if parsed.query:
                query_params = parse_qs(parsed.query)
                for key in ("host", "port"):
                    if query_params.get(key):
                        config[key] = query_params[key][-1]
                if 'sslmode' in query_params:
                    sslmode = query_params['sslmode'][-1].lower()
                    config['sslmode'] = sslmode
                    config['ssl'] = sslmode in ('allow', 'prefer', 'require', 'verify-ca', 'verify-full')
                if query_params.get('sslrootcert'):
                    config['sslrootcert'] = query_params['sslrootcert'][-1]
            
        except Exception as e:
            logger.warning("Could not parse connection settings")
            # Return defaults if parsing fails
        
        return config
    
    def get_connection_config(self) -> Optional[Dict[str, Any]]:
        """Get the current connection configuration."""
        return self._config

    async def check_connection_health(self) -> bool:
        """Check if the current connection is healthy."""
        pool = await self.get_pool()
        if not pool:
            return False
        
        try:
            async with pool.acquire() as conn:
                await conn.fetchval("SELECT 1")
            return True
        except Exception as e:
            logger.error(f"Connection health check failed: {e}")
            return False

# Global instance
connection_manager = ConnectionManager()
