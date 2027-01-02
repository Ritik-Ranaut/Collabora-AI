import { Badge } from '../ui/primitives.jsx';
import { cn } from '../../lib/utils.js';

function statusTone(status) {
  if (status === 'completed') return 'ok';
  if (status === 'running') return 'accent';
  if (status === 'awaiting_approval') return 'warn';
  if (status === 'failed') return 'danger';
  return 'default';
}

function formatDuration(ms) {
  if (!ms) return '—';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`;
}

function formatTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function AgentOverviewTable({
  topology,
  nodeStates = {},
  selectedNodeId,
  onSelectNode,
}) {
  const nodes = topology?.nodes || [];

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[700px] border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-line text-[11px] uppercase tracking-wide text-muted">
            <th className="py-2.5 pr-4 font-medium">Agent</th>
            <th className="py-2.5 pr-4 font-medium">Role</th>
            <th className="py-2.5 pr-4 font-medium">Current Task</th>
            <th className="py-2.5 pr-4 font-medium">Status</th>
            <th className="py-2.5 pr-4 font-medium">Progress</th>
            <th className="py-2.5 pr-4 font-medium">Duration</th>
            <th className="py-2.5 font-medium">Last Activity</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line/60">
          {nodes.map((node) => {
            const state = nodeStates[node.id] || {};
            const status = state.status || 'waiting';
            const progress = state.progress || 0;
            const isSelected = node.id === selectedNodeId;
            return (
              <tr
                key={node.id}
                onClick={() => onSelectNode?.(node.id)}
                className={cn(
                  'cursor-pointer transition-colors hover:bg-paper/80',
                  isSelected && 'bg-accent/5',
                )}
              >
                <td className="py-2.5 pr-4 font-medium text-ink">{node.label}</td>
                <td className="py-2.5 pr-4 text-muted">{node.role}</td>
                <td className="max-w-[240px] truncate py-2.5 pr-4 text-muted">
                  {state.error || state.summary || 'Pending assignment'}
                </td>
                <td className="py-2.5 pr-4">
                  <Badge tone={statusTone(status)}>{status.replace('_', ' ')}</Badge>
                </td>
                <td className="py-2.5 pr-4">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-line">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all',
                          status === 'failed'
                            ? 'bg-danger'
                            : status === 'completed'
                              ? 'bg-ok'
                              : status === 'awaiting_approval'
                                ? 'bg-warn'
                                : 'bg-accent',
                        )}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <span className="tabular-nums text-[11px] text-muted">
                      {progress}%
                    </span>
                  </div>
                </td>
                <td className="py-2.5 pr-4 tabular-nums text-muted">
                  {formatDuration(state.durationMs)}
                </td>
                <td className="py-2.5 tabular-nums text-muted">
                  {formatTime(state.lastActivityAt)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
