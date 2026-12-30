import logging
from pathlib import Path

from dotenv import load_dotenv
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVICE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = SERVICE_ROOT.parent

load_dotenv(REPO_ROOT / ".env")
load_dotenv(SERVICE_ROOT / ".env", override=True)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    app_env: str = "development"
    service_name: str = "ai-service"
    service_version: str = "0.1.0"
    ai_expose_docs: bool = True
    mongodb_uri: str
    checkpoint_db_name: str = "collabora"
    redis_url: str = "redis://127.0.0.1:6379/0"
    internal_service_token: str = Field(min_length=24)

    @field_validator("mongodb_uri")
    @classmethod
    def mongodb_uri_required(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("MONGODB_URI is required")
        return value


settings = Settings()
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
