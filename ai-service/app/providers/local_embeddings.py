import hashlib
import re

import numpy as np

from app.providers.base import EmbeddingProvider

_TOKEN_RE = re.compile(r"[a-z0-9]+")


def _signed_hash_index(token: str, dim: int) -> tuple[int, float]:
    digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
    raw = int.from_bytes(digest, byteorder="little", signed=False)
    index = raw % dim
    sign = 1.0 if ((raw >> 63) & 1) == 0 else -1.0
    return index, sign


class LocalHashEmbeddingProvider(EmbeddingProvider):
    """Zero-cost, deterministic feature-hashing embedder for local/offline RAG.

    Produces L2-normalized vectors capturing unigram and bigram lexical features.
    Requires no external API key or model download.
    """

    name = "local_hash"

    def __init__(self, dimensions: int = 384) -> None:
        self.dimensions = dimensions

    def is_configured(self) -> bool:
        return True

    def model_name(self) -> str:
        return f"feature-hash-v1-{self.dimensions}"

    def _encode_one(self, text: str) -> list[float]:
        vec = np.zeros(self.dimensions, dtype=np.float32)
        tokens = _TOKEN_RE.findall((text or "").lower())
        if not tokens:
            return vec.tolist()

        # Unigrams weighted at 1.0 and bigrams at 0.5 for phrase sensitivity.
        for tok in tokens:
            idx, sign = _signed_hash_index(tok, self.dimensions)
            vec[idx] += sign

        for i in range(len(tokens) - 1):
            bigram = f"{tokens[i]}_{tokens[i + 1]}"
            idx, sign = _signed_hash_index(bigram, self.dimensions)
            vec[idx] += 0.5 * sign

        norm = float(np.linalg.norm(vec))
        if norm > 0.0:
            vec /= norm
        return [round(float(x), 6) for x in vec]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._encode_one(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._encode_one(text)
