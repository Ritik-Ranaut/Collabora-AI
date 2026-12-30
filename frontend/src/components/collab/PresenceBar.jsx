import { Users, Wifi, WifiOff } from 'lucide-react';
import { getInitials } from '../../lib/utils.js';
import { Badge } from '../ui/primitives.jsx';

export function PresenceBar({
  connected = false,
  onlineMembers = [],
  totalMembers = 0,
  problemId = null,
}) {
  const viewingHere = problemId
    ? onlineMembers.filter((m) => m.problemId === problemId)
    : onlineMembers;

  const offlineCount = Math.max(0, totalMembers - onlineMembers.length);

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel px-3 py-2">
      <Badge tone={connected ? 'ok' : 'neutral'}>
        {connected ? (
          <>
            <Wifi className="h-3 w-3" />
            Live
          </>
        ) : (
          <>
            <WifiOff className="h-3 w-3" />
            Reconnecting
          </>
        )}
      </Badge>

      <div className="flex items-center gap-2 text-xs text-muted">
        <Users className="h-3.5 w-3.5" />
        <span>
          <strong className="text-ink">{onlineMembers.length}</strong> online
          {totalMembers > 0 ? ` · ${offlineCount} offline` : ''}
        </span>
      </div>

      {viewingHere.length > 0 ? (
        <div className="flex items-center -space-x-1.5">
          {viewingHere.slice(0, 6).map((member) => (
            <div
              key={member.userId}
              title={`${member.fullName}${problemId ? ' (viewing this problem)' : ' (online)'}`}
              className="relative flex h-6 w-6 items-center justify-center rounded-full border-2 border-panel bg-accent/15 font-mono text-[9px] font-semibold text-accent"
            >
              {getInitials(member.fullName)}
              <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-panel bg-ok" />
            </div>
          ))}
          {viewingHere.length > 6 ? (
            <span className="ml-2 text-[11px] text-muted">+{viewingHere.length - 6}</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
