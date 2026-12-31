from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVICE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = SERVICE_ROOT.parent

load_dotenv(REPO_ROOT / ".env")
load_dotenv(SERVICE_ROOT / ".env", override=True)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    # Service identity
    app_env: str = "development"
    service_name: str = "ai-service"
    service_version: str = "0.2.0"
    ai_expose_docs: bool = True
    log_level: str = "INFO"

    # Persistence & coordination
    mongodb_uri: str
    checkpoint_db_name: str = "collabora"
    knowledge_db_name: str = ""
    knowledge_collection: str = "knowledge_chunks"
    vector_search_mode: Literal["local_cosine", "atlas_vector_search"] = "local_cosine"
    atlas_vector_index: str = "knowledge_vector_index"
    redis_url: str = "redis://127.0.0.1:6379/0"

    # Internal auth
    internal_service_token: str = Field(min_length=24)

    # LLM provider abstraction (free-tier Gemini or free local Ollama)
    llm_provider: Literal["gemini", "ollama"] = "gemini"
    llm_timeout_seconds: float = Field(default=30.0, gt=0, le=300)
    llm_max_retries: int = Field(default=2, ge=0, le=5)
    llm_temperature: float = Field(default=0.2, ge=0.0, le=2.0)

    # Google Gemini (free tier supported via GEMINI_API_KEY / GOOGLE_API_KEY)
    gemini_api_key: str = ""
    google_api_key: str = ""
    gemini_model: str = "gemini-2.0-flash"
    gemini_embedding_model: str = "models/text-embedding-004"

    # Ollama (100% free local open-source models)
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "llama3.2"
    ollama_embedding_model: str = "nomic-embed-text"

    # Embedding provider (gemini | ollama | local_hash)
    embedding_provider: Literal["gemini", "ollama", "local_hash"] = "local_hash"
    local_embedding_dim: int = Field(default=384, ge=64, le=2048)

    # Document processing & RAG
    max_upload_bytes: int = Field(default=10 * 1024 * 1024, gt=0)
    rag_chunk_size: int = Field(default=800, ge=100, le=4000)
    rag_chunk_overlap: int = Field(default=120, ge=0, le=1000)
    rag_top_k: int = Field(default=5, ge=1, le=25)
    rag_min_score: float = Field(default=0.15, ge=0.0, le=1.0)

    @field_validator("mongodb_uri")
    @classmethod
    def mongodb_uri_required(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("MONGODB_URI is required")
        return value

    @property
    def resolved_gemini_api_key(self) -> str:
        return (self.gemini_api_key or self.google_api_key or "").strip()

    @property
    def resolved_knowledge_db_name(self) -> str:
        return (self.knowledge_db_name or self.checkpoint_db_name).strip()


settings = Settings()
