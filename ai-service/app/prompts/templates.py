from langchain_core.prompts import ChatPromptTemplate

GROUNDED_RAG_PROMPT = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            (
                "You are an evidence-grounded research assistant for COLLABORA AI.\n"
                "Rules you MUST follow:\n"
                "1. Answer ONLY using facts explicitly supported by the provided "
                "context.\n"
                "2. Cite supporting facts inline using the exact bracketed source id, "
                "e.g. [S1] or [S2].\n"
                "3. NEVER invent, guess, or cite a source id that is not present in "
                "the context.\n"
                "4. If the provided context does not contain enough evidence to answer "
                "the question, state clearly that there is insufficient evidence and "
                "specify what information is missing.\n"
                "5. Distinguish clearly between facts stated in sources and any "
                "cautious synthesis."
            ),
        ),
        (
            "human",
            "Context sources:\n{context}\n\nQuestion:\n{question}\n\nGrounded answer:",
        ),
    ]
)

PROBLEM_FRAMING_PROMPT = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            (
                "You help teams structure real-world problems clearly. "
                "Identify core problem statement, stakeholders, constraints, and "
                "measurable success criteria. "
                "Do not fabricate statistics or external citations."
            ),
        ),
        ("human", "Problem title: {title}\nDetails: {details}"),
    ]
)

EVIDENCE_SUMMARY_PROMPT = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            (
                "Summarize the provided evidence faithfully without extrapolation. "
                "Highlight contradictions, gaps, and uncertainty explicitly."
            ),
        ),
        ("human", "Evidence excerpts:\n{evidence}"),
    ]
)

STRUCTURED_ANALYSIS_PROMPT = ChatPromptTemplate.from_messages(
    [
        (
            "system",
            (
                "Analyze the input objectively and return ONLY data conforming to "
                "the requested schema. "
                "Never invent citations or unsupported metrics."
            ),
        ),
        ("human", "Analysis objective: {objective}\nInput:\n{content}"),
    ]
)

PROMPT_REGISTRY: dict[str, ChatPromptTemplate] = {
    "grounded_rag": GROUNDED_RAG_PROMPT,
    "problem_framing": PROBLEM_FRAMING_PROMPT,
    "evidence_summary": EVIDENCE_SUMMARY_PROMPT,
    "structured_analysis": STRUCTURED_ANALYSIS_PROMPT,
}


def render_prompt(name: str, variables: dict[str, str]) -> list[tuple[str, str]]:
    template = PROMPT_REGISTRY.get(name)
    if template is None:
        raise ValueError(f"Unknown prompt template: {name}")

    formatted = template.format_messages(**variables)
    result: list[tuple[str, str]] = []
    for message in formatted:
        role = message.type
        if role == "human":
            role = "user"
        elif role == "ai":
            role = "assistant"
        result.append((role, str(message.content)))
    return result
