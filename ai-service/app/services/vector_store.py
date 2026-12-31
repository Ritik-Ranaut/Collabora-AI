import logging
from typing import Any

import numpy as np
from pymongo import ASCENDING, MongoClient
from pymongo.errors import PyMongoError

from app.config import settings
from app.errors import AIServiceError

logger = logging.getLogger(__name__)


def _cosine_similarity(query_vec: np.ndarray, candidate_vec: list[float]) -> float:
    cand = np.asarray(candidate_vec, dtype=np.float32)
    if cand.shape != query_vec.shape:
        return 0.0
    q_norm = float(np.linalg.norm(query_vec))
    c_norm = float(np.linalg.norm(cand))
    if q_norm == 0.0 or c_norm == 0.0:
        return 0.0
    return float(np.dot(query_vec, cand) / (q_norm * c_norm))


class KnowledgeVectorStore:
    """Workspace-scoped vector store for Atlas Vector Search or local MongoDB."""

    def __init__(
        self,
        uri: str | None = None,
        db_name: str | None = None,
        collection_name: str | None = None,
        search_mode: str | None = None,
        atlas_index: str | None = None,
    ) -> None:
        self.uri = uri or settings.mongodb_uri
        self.db_name = db_name or settings.resolved_knowledge_db_name
        self.collection_name = collection_name or settings.knowledge_collection
        self.search_mode = search_mode or settings.vector_search_mode
        self.atlas_index = atlas_index or settings.atlas_vector_index
        self._client: MongoClient | None = None

    def _get_collection(self):
        if self._client is None:
            self._client = MongoClient(self.uri, serverSelectionTimeoutMS=3000)
        collection = self._client[self.db_name][self.collection_name]
        return collection

    def ensure_indexes(self) -> None:
        try:
            col = self._get_collection()
            col.create_index([("workspace_id", ASCENDING), ("document_id", ASCENDING)])
            col.create_index([("workspace_id", ASCENDING), ("problem_id", ASCENDING)])
            col.create_index([("workspace_id", ASCENDING), ("content_sha256", ASCENDING)])
        except PyMongoError as exc:
            logger.warning(
                "Knowledge index creation deferred: %s", exc.__class__.__name__
            )

    def has_document_hash(
        self, *, workspace_id: str, document_id: str, content_sha256: str
    ) -> bool:
        try:
            col = self._get_collection()
            return (
                col.find_one(
                    {
                        "workspace_id": workspace_id,
                        "document_id": document_id,
                        "content_sha256": content_sha256,
                    },
                    {"_id": 1},
                )
                is not None
            )
        except PyMongoError as exc:
            raise AIServiceError(
                503,
                "VECTOR_STORE_UNAVAILABLE",
                "Knowledge vector store is unavailable",
            ) from exc

    def replace_document_chunks(
        self,
        *,
        workspace_id: str,
        document_id: str,
        chunks: list[dict[str, Any]],
    ) -> None:
        try:
            col = self._get_collection()
            col.delete_many({"workspace_id": workspace_id, "document_id": document_id})
            if chunks:
                col.insert_many(chunks)
        except PyMongoError as exc:
            raise AIServiceError(
                503,
                "VECTOR_STORE_UNAVAILABLE",
                "Failed to persist knowledge chunks",
            ) from exc

    def delete_document_chunks(self, *, workspace_id: str, document_id: str) -> int:
        try:
            col = self._get_collection()
            result = col.delete_many(
                {"workspace_id": workspace_id, "document_id": document_id}
            )
            return int(result.deleted_count)
        except PyMongoError as exc:
            raise AIServiceError(
                503,
                "VECTOR_STORE_UNAVAILABLE",
                "Failed to delete knowledge chunks",
            ) from exc

    def search(
        self,
        *,
        workspace_id: str,
        query_embedding: list[float],
        embedding_provider: str,
        problem_id: str | None = None,
        document_ids: list[str] | None = None,
        top_k: int = 5,
        min_score: float = 0.15,
    ) -> tuple[list[dict[str, Any]], int]:
        if not workspace_id or not workspace_id.strip():
            raise AIServiceError(
                422,
                "WORKSPACE_REQUIRED",
                "workspace_id is required for knowledge retrieval",
            )

        pre_filter: dict[str, Any] = {"workspace_id": workspace_id}
        if problem_id:
            pre_filter["problem_id"] = problem_id
        if document_ids:
            pre_filter["document_id"] = {"$in": document_ids}

        if self.search_mode == "atlas_vector_search":
            return self._atlas_search(
                pre_filter=pre_filter,
                query_embedding=query_embedding,
                top_k=top_k,
                min_score=min_score,
            )

        return self._local_cosine_search(
            pre_filter=pre_filter,
            query_embedding=query_embedding,
            embedding_provider=embedding_provider,
            top_k=top_k,
            min_score=min_score,
        )

    def _atlas_search(
        self,
        *,
        pre_filter: dict[str, Any],
        query_embedding: list[float],
        top_k: int,
        min_score: float,
    ) -> tuple[list[dict[str, Any]], int]:
        try:
            col = self._get_collection()
            pipeline = [
                {
                    "$vectorSearch": {
                        "index": self.atlas_index,
                        "path": "embedding",
                        "queryVector": query_embedding,
                        "numCandidates": max(50, top_k * 10),
                        "limit": top_k,
                        "filter": pre_filter,
                    }
                },
                {
                    "$project": {
                        "_id": 0,
                        "embedding": 0,
                        "score": {"$meta": "vectorSearchScore"},
                    }
                },
            ]
            docs = list(col.aggregate(pipeline))
            filtered = [doc for doc in docs if float(doc.get("score", 0.0)) >= min_score]
            return filtered, len(docs)
        except PyMongoError as exc:
            raise AIServiceError(
                503,
                "VECTOR_SEARCH_FAILED",
                "Atlas vector search failed",
            ) from exc

    def _local_cosine_search(
        self,
        *,
        pre_filter: dict[str, Any],
        query_embedding: list[float],
        embedding_provider: str,
        top_k: int,
        min_score: float,
    ) -> tuple[list[dict[str, Any]], int]:
        # Only compare embeddings produced by the same provider space.
        mongo_filter = {**pre_filter, "embedding_provider": embedding_provider}
        try:
            col = self._get_collection()
            candidates = list(col.find(mongo_filter, {"_id": 0}))
        except PyMongoError as exc:
            raise AIServiceError(
                503,
                "VECTOR_STORE_UNAVAILABLE",
                "Knowledge vector store is unavailable",
            ) from exc

        q_vec = np.asarray(query_embedding, dtype=np.float32)
        scored: list[dict[str, Any]] = []
        for doc in candidates:
            score = _cosine_similarity(q_vec, doc.get("embedding", []))
            if score >= min_score:
                entry = {k: v for k, v in doc.items() if k != "embedding"}
                entry["score"] = round(score, 4)
                scored.append(entry)

        scored.sort(key=lambda item: item["score"], reverse=True)
        return scored[:top_k], len(candidates)

    def close(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None
