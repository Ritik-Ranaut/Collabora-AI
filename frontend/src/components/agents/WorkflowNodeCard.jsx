import { Handle, Position } from '@xyflow/react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  GitBranch,
  Loader2,
  ShieldCheck,
  SkipForward,
} from 'lucide-react';
import { cn } from '../../lib/utils.js';

const STATUS_STYLE = {
  waiting: {
    border: 'border-line',
    badge: 'bg-muted/15 text-muted',
    icon: Clock,
    label: 'Waiting',
  },
  running: {
    border: 'border-accent ring-2 ring-accent/25',
    badge: 'bg-accent/15 text-accent',
    icon: Loader2,
    label: 'Running',
  },
  completed: {
    border: 'border-ok',
    badge: 'bg-ok/15 text-ok',
    icon: CheckCircle2,
    label: 'Completed',
  },
  failed: {
    border: 'border-danger ring-2 ring-danger/20',
    badge: 'bg-danger/15 text-danger',
    icon: AlertTriangle,
    label: 'Failed',
  },
  skipped: {
    border: 'border-line opacity-70',
    badge: 'bg-muted/15 text-muted',
    icon: SkipForward,
    label: 'Skipped',
  },
  awaiting_approval: {
    border: 'border-warn ring-2 ring-warn/25',
    badge: 'bg-warn/15 text-warn',
    icon: ShieldCheck,
    label: 'Approval',
  },
};

export function WorkflowNodeCard({ data, selected }) {
  const status = data?.status || 'waiting';
  const style = STATUS_STYLE[status] || STATUS_STYLE.waiting;
  const Icon = style.icon;
  const isGate = data?.kind === 'gate';
  const isOrchestrator = data?.kind === 'orchestrator';

  return (
    <div
      className={cn(
        'w-[190px] rounded-xl border bg-surface px-3 py-2.5 text-left shadow-sm transition-all',
        style.border,
        selected && 'ring-2 ring-accent ring-offset-2 ring-offset-paper',
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2 !w-2 !border-0 !bg-muted"
      />

      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {isGate ? (
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-warn" />
          ) : isOrchestrator ? (
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-accent" />
          ) : (
            <Bot className="h-3.5 w-3.5 shrink-0 text-ink" />
          )}
          <span className="truncate text-xs font-semibold text-ink">{data?.label}</span>
        </div>
      </div>

      <p className="mt-0.5 truncate text-[11px] text-muted">{data?.role}</p>

      <div className="mt-2 flex items-center justify-between gap-1">
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium',
            style.badge,
          )}
        >
          <Icon className={cn('h-3 w-3', status === 'running' && 'animate-spin')} />
          {style.label}
        </span>

        {data?.durationMs > 0 && (
          <span className="text-[10px] text-muted tabular-nums">
            {data.durationMs < 1000
              ? `${data.durationMs}ms`
              : `${(data.durationMs / 1000).toFixed(1)}s`}
          </span>
        )}
      </div>

      {data?.attempts > 1 && (
        <p className="mt-1 text-[10px] text-warn">Attempts: {data.attempts}</p>
      )}

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2 !w-2 !border-0 !bg-muted"
      />
    </div>
  );
}
