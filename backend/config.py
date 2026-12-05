"""
Configuration module for OptiSchema backend.
Handles environment variables and application settings.
"""

import os
from typing import Literal, Optional

from pydantic_settings import BaseSettings
from pydantic import Field, field_validator, model_validator


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""
    
    # OpenAI Configuration
    openai_api_key: Optional[str] = Field(default=None, env="OPENAI_API_KEY")
    openai_model: str = Field(default="gpt-4o", env="OPENAI_MODEL")
    
    # Backend Configuration
    backend_host: str = Field(default="0.0.0.0", env="BACKEND_HOST")
    backend_port: int = Field(default=8080, env="BACKEND_PORT")
    backend_reload: bool = Field(default=True, env="BACKEND_RELOAD")
    observation_only: bool = False
    outcome_demo: bool = False
    database_url: Optional[str] = Field(default=None, env="DATABASE_URL")
    
    # Field names map case-insensitively to DB_POOL_* environment variables.
    db_pool_min_size: int = Field(default=1, ge=0)
    db_pool_max_size: int = Field(default=4, ge=1, le=20)
    db_pool_max_idle_seconds: float = Field(default=300, ge=0, allow_inf_nan=False)
    db_pooler: Literal["none", "transaction"] = "none"

    @model_validator(mode="after")
    def validate_pool_sizes(self):
        if self.db_pool_min_size > self.db_pool_max_size:
            raise ValueError("DB_POOL_MIN_SIZE must be less than or equal to DB_POOL_MAX_SIZE")
        return self

    # Environment Configuration
    environment: str = Field(default="development", env="ENVIRONMENT")
    debug: bool = Field(default=True, env="DEBUG")
    log_level: str = Field(default="INFO", env="LOG_LEVEL")
    
    # Cache Configuration
    cache_ttl: int = Field(default=3600, env="CACHE_TTL")  # 1 hour
    cache_size: int = Field(default=1000, env="CACHE_SIZE")
    
    # Analysis Configuration
    polling_interval: int = Field(default=30, env="POLLING_INTERVAL")  # seconds
    top_queries_limit: int = Field(default=10, env="TOP_QUERIES_LIMIT")
    analysis_interval: int = Field(default=60, env="ANALYSIS_INTERVAL")  # seconds
    
    load_sample_interval: int = 10

    @field_validator("load_sample_interval")
    @classmethod
    def clamp_load_interval(cls, value: int) -> int:
        return max(1, min(value, 300))

    # LLM Configuration
    gemini_api_key: Optional[str] = Field(default=None, env="GEMINI_API_KEY")
    deepseek_api_key: Optional[str] = Field(default=None, env="DEEPSEEK_API_KEY")
    llm_provider: str = Field(default="gemini", env="LLM_PROVIDER")
    
    # Ollama Configuration (Local LLM)
    ollama_base_url: str = Field(default="http://host.docker.internal:11434", env="OLLAMA_BASE_URL")
    ollama_model: str = Field(default="llama3", env="OLLAMA_MODEL")

    class Config:
        # Look for .env in current dir (backend/) OR parent dir (root)
        env_file = [".env", "../.env"]
        case_sensitive = False
        extra = "ignore"  # Ignore extra environment variables


# Global settings instance
settings = Settings()


def get_settings() -> Settings:
    """Get the global settings instance."""
    return settings
