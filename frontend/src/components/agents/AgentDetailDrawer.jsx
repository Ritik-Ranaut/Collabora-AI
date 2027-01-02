import { AlertTriangle, FileText, X } from 'lucide-react';
import { Badge, Button } from '../ui/primitives.jsx';

export function AgentDetailDrawer({ workflow, nodeId, onClose }) {
  if (!workflow || !nodeId) return null;

  const nodeMeta = (workflow.topology?.nodes || []).find((n) => n.id === nodeId);
  const state = (workflow.nodeStates || {})[nodeId] || {};
  const agentId = nodeMeta?.agent_id || state.agentId || nodeId;

  const history = (workflow.executionHistory || []).filter((h) => h.agent === agentId);
  const evidenceRefs =
    nodeId === 'research_agent' ||
    nodeId === 'findings_aggregation' ||
    nodeId === 'solution_planner'
      ? workflow.evidenceRefs || []
      : [];

  let agentOutput = state.output;
  if (!agentOutput) {
    if (nodeId === 'problem_analyst') agentOutput = workflow.problemAnalysis;
    else if (nodeId === 'research_agent') agentOutput = workflow.researchFindings;
    else if (nodeId === 'data_analyst') agentOutput = workflow.dataAnalysis;
    else if (nodeId === 'findings_aggregation') agentOutput = workflow.aggregatedFindings;
    else if (nodeId === 'critical_reviewer') agentOutput = workflow.reviewerFeedback;
    else if (nodeId === 'solution_planner') agentOutput = workflow.proposedSolutions;
    else if (nodeId === 'human_approval') agentOutput = workflow.approval;
    else if (nodeId === 'orchestrator_finalize') agentOutput = workflow.finalResult;
  }

  const inputSummary =
    nodeId === 'data_analyst'
      ? workflow.csvFilename
        ? `Attached CSV: ${workflow.csvFilename}`
        : 'No CSV attached'
      : nodeId === 'research_agent'
        ? `Workspace ${workflow.workspaceId} RAG index`
        : workflow.problemSnapshot?.title || workflow.title;

  return (
    <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-ink">
              {nodeMeta?.label || state.label || nodeId}
            </h3>
            <Badge
              tone={
                state.status === 'completed'
                  ? 'ok'
                  : state.status === 'failed'
                    ? 'danger'
                    : state.status === 'awaiting_approval'
                      ? 'warn'
                      : state.status === 'running'
                        ? 'accent'
                        : 'default'
              }
            >
              {(state.status || 'waiting').replace('_', ' ')}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted">
            {nodeMeta?.description || state.description || 'Workflow node step.'}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close inspector">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
              Input
            </p>
            <p className="mt-1 rounded-lg border border-line bg-paper/50 p-2.5 text-xs text-ink">
              {inputSummary}
            </p>
          </div>

          {state.error && (
            <div className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-xs text-danger">
              <div className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="h-3.5 w-3.5" /> Error Details
              </div>
              <p className="mt-1">{state.error}</p>
            </div>
          )}

          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
              Execution History ({history.length})
            </p>
            {history.length === 0 ? (
              <p className="mt-1 text-xs text-muted">No completed attempts yet.</p>
            ) : (
              <ul className="mt-1 space-y-1.5">
                {history.map((rec, idx) => (
                  <li
                    key={`${rec.agent}-${idx}`}
                    className="rounded-lg border border-line bg-paper/50 px-2.5 py-2 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-ink">
                        {rec.status} · {rec.duration_ms ?? 0}ms
                      </span>
                      <span className="text-muted">
                        attempts: {rec.attempts ?? 1}
                        {rec.usage?.total_tokens
                          ? ` · ${rec.usage.total_tokens} tok`
                          : ''}
                      </span>
                    </div>
                    {rec.summary && <p className="mt-0.5 text-muted">{rec.summary}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
              Output & Findings
            </p>
            {agentOutput ? (
              <pre className="mt-1 max-h-[240px] overflow-auto rounded-lg border border-line bg-paper/70 p-2.5 text-[11px] text-ink">
                {JSON.stringify(agentOutput, null, 2)}
              </pre>
            ) : (
              <p className="mt-1 text-xs text-muted">
                Waiting for this node to produce output.
              </p>
            )}
          </div>

          {evidenceRefs.length > 0 && (
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
                Evidence References ({evidenceRefs.length})
              </p>
              <ul className="mt-1 space-y-1.5">
                {evidenceRefs.slice(0, 6).map((ref) => (
                  <li
                    key={ref.chunk_id || ref.source_id}
                    className="flex items-start gap-2 rounded-lg border border-line bg-paper/50 p-2 text-[11px]"
                  >
                    <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                    <div className="min-w-0">
                      <p className="font-medium text-ink">
                        [{ref.source_id}] {ref.title || ref.filename}{' '}
                        <span className="font-normal text-muted">
                          (score {Number(ref.score || 0).toFixed(2)})
                        </span>
                      </p>
                      <p className="line-clamp-2 text-muted">{ref.excerpt}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
