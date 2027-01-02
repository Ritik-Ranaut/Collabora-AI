import base64
import io
import os
from unittest.mock import patch

import pytest
from docx import Document as DocxDocument
from fastapi.testclient import TestClient

os.environ.setdefault(
    "MONGODB_URI",
    os.environ.get("TEST_MONGODB_URI", "mongodb://127.0.0.1:27017/collabora_ai_pytest"),
)
os.environ.setdefault(
    "INTERNAL_SERVICE_TOKEN", "pytest-internal-service-token-min-24-chars"
)
os.environ.setdefault("CHECKPOINT_DB_NAME", "collabora_ai_pytest")
os.environ.setdefault("KNOWLEDGE_DB_NAME", "collabora_ai_pytest")
os.environ.setdefault("EMBEDDING_PROVIDER", "local_hash")
os.environ.setdefault("GEMINI_API_KEY", "")

from app.config import settings
from app.errors import AIServiceError
from app.logging_config import redact_secrets
from app.main import create_app
from app.prompts.templates import render_prompt
from app.providers.base import (
    LLMProvider,
    LLMResult,
    MissingCredentialsError,
    ProviderAuthError,
    ProviderRateLimitError,
    ProviderTimeoutError,
    StructuredOutputError,
)
from app.providers.gemini import GeminiLLMProvider, _classify_error, _invoke_lc_client
from app.providers.local_embeddings import LocalHashEmbeddingProvider
from app.schemas.llm import ChatRequest, TokenUsage
from app.schemas.rag import KnowledgeSearchRequest, RagQueryRequest
from app.services.document_service import (
    extract_documents,
    process_and_index_document,
)
from app.services.llm_service import run_chat
from app.services.rag_service import (
    build_rag_chain,
    execute_rag_query,
    search_knowledge,
)
from app.services.vector_store import KnowledgeVectorStore
from app.tools.interfaces import ToolRegistry, build_knowledge_search_tool

INTERNAL_HEADERS = {
    "X-Internal-Service-Token": os.environ["INTERNAL_SERVICE_TOKEN"],
}


def _make_docx_bytes(paragraphs: list[str]) -> bytes:
    doc = DocxDocument()
    for text in paragraphs:
        doc.add_paragraph(text)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _make_minimal_pdf_bytes(text: str) -> bytes:
    # Minimal valid PDF 1.4 with a single Helvetica text line readable by pypdf.
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1")
    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        (
            b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n"
        ),
        b"4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        (
            f"5 0 obj << /Length {len(stream)} >> stream\n".encode("latin-1")
            + stream
            + b"\nendstream endobj\n"
        ),
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    trailer = (
        f"trailer << /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n"
    )
    out.extend(trailer.encode("latin-1"))
    return bytes(out)


class _StubLLMProvider(LLMProvider):
    name = "stub"

    def __init__(self, reply: str, structured=None, fail_once: bool = False):
        self.reply = reply
        self.structured = structured
        self.fail_once = fail_once
        self.calls = 0

    def is_configured(self) -> bool:
        return True

    def default_model(self) -> str:
        return "stub-model-v1"

    def invoke(self, messages, **kwargs) -> LLMResult:
        self.calls += 1
        if self.fail_once and self.calls == 1:
            raise ProviderTimeoutError("stub")
        return LLMResult(
            provider=self.name,
            model=kwargs.get("model") or self.default_model(),
            content=self.reply,
            structured_output=self.structured,
            usage=TokenUsage(prompt_tokens=20, completion_tokens=15, total_tokens=35),
            retries_used=1 if self.fail_once else 0,
        )


def test_secret_redaction():
    raw = (
        "mongodb://admin:secret@host:27017/db "
        "redis://:pw@127.0.0.1:6379 "
        "AIzaSyDummyKey1234567890abcdef token=supersecretvalue"
    )
    cleaned = redact_secrets(raw)
    assert "secret" not in cleaned
    assert "AIzaSyDummyKey" not in cleaned
    assert "supersecretvalue" not in cleaned


def test_missing_gemini_credentials_raises_clean_error():
    provider = GeminiLLMProvider(api_key="")
    assert provider.is_configured() is False
    with pytest.raises(MissingCredentialsError) as exc_info:
        provider.invoke([("user", "Hello")])
    assert exc_info.value.status_code == 503
    assert exc_info.value.code == "PROVIDER_UNCONFIGURED"


def test_prompt_templates_and_llm_service_structured_output():
    rendered = render_prompt(
        "problem_framing",
        {"title": "Peak cooling load", "details": "Summer demand spikes in transit hubs"},
    )
    assert rendered[0][0] == "system"
    assert "Peak cooling load" in rendered[1][1]

    stub = _StubLLMProvider(
        reply='{"summary": "Reduce peak cooling", "risk": "medium"}',
        structured={"summary": "Reduce peak cooling", "risk": "medium"},
    )
    res = run_chat(
        ChatRequest(
            prompt="Analyze transit cooling",
            response_schema={"type": "object"},
        ),
        provider_override=stub,
    )
    assert res.structured_output == {"summary": "Reduce peak cooling", "risk": "medium"}
    assert res.usage.total_tokens == 35


def test_document_extraction_supports_pdf_docx_txt_csv():
    txt_docs = extract_documents(b"Solar microgrid reduces outage risk.", "txt", "a.txt")
    assert "Solar microgrid" in txt_docs[0].page_content

    csv_bytes = b"station,peak_kw\nCentral,420\nNorth,310\n"
    csv_docs = extract_documents(csv_bytes, "csv", "loads.csv")
    assert "Central" in csv_docs[0].page_content
    assert csv_docs[0].metadata["row_range"] == "1-2"

    docx_bytes = _make_docx_bytes(["Urban tree canopy lowers surface heat."])
    docx_docs = extract_documents(docx_bytes, "docx", "canopy.docx")
    assert "Urban tree canopy" in docx_docs[0].page_content

    pdf_bytes = _make_minimal_pdf_bytes("Passive ventilation saves 28 percent energy.")
    pdf_docs = extract_documents(pdf_bytes, "pdf", "ventilation.pdf")
    assert len(pdf_docs) == 1
    assert "Passive ventilation" in pdf_docs[0].page_content
    assert pdf_docs[0].metadata["page"] == 1


def test_local_embeddings_rank_relevant_text_higher():
    embedder = LocalHashEmbeddingProvider(dimensions=384)
    docs = embedder.embed_documents(
        [
            "Passive cooling and ventilation reduce transit hub electricity load.",
            "Freshwater aquaculture feeding schedules for tilapia ponds.",
        ]
    )
    query = embedder.embed_query("How do we reduce cooling electricity load in hubs?")
    score_relevant = sum(a * b for a, b in zip(query, docs[0], strict=True))
    score_unrelated = sum(a * b for a, b in zip(query, docs[1], strict=True))
    assert score_relevant > score_unrelated
    assert len(query) == 384


def test_rag_workspace_isolation_dedupe_and_citation_verification():
    store = KnowledgeVectorStore(
        uri=os.environ["MONGODB_URI"],
        db_name=settings.resolved_knowledge_db_name,
        collection_name="knowledge_chunks_pytest",
        search_mode="local_cosine",
    )
    col = store._get_collection()
    col.delete_many({})
    store.ensure_indexes()

    embedder = LocalHashEmbeddingProvider(dimensions=384)

    try:
        # Index workspace A document.
        res_a = process_and_index_document(
            workspace_id="ws-alpha",
            problem_id="prob-1",
            document_id="doc-alpha",
            filename="cooling.txt",
            raw_bytes=(
                b"Municipal transit hubs achieved a 22 percent reduction in peak cooling "
                b"energy load using night-flush passive ventilation and reflective roofs."
            ),
            vector_store=store,
            embedding_provider=embedder,
            title="Transit Cooling Study",
        )
        assert res_a.stored is True
        assert res_a.deduplicated is False
        assert res_a.chunk_count >= 1

        # Re-processing identical bytes deduplicates cleanly.
        res_dup = process_and_index_document(
            workspace_id="ws-alpha",
            problem_id="prob-1",
            document_id="doc-alpha",
            filename="cooling.txt",
            raw_bytes=(
                b"Municipal transit hubs achieved a 22 percent reduction in peak cooling "
                b"energy load using night-flush passive ventilation and reflective roofs."
            ),
            vector_store=store,
            embedding_provider=embedder,
            title="Transit Cooling Study",
        )
        assert res_dup.deduplicated is True

        # Index workspace B document (must NEVER leak into workspace A).
        process_and_index_document(
            workspace_id="ws-beta",
            problem_id="prob-2",
            document_id="doc-beta",
            filename="secret.txt",
            raw_bytes=b"Confidential workspace beta cooling load budget is 999 million.",
            vector_store=store,
            embedding_provider=embedder,
            title="Beta Confidential",
        )

        search_a = search_knowledge(
            KnowledgeSearchRequest(
                workspace_id="ws-alpha",
                query="peak cooling energy reduction",
                min_score=0.05,
            ),
            vector_store=store,
            embedding_provider=embedder,
        )
        assert len(search_a.results) == 1
        assert search_a.results[0].workspace_id == "ws-alpha"
        assert "Confidential" not in search_a.results[0].content

        # RAG strips fabricated citation [S99], cleans spacing, and keeps [S1].
        stub_llm = _StubLLMProvider(
            reply=(
                "Night-flush passive ventilation cut peak cooling load by 22% [S1]. "
                "Unverified external claim [S99]."
            )
        )
        rag_res = execute_rag_query(
            RagQueryRequest(
                workspace_id="ws-alpha",
                question="How much cooling load reduction was achieved?",
                min_score=0.05,
            ),
            vector_store=store,
            embedding_provider=embedder,
            llm_provider=stub_llm,
        )
        assert rag_res.sufficient_evidence is True
        assert "[S99]" not in rag_res.answer
        assert " ." not in rag_res.answer
        assert "  " not in rag_res.answer
        assert [c.source_id for c in rag_res.citations] == ["S1"]
        assert rag_res.citations[0].document_id == "doc-alpha"

        # Reusable LangChain Runnable RAG chain works identically.
        chain = build_rag_chain(
            vector_store=store,
            embedding_provider=embedder,
            llm_provider=stub_llm,
        )
        chain_res = chain.invoke(
            RagQueryRequest(
                workspace_id="ws-alpha",
                question="What reduced peak cooling load?",
                min_score=0.05,
            )
        )
        assert chain_res.sufficient_evidence is True
        assert chain_res.citations[0].document_id == "doc-alpha"

        # Filtering by problem_id and document_ids scopes retrieval accurately.
        miss_problem = search_knowledge(
            KnowledgeSearchRequest(
                workspace_id="ws-alpha",
                problem_id="prob-other",
                query="cooling energy reduction",
                min_score=0.05,
            ),
            vector_store=store,
            embedding_provider=embedder,
        )
        assert miss_problem.results == []

        # Delete isolation: workspace beta cannot delete workspace alpha's document.
        deleted_wrong_ws = store.delete_document_chunks(
            workspace_id="ws-beta",
            document_id="doc-alpha",
        )
        assert deleted_wrong_ws == 0
        still_present = search_knowledge(
            KnowledgeSearchRequest(
                workspace_id="ws-alpha",
                query="cooling energy reduction",
                min_score=0.05,
            ),
            vector_store=store,
            embedding_provider=embedder,
        )
        assert len(still_present.results) == 1

        # Insufficient evidence skips LLM entirely (zero fabricated answers).
        unused_llm = _StubLLMProvider(reply="Should never be called")
        empty_rag = execute_rag_query(
            RagQueryRequest(
                workspace_id="ws-alpha",
                question="deep sea submarine sonar calibration",
                min_score=0.85,
            ),
            vector_store=store,
            embedding_provider=embedder,
            llm_provider=unused_llm,
        )
        assert empty_rag.sufficient_evidence is False
        assert empty_rag.confidence.level == "insufficient"
        assert empty_rag.citations == []
        assert unused_llm.calls == 0

        # Reusable LangChain tool interface executes cleanly.
        registry = ToolRegistry()
        registry.register(
            build_knowledge_search_tool(
                lambda workspace_id, query, problem_id=None, top_k=5: search_knowledge(
                    KnowledgeSearchRequest(
                        workspace_id=workspace_id,
                        query=query,
                        problem_id=problem_id,
                        top_k=top_k,
                        min_score=0.05,
                    ),
                    vector_store=store,
                    embedding_provider=embedder,
                ).model_dump()
            )
        )
        tool = registry.get("knowledge_search")
        tool_out = tool.invoke(
            {"workspace_id": "ws-alpha", "query": "reflective roofs", "top_k": 3}
        )
        assert len(tool_out["results"]) == 1
    finally:
        col.delete_many({})
        store.close()


def test_fastapi_internal_endpoints_and_auth():
    app = create_app()
    with TestClient(app) as client:
        # Public liveness probe.
        assert client.get("/health").status_code == 200

        # Missing internal token rejected on every /api/v1 route.
        assert client.get("/api/v1/llm/status").status_code == 401
        assert client.post("/api/v1/llm/chat", json={"prompt": "hi"}).status_code == 401
        assert (
            client.post(
                "/api/v1/knowledge/search",
                json={"workspace_id": "ws-1", "query": "test"},
            ).status_code
            == 401
        )

        # Authenticated provider status never leaks API keys.
        status_resp = client.get("/api/v1/llm/status", headers=INTERNAL_HEADERS)
        assert status_resp.status_code == 200
        body = status_resp.json()
        assert body["success"] is True
        assert "gemini" in body["data"]["providers"]
        assert "ollama" in body["data"]["providers"]
        assert "local_hash" in body["data"]["providers"]

        # Missing Gemini credentials returns standardized 503 error.
        with (
            patch.object(settings, "gemini_api_key", ""),
            patch.object(settings, "google_api_key", ""),
        ):
            chat_resp = client.post(
                "/api/v1/llm/chat",
                headers=INTERNAL_HEADERS,
                json={"prompt": "Hello", "provider": "gemini"},
            )
            assert chat_resp.status_code == 503
            assert chat_resp.json()["error"]["code"] == "PROVIDER_UNCONFIGURED"

        # Invalid document extension rejected with 415.
        bad_doc = client.post(
            "/api/v1/documents/process",
            headers=INTERNAL_HEADERS,
            json={
                "workspace_id": "ws-test",
                "document_id": "doc-bad",
                "filename": "malware.exe",
                "content_base64": base64.b64encode(b"MZ").decode("ascii"),
            },
        )
        assert bad_doc.status_code == 415
        assert bad_doc.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"

        # Registered LangChain tools are discoverable.
        tools_resp = client.get("/api/v1/tools", headers=INTERNAL_HEADERS)
        assert tools_resp.status_code == 200
        names = [t["name"] for t in tools_resp.json()["data"]["tools"]]
        assert "knowledge_search" in names

        # Multipart upload rejects spoofed PDF header with 415.
        spoofed = client.post(
            "/api/v1/documents/upload",
            headers=INTERNAL_HEADERS,
            data={"workspace_id": "ws-test", "document_id": "doc-spoof"},
            files={"file": ("fake.pdf", b"not-actually-a-pdf", "application/pdf")},
        )
        assert spoofed.status_code == 415
        assert spoofed.json()["error"]["code"] == "INVALID_FILE_SIGNATURE"

        # Multipart upload enforces max upload byte cap with 413.
        with patch.object(settings, "max_upload_bytes", 16):
            too_big = client.post(
                "/api/v1/documents/upload",
                headers=INTERNAL_HEADERS,
                data={"workspace_id": "ws-test", "document_id": "doc-big"},
                files={"file": ("big.txt", b"x" * 32, "text/plain")},
            )
            assert too_big.status_code == 413
            assert too_big.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_provider_error_classification_retries_and_structured_output_error():
    auth_err = _classify_error(Exception("401 API_KEY_INVALID"), "Google Gemini")
    assert isinstance(auth_err, ProviderAuthError)
    assert auth_err.status_code == 401
    assert auth_err.retryable is False

    rl_err = _classify_error(Exception("429 ResourceExhausted quota"), "Google Gemini")
    assert isinstance(rl_err, ProviderRateLimitError)
    assert rl_err.retryable is True

    # Retries transient timeout once and succeeds on second attempt.
    class _FlakyClient:
        def __init__(self):
            self.calls = 0

        def invoke(self, _messages):
            self.calls += 1
            if self.calls == 1:
                raise TimeoutError("temporary timeout")

            class _Msg:
                content = "Recovered response"
                usage_metadata = {
                    "input_tokens": 5,
                    "output_tokens": 3,
                    "total_tokens": 8,
                }
                response_metadata = {}

            return _Msg()

    flaky = _FlakyClient()
    result = _invoke_lc_client(
        client=flaky,
        provider_name="gemini",
        display_name="Google Gemini",
        model="gemini-2.0-flash",
        messages=[("user", "ping")],
        max_retries=1,
        response_schema=None,
    )
    assert flaky.calls == 2
    assert result.retries_used == 1
    assert result.usage.total_tokens == 8

    # Structured output parsing error fails loudly instead of returning None.
    class _BadStructuredRunnable:
        def invoke(self, _messages):
            return {"raw": None, "parsed": None, "parsing_error": ValueError("bad json")}

    class _BadStructuredClient:
        def with_structured_output(self, _schema, include_raw=True):
            assert include_raw is True
            return _BadStructuredRunnable()

    with pytest.raises(StructuredOutputError) as exc_info:
        _invoke_lc_client(
            client=_BadStructuredClient(),
            provider_name="gemini",
            display_name="Google Gemini",
            model="gemini-2.0-flash",
            messages=[("user", "extract")],
            max_retries=0,
            response_schema={"type": "object"},
        )
    assert exc_info.value.code == "STRUCTURED_OUTPUT_PARSE_ERROR"


def test_document_signature_and_empty_validation():
    with pytest.raises(AIServiceError) as empty_exc:
        extract_documents(b"", "txt", "empty.txt")
    assert empty_exc.value.status_code == 400
    assert empty_exc.value.code == "EMPTY_FILE"

    with pytest.raises(AIServiceError) as docx_exc:
        extract_documents(b"plain text disguised as docx", "docx", "fake.docx")
    assert docx_exc.value.status_code == 415
    assert docx_exc.value.code == "INVALID_FILE_SIGNATURE"

    embedder = LocalHashEmbeddingProvider(dimensions=128)
    assert embedder.embed_documents([]) == []
    assert len(embedder.embed_query("   ")) == 128
