import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileSearch,
  GitPullRequest,
  Play,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Badge } from '../ui/primitives.jsx';
import { cn } from '../../lib/utils.js';

const EVENT_META = {
  'workflow.started': { label: 'Workflow started', icon: Play, tone: 'accent' },
  'workflow.resumed': { label: 'Workflow resumed', icon: Play, tone: 'accent' },
  'workflow.paused': { label: 'Workflow paused', icon: ShieldCheck, tone: 'warn' },
  'workflow.cancelled': { label: 'Workflow cancelled', icon: XCircle, tone: 'danger' },
  'workflow.failed': { label: 'Workflow failed', icon: AlertTriangle, tone: 'danger' },
  'workflow.completed': { label: 'Workflow completed', icon: CheckCircle2, tone: 'ok' },
  'agent.started': { label: 'Agent started', icon: Bot, tone: 'accent' },
  'agent.failed': { label: 'Agent failure', icon: AlertTriangle, tone: 'danger' },
  'task.assigned': { label: 'Task assigned', icon: GitPullRequest, tone: 'default' },
  'evidence.discovered': {
    label: 'Evidence discovered',
    icon: FileSearch,
    tone: 'ok',
  },
  'research.completed': {
    label: 'Research completed',
    icon: CheckCircle2,
    tone: 'ok',
  },
  'reviewer.feedback': { label: 'Reviewer feedback', icon: Sparkles, tone: 'warn' },
  'approval.requested': {
    label: 'Human approval requested',
    icon: ShieldCheck,
    tone: 'warn',
  },
  'node.completed': { label: 'Step completed', icon: CheckCircle2, tone: 'ok' },
};

export function LiveActivityFeed({ events = [], replayedCount = 0, onSelectNode }) {
  const ordered = [...events].sort((a, b) => (b.seq || 0) - (a.seq || 0));

  return (
    <div className="space-y-3">
      {replayedCount > 0 && (
        <div className="rounded-lg border border-accent/30 bg-accent/10 px-3 py-1.5 text-[11px] text-accent">
          Replayed {replayedCount} missed event(s) after reconnecting.
        </div>
      )}

      {ordered.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted">
          No workflow events recorded yet. Launch a run to stream live transitions.
        </p>
      ) : (
        <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
          {ordered.map((evt) => {
            const meta = EVENT_META[evt.eventType] || {
              label: evt.eventType,
              icon: Bot,
              tone: 'default',
            };
            const Icon = meta.icon;
            const nodeId = evt.payload?.node_id || evt.payload?.nodeId;
            const summary =
              evt.payload?.error ||
              evt.payload?.summary ||
              (evt.eventType === 'evidence.discovered'
                ? `Retrieved ${evt.payload?.count || 0} workspace source(s).`
                : evt.eventType === 'reviewer.feedback'
                  ? `Decision: ${evt.payload?.decision || 'review'} (quality ${evt.payload?.quality_score ?? '—'})`
                  : evt.eventType === 'workflow.started'
                    ? evt.payload?.title
                    : null);

            return (
              <button
                key={evt.eventId}
                type="button"
                onClick={() => nodeId && onSelectNode?.(nodeId)}
                className={cn(
                  'flex w-full items-start gap-2.5 rounded-lg border border-line bg-paper/50 p-2.5 text-left transition-colors',
                  nodeId && 'hover:border-accent/50 hover:bg-surface',
                )}
              >
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-ink">{meta.label}</span>
                      <Badge tone={meta.tone}>#{evt.seq}</Badge>
                    </div>
                    <span className="text-[10px] tabular-nums text-muted">
                      {new Date(evt.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                  {evt.agentId && (
                    <p className="mt-0.5 text-[11px] text-muted">
                      Agent: <span className="text-ink">{evt.agentId}</span>
                    </p>
                  )}
                  {summary && (
                    <p className="mt-1 line-clamp-2 text-[11px] text-muted">{summary}</p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
