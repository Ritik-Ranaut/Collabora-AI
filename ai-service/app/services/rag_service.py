import re
import time

from langchain_core.runnables import Runnable, RunnableLambda

from app.config import settings
from app.prompts.templates import render_prompt
from app.providers.base import EmbeddingProvider, LLMProvider
from app.providers.factory import get_embedding_provider, get_llm_provider
from app.schemas.llm import TokenUsage
from app.schemas.rag import (
    ConfidenceSummary,
    KnowledgeSearchRequest,
    KnowledgeSearchResponse,
    RagQueryRequest,
    RagQueryResponse,
    RetrievedChunk,
    SourceCitation,
)
from app.services.vector_store import KnowledgeVectorStore

_CITATION_RE = re.compile(r"\[(S\d+)\]")


def _classify_confidence(chunks: list[RetrievedChunk]) -> ConfidenceSummary:
    if not chunks:
        return ConfidenceSummary(
            level="insufficient",
            top_score=0.0,
            average_score=0.0,
            grounded_sources=0,
            has_sufficient_evidence=False,
            note="No workspace evidence matched the relevance threshold.",
        )

    scores = [c.score for c in chunks]
    top_score = max(scores)
    avg_score = sum(scores) / len(scores)

    if top_score >= 0.65:
        level = "high"
        note = "Strong semantic match found in workspace sources."
    elif top_score >= 0.35:
        level = "medium"
        note = "Moderate relevance found; review cited excerpts before deciding."
    else:
        level = "low"
        note = "Weak relevance match; treat answer cautiously and verify sources."

    return ConfidenceSummary(
        level=level,
        top_score=round(top_score, 4),
        average_score=round(avg_score, 4),
        grounded_sources=len(chunks),
        has_sufficient_evidence=True,
        note=note,
    )


def search_knowledge(
    request: KnowledgeSearchRequest,
    *,
    vector_store: KnowledgeVectorStore,
    embedding_provider: EmbeddingProvider | None = None,
) -> KnowledgeSearchResponse:
    embedder = embedding_provider or get_embedding_provider()
    top_k = request.top_k or settings.rag_top_k
    min_score = (
        request.min_score if request.min_score is not None else settings.rag_min_score
    )

    query_vec = embedder.embed_query(request.query)
    raw_hits, total_candidates = vector_store.search(
        workspace_id=request.workspace_id,
        query_embedding=query_vec,
        embedding_provider=embedder.name,
        problem_id=request.problem_id,
        document_ids=request.document_ids,
        top_k=top_k,
        min_score=min_score,
    )

    results: list[RetrievedChunk] = []
    for idx, hit in enumerate(raw_hits, start=1):
        results.append(
            RetrievedChunk(
                source_id=f"S{idx}",
                chunk_id=hit["chunk_id"],
                document_id=hit["document_id"],
                workspace_id=hit["workspace_id"],
                problem_id=hit.get("problem_id"),
                title=hit.get("title") or hit.get("filename") or "Source",
                filename=hit.get("filename") or "document",
                file_type=hit.get("file_type") or "txt",
                source_url=hit.get("source_url"),
                page=hit.get("page"),
                row_range=hit.get("row_range"),
                chunk_index=int(hit.get("chunk_index", 0)),
                content=hit["content"],
                score=float(hit.get("score", 0.0)),
                metadata=hit.get("metadata") or {},
            )
        )

    return KnowledgeSearchResponse(
        workspace_id=request.workspace_id,
        query=request.query,
        search_mode=vector_store.search_mode,
        embedding_provider=embedder.name,
        embedding_model=embedder.model_name(),
        total_candidates=total_candidates,
        results=results,
    )


def _assemble_context(chunks: list[RetrievedChunk]) -> str:
    blocks = []
    for chunk in chunks:
        location = ""
        if chunk.page is not None:
            location = f" (page {chunk.page})"
        elif chunk.row_range:
            location = f" (rows {chunk.row_range})"
        blocks.append(
            f"[{chunk.source_id}] {chunk.title} — {chunk.filename}{location} "
            f"[score={chunk.score:.2f}]\n{chunk.content}"
        )
    return "\n\n".join(blocks)


def _verify_citations(
    answer: str, chunks: list[RetrievedChunk]
) -> tuple[str, list[SourceCitation]]:
    """Keep only citations present in retrieved context; never fabricate sources."""
    by_id = {c.source_id: c for c in chunks}
    cited_ids: list[str] = []
    invalid_ids: list[str] = []

    for match in _CITATION_RE.findall(answer or ""):
        if match in by_id:
            if match not in cited_ids:
                cited_ids.append(match)
        elif match not in invalid_ids:
            invalid_ids.append(match)

    cleaned_answer = answer
    if invalid_ids:
        for bad_id in invalid_ids:
            cleaned_answer = cleaned_answer.replace(f"[{bad_id}]", "")
        cleaned_answer = re.sub(r"[ \t]{2,}", " ", cleaned_answer)
        cleaned_answer = re.sub(r"[ \t]+([.,;:!?])", r"\1", cleaned_answer)

    citations = [
        SourceCitation(
            source_id=by_id[sid].source_id,
            document_id=by_id[sid].document_id,
            chunk_id=by_id[sid].chunk_id,
            title=by_id[sid].title,
            filename=by_id[sid].filename,
            source_url=by_id[sid].source_url,
            page=by_id[sid].page,
            row_range=by_id[sid].row_range,
            score=by_id[sid].score,
            excerpt=by_id[sid].content[:240],
        )
        for sid in cited_ids
    ]

    return cleaned_answer.strip(), citations


def build_rag_chain(
    *,
    vector_store: KnowledgeVectorStore,
    embedding_provider: EmbeddingProvider | None = None,
    llm_provider: LLMProvider | None = None,
) -> Runnable[RagQueryRequest, RagQueryResponse]:
    """Build a reusable LangChain Runnable retrieval-and-verification pipeline."""

    def _retrieve(req: RagQueryRequest) -> dict:
        started = time.perf_counter()
        search_resp = search_knowledge(
            KnowledgeSearchRequest(
                workspace_id=req.workspace_id,
                query=req.question,
                problem_id=req.problem_id,
                document_ids=req.document_ids,
                top_k=req.top_k,
                min_score=req.min_score,
            ),
            vector_store=vector_store,
            embedding_provider=embedding_provider,
        )
        confidence = _classify_confidence(search_resp.results)
        retrieval_meta = {
            "search_mode": search_resp.search_mode,
            "embedding_provider": search_resp.embedding_provider,
            "embedding_model": search_resp.embedding_model,
            "total_candidates": search_resp.total_candidates,
            "retrieved_count": len(search_resp.results),
            "min_score": (
                req.min_score if req.min_score is not None else settings.rag_min_score
            ),
        }
        return {
            "request": req,
            "started": started,
            "search_resp": search_resp,
            "confidence": confidence,
            "retrieval_meta": retrieval_meta,
        }

    def _generate_and_verify(state: dict) -> RagQueryResponse:
        req: RagQueryRequest = state["request"]
        started: float = state["started"]
        search_resp: KnowledgeSearchResponse = state["search_resp"]
        confidence: ConfidenceSummary = state["confidence"]
        retrieval_meta: dict = state["retrieval_meta"]

        # Refuse to fabricate an answer when workspace evidence is insufficient.
        if not search_resp.results:
            return RagQueryResponse(
                workspace_id=req.workspace_id,
                question=req.question,
                answer=(
                    "Insufficient evidence in this workspace to answer the question. "
                    "Upload relevant documents or lower the relevance threshold."
                ),
                sufficient_evidence=False,
                confidence=confidence,
                citations=[],
                retrieved_chunks=[],
                retrieval_metadata=retrieval_meta,
                provider=None,
                model=None,
                usage=TokenUsage(),
                latency_ms=int((time.perf_counter() - started) * 1000),
            )

        context = _assemble_context(search_resp.results)
        messages = render_prompt(
            "grounded_rag",
            {"context": context, "question": req.question},
        )
        provider = llm_provider or get_llm_provider(req.provider)
        llm_result = provider.invoke(
            messages,
            model=req.model,
            temperature=(
                req.temperature
                if req.temperature is not None
                else settings.llm_temperature
            ),
            timeout_seconds=settings.llm_timeout_seconds,
            max_retries=settings.llm_max_retries,
        )
        verified_answer, citations = _verify_citations(
            llm_result.content, search_resp.results
        )

        return RagQueryResponse(
            workspace_id=req.workspace_id,
            question=req.question,
            answer=verified_answer,
            sufficient_evidence=True,
            confidence=confidence,
            citations=citations,
            retrieved_chunks=search_resp.results,
            retrieval_metadata=retrieval_meta,
            provider=llm_result.provider,
            model=llm_result.model,
            usage=llm_result.usage,
            latency_ms=int((time.perf_counter() - started) * 1000),
        )

    return RunnableLambda(_retrieve) | RunnableLambda(_generate_and_verify)


def execute_rag_query(
    request: RagQueryRequest,
    *,
    vector_store: KnowledgeVectorStore,
    embedding_provider: EmbeddingProvider | None = None,
    llm_provider: LLMProvider | None = None,
) -> RagQueryResponse:
    chain = build_rag_chain(
        vector_store=vector_store,
        embedding_provider=embedding_provider,
        llm_provider=llm_provider,
    )
    return chain.invoke(request)
