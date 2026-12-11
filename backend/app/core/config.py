import os
from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = None if os.environ.get("APP_ENV") == "test" else str(BACKEND_ROOT / ".env")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = Field(default="development")
    log_level: str = Field(default="INFO")
    cors_origins: str = Field(default="http://localhost:5173,http://127.0.0.1:5173")

    firebase_project_id: str = Field(default="marketflow-demo")
    firebase_auth_emulator_host: str | None = Field(default=None)
    firestore_emulator_host: str | None = Field(default=None)
    firebase_service_account_json: str | None = Field(default=None)
    google_application_credentials: str | None = Field(default=None)

    rate_limit_write_per_minute: int = Field(default=30)
    rate_limit_replay_advance_per_minute: int = Field(default=120)
    max_csv_upload_bytes: int = Field(default=5 * 1024 * 1024)

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        if self.app_env == "production" and "*" in origins:
            raise ValueError("Wildcard CORS origin '*' is not permitted in production.")
        return origins


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
