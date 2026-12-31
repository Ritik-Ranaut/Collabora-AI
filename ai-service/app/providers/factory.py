from app.config import settings
from app.providers.base import EmbeddingProvider, LLMProvider, ProviderError
from app.providers.gemini import GeminiEmbeddingProvider, GeminiLLMProvider
from app.providers.local_embeddings import LocalHashEmbeddingProvider
from app.providers.ollama import OllamaEmbeddingProvider, OllamaLLMProvider


def get_llm_provider(name: str | None = None) -> LLMProvider:
    selected = (name or settings.llm_provider).lower()
    if selected == "gemini":
        return GeminiLLMProvider()
    if selected == "ollama":
        return OllamaLLMProvider()
    raise ProviderError(
        f"Unsupported LLM provider: {selected}",
        status_code=400,
        code="UNSUPPORTED_PROVIDER",
    )


def get_embedding_provider(name: str | None = None) -> EmbeddingProvider:
    selected = (name or settings.embedding_provider).lower()
    if selected == "local_hash":
        return LocalHashEmbeddingProvider(dimensions=settings.local_embedding_dim)
    if selected == "gemini":
        return GeminiEmbeddingProvider()
    if selected == "ollama":
        return OllamaEmbeddingProvider()
    raise ProviderError(
        f"Unsupported embedding provider: {selected}",
        status_code=400,
        code="UNSUPPORTED_EMBEDDING_PROVIDER",
    )


def provider_status() -> dict:
    gemini = GeminiLLMProvider()
    ollama = OllamaLLMProvider()
    gemini_emb = GeminiEmbeddingProvider()
    ollama_emb = OllamaEmbeddingProvider()
    local_emb = LocalHashEmbeddingProvider(dimensions=settings.local_embedding_dim)

    return {
        "default_llm_provider": settings.llm_provider,
        "default_embedding_provider": settings.embedding_provider,
        "vector_search_mode": settings.vector_search_mode,
        "providers": {
            "gemini": {
                "configured": gemini.is_configured(),
                "model": gemini.default_model(),
                "embedding_model": gemini_emb.model_name(),
                "tier": "free_tier_or_paid_api",
            },
            "ollama": {
                "configured": ollama.is_configured(),
                "base_url": settings.ollama_base_url,
                "model": ollama.default_model(),
                "embedding_model": ollama_emb.model_name(),
                "tier": "free_local",
            },
            "local_hash": {
                "configured": local_emb.is_configured(),
                "embedding_model": local_emb.model_name(),
                "dimensions": settings.local_embedding_dim,
                "tier": "free_offline",
            },
        },
    }
