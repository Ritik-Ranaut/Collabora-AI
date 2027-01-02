import csv
import io
import math
import statistics
from typing import Any

from langchain_core.tools import StructuredTool
from pydantic import BaseModel, Field

from app.errors import AIServiceError
from app.tools.interfaces import ToolRegistry

# Least-privilege tool allowlist enforced before every agent tool invocation.
AGENT_TOOL_PERMISSIONS: dict[str, frozenset[str]] = {
    "master_orchestrator": frozenset(),
    "problem_analyst": frozenset(),
    "research_agent": frozenset({"knowledge_search"}),
    "data_analyst": frozenset({"csv_metrics_analyzer"}),
    "critical_reviewer": frozenset(),
    "solution_planner": frozenset(),
}


class ToolPermissionError(AIServiceError):
    def __init__(self, agent_name: str, tool_name: str, reason: str) -> None:
        super().__init__(
            status_code=403,
            code="TOOL_PERMISSION_DENIED",
            message=f"Agent '{agent_name}' cannot invoke '{tool_name}': {reason}",
        )


def assert_workspace_authorized(
    workspace_id: str,
    authorized_workspace_ids: list[str],
    agent_name: str,
) -> None:
    if not workspace_id or workspace_id not in set(authorized_workspace_ids):
        raise AIServiceError(
            status_code=403,
            code="WORKSPACE_ACCESS_DENIED",
            message=(
                f"Agent '{agent_name}' attempted to access an unauthorized workspace."
            ),
        )


def execute_permitted_tool(
    *,
    agent_name: str,
    tool_name: str,
    registry: ToolRegistry,
    args: dict[str, Any],
    authorized_workspace_ids: list[str],
) -> Any:
    allowed = AGENT_TOOL_PERMISSIONS.get(agent_name, frozenset())
    if tool_name not in allowed:
        raise ToolPermissionError(agent_name, tool_name, "not in agent allowlist")

    if "workspace_id" in args:
        assert_workspace_authorized(
            str(args["workspace_id"]),
            authorized_workspace_ids,
            agent_name,
        )

    tool = registry.get(tool_name)
    if tool is None:
        raise AIServiceError(
            status_code=503,
            code="TOOL_UNAVAILABLE",
            message=f"Approved tool '{tool_name}' is not registered.",
        )

    return tool.invoke(args)


class CsvAnalyzerInput(BaseModel):
    csv_text: str = Field(description="Raw CSV text with header row")
    filename: str | None = Field(default=None, description="Optional source filename")


def _try_parse_float(raw: str) -> float | None:
    cleaned = raw.strip().replace(",", "")
    if not cleaned:
        return None
    if cleaned.endswith("%"):
        try:
            return float(cleaned[:-1])
        except ValueError:
            return None
    try:
        value = float(cleaned)
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def _detect_trend(values: list[float]) -> str:
    n = len(values)
    if n < 3:
        return "insufficient_points"
    x_mean = (n - 1) / 2.0
    y_mean = sum(values) / n
    denom = sum((i - x_mean) ** 2 for i in range(n))
    if denom == 0:
        return "stable"
    slope = sum((i - x_mean) * (v - y_mean) for i, v in enumerate(values)) / denom
    scale = statistics.pstdev(values) or abs(y_mean) or 1.0
    normalized_change = (slope * (n - 1)) / scale
    if normalized_change > 0.35:
        return "increasing"
    if normalized_change < -0.35:
        return "decreasing"
    return "stable"


def analyze_csv_data(csv_text: str, filename: str | None = None) -> dict[str, Any]:
    """Deterministically compute summary metrics, trends, and anomalies from CSV."""
    if not csv_text or not csv_text.strip():
        return {
            "has_structured_data": False,
            "filename": filename,
            "row_count": 0,
            "columns": [],
            "metrics": [],
            "trends": [],
            "anomalies": [],
            "assumptions": [],
            "limitations": ["No CSV dataset was provided for quantitative analysis."],
        }

    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    columns = [c.strip() for c in (reader.fieldnames or []) if c and c.strip()]
    rows = list(reader)

    if not columns or not rows:
        return {
            "has_structured_data": False,
            "filename": filename,
            "row_count": 0,
            "columns": columns,
            "metrics": [],
            "trends": [],
            "anomalies": [],
            "assumptions": [],
            "limitations": ["CSV input did not contain a valid header and data rows."],
        }

    metrics: list[dict[str, Any]] = []
    trends: list[str] = []
    anomalies: list[dict[str, Any]] = []
    limitations: list[str] = []
    assumptions: list[str] = [
        "Trends assume rows are ordered chronologically or sequentially.",
        "Outliers are flagged when |z-score| >= 2.0 (minimum 4 numeric values).",
    ]

    for col in columns:
        numeric_pairs: list[tuple[int, float]] = []
        missing_count = 0
        non_numeric_count = 0

        for idx, row in enumerate(rows, start=1):
            raw = row.get(col)
            if raw is None or not str(raw).strip():
                missing_count += 1
                continue
            val = _try_parse_float(str(raw))
            if val is None:
                non_numeric_count += 1
            else:
                numeric_pairs.append((idx, val))

        if not numeric_pairs or non_numeric_count > len(numeric_pairs):
            continue

        values = [v for _, v in numeric_pairs]
        mean_val = statistics.mean(values)
        median_val = statistics.median(values)
        std_val = statistics.pstdev(values) if len(values) > 1 else 0.0
        trend = _detect_trend(values)

        metrics.append(
            {
                "column": col,
                "count": len(values),
                "missing_count": missing_count,
                "mean": round(mean_val, 4),
                "median": round(median_val, 4),
                "min_value": round(min(values), 4),
                "max_value": round(max(values), 4),
                "std_dev": round(std_val, 4),
                "trend": trend,
            }
        )

        if trend in ("increasing", "decreasing"):
            pct_change = None
            if values[0] != 0:
                pct_change = round(((values[-1] - values[0]) / abs(values[0])) * 100, 1)
            change_note = (
                f" ({pct_change:+.1f}% from first to last row)"
                if pct_change is not None
                else ""
            )
            trends.append(f"'{col}' shows a {trend} trend across rows{change_note}.")
        elif trend == "stable":
            trends.append(f"'{col}' remains relatively stable across rows.")

        if missing_count > 0:
            limitations.append(
                f"Column '{col}' has {missing_count} missing value(s) excluded "
                "from calculations."
            )

        if len(values) >= 4 and std_val > 0:
            for row_idx, val in numeric_pairs:
                z_score = abs((val - mean_val) / std_val)
                if z_score >= 2.0:
                    severity = "high" if z_score >= 3.0 else "medium"
                    anomalies.append(
                        {
                            "column": col,
                            "row_index": row_idx,
                            "value": round(val, 4),
                            "reason": (
                                f"Value deviates by {z_score:.2f} standard deviations "
                                f"from column mean ({mean_val:.2f})."
                            ),
                            "severity": severity,
                        }
                    )

    if len(rows) < 5:
        limitations.append(
            f"Small sample size ({len(rows)} rows); statistical trends and "
            "anomaly flags have low confidence."
        )
    if not metrics:
        limitations.append("No numeric columns detected for statistical analysis.")

    return {
        "has_structured_data": True,
        "filename": filename,
        "row_count": len(rows),
        "columns": columns,
        "metrics": metrics,
        "trends": trends,
        "anomalies": anomalies,
        "assumptions": assumptions,
        "limitations": limitations,
    }


def build_csv_analyzer_tool() -> StructuredTool:
    return StructuredTool.from_function(
        func=analyze_csv_data,
        name="csv_metrics_analyzer",
        description=(
            "Compute exact descriptive statistics, sequential trends, and "
            "z-score anomalies from uploaded CSV text."
        ),
        args_schema=CsvAnalyzerInput,
    )
