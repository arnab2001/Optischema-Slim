"""Pool limits, transaction-pooler compatibility and the public status payload."""
from unittest.mock import AsyncMock, Mock

import asyncpg
import pytest
from pydantic import ValidationError

from config import Settings
import connection_manager as cm


def test_pool_defaults():
    settings = Settings(_env_file=None)
    assert (settings.db_pool_min_size, settings.db_pool_max_size,
            settings.db_pool_max_idle_seconds, settings.db_pooler) == (1, 4, 300, "none")


@pytest.mark.parametrize("values, field", [
    ({"db_pool_min_size": -1}, "db_pool_min_size"),
    ({"db_pool_max_size": 0}, "db_pool_max_size"),
    ({"db_pool_max_size": 21}, "db_pool_max_size"),
    ({"db_pool_min_size": 5, "db_pool_max_size": 4}, "DB_POOL_MIN_SIZE"),
    ({"db_pooler": "session"}, "db_pooler"),
    ({"db_pool_max_idle_seconds": -1}, "db_pool_max_idle_seconds"),
])
def test_invalid_pool_settings(values, field):
    with pytest.raises(ValidationError, match=field):
        Settings(_env_file=None, **values)


def test_pool_settings_from_environment(monkeypatch):
    for key, value in {"DB_POOL_MIN_SIZE": "0", "DB_POOL_MAX_SIZE": "20",
                       "DB_POOL_MAX_IDLE_SECONDS": "0", "DB_POOLER": "transaction"}.items():
        monkeypatch.setenv(key, value)
    settings = Settings(_env_file=None)
    options = cm.pool_options(settings)
    assert options["min_size"] == 0
    assert options["max_size"] == 20
    assert options["max_inactive_connection_lifetime"] == 0
    assert options["statement_cache_size"] == 0


@pytest.mark.parametrize("mode", ["none", "transaction"])
def test_pool_options(mode):
    options = cm.pool_options(Settings(_env_file=None, db_pooler=mode))
    assert options["min_size"] == 1
    assert options["max_size"] == 4
    assert options["max_inactive_connection_lifetime"] == 300
    assert options["timeout"] == 15
    assert options["command_timeout"] == 60
    if mode == "transaction":
        assert options["statement_cache_size"] == 0
        assert options["server_settings"] == {"application_name": "optischema_slim"}
    else:
        assert "statement_cache_size" not in options
        assert options["server_settings"] == {"application_name": "optischema_slim", "search_path": "public"}


@pytest.mark.parametrize("error", [
    asyncpg.InvalidSQLStatementNameError("secret-password"),
    asyncpg.DuplicatePreparedStatementError("secret-password"),
    asyncpg.ProtocolViolationError("unsupported startup parameter: search_path secret-password"),
])
def test_pooler_errors_name_setting_without_credentials(error):
    message = cm.describe_connection_error(error, "postgresql://user:secret-password@localhost/db")
    assert "DB_POOLER=transaction" in message
    assert "secret-password" not in message


@pytest.mark.asyncio
@pytest.mark.parametrize("healthy", [True, False])
async def test_status_pool_shape(monkeypatch, healthy):
    from routers import connection

    manager = cm.ConnectionManager()
    manager._pool = Mock(spec=asyncpg.Pool)
    manager._pool.get_min_size.return_value = 1
    manager._pool.get_max_size.return_value = 4
    manager._pool.get_size.return_value = 3
    manager._pool.get_idle_size.return_value = 2
    monkeypatch.setattr(manager, "check_connection_health", AsyncMock(return_value=healthy))
    monkeypatch.setattr(connection, "connection_manager", manager)
    monkeypatch.setattr(cm, "settings", Settings(_env_file=None, db_pooler="transaction"))
    status = await connection.get_status()
    assert status["connected"] is healthy
    assert status["pool"] == ({"min_size": 1, "max_size": 4, "size": 3,
                               "in_use": 1, "idle": 2, "pooler": "transaction"} if healthy else None)


def test_disconnected_pool_usage():
    assert cm.ConnectionManager().pool_usage() is None
