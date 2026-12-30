import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, FolderKanban, Lightbulb, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  fetchExploreProblems,
  fetchKnowledgeEvidence,
  fetchWorkspaces,
} from '../api/workspaces.js';
import { useUiStore } from '../stores/uiStore.js';
import { Dialog, Input, ProblemStatusBadge } from './ui/primitives.jsx';

export function GlobalSearch() {
  const open = useUiStore((state) => state.searchOpen);
  const setOpen = useUiStore((state) => state.setSearchOpen);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  const trimmed = query.trim();

  const workspacesQuery = useQuery({
    queryKey: ['search', 'workspaces', trimmed],
    queryFn: ({ signal }) => fetchWorkspaces({ search: trimmed || undefined }, signal),
    enabled: open,
  });

  const problemsQuery = useQuery({
    queryKey: ['search', 'problems', trimmed],
    queryFn: ({ signal }) =>
      fetchExploreProblems({ search: trimmed || undefined }, signal),
    enabled: open,
  });

  const evidenceQuery = useQuery({
    queryKey: ['search', 'evidence', trimmed],
    queryFn: ({ signal }) =>
      fetchKnowledgeEvidence({ search: trimmed || undefined }, signal),
    enabled: open && trimmed.length >= 2,
  });

  function go(path) {
    setOpen(false);
    setQuery('');
    navigate(path);
  }

  const workspaces = (workspacesQuery.data || []).slice(0, 4);
  const problems = (problemsQuery.data || []).slice(0, 5);
  const evidence = (evidenceQuery.data || []).slice(0, 4);

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title="Search COLLABORA AI"
      description="Find workspaces, submitted problems, and evidence across your team."
      maxWidth="max-w-xl"
    >
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
        <Input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search workspaces, problems, or evidence..."
          className="pl-9"
        />
      </div>

      <div className="mt-4 space-y-5 max-h-[55vh] overflow-y-auto pr-1">
        <div>
          <p className="mb-2 font-mono text-[10px] font-medium uppercase tracking-wider text-muted">
            Workspaces
          </p>
          {workspaces.length === 0 ? (
            <p className="text-xs text-muted">No matching workspaces.</p>
          ) : (
            <div className="space-y-1">
              {workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => go(`/workspaces/${ws.id}`)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-surface-2"
                >
                  <span className="flex items-center gap-2.5 truncate text-ink">
                    <FolderKanban className="h-4 w-4 shrink-0 text-accent" />
                    <span className="truncate font-medium">{ws.name}</span>
                  </span>
                  <span className="text-xs text-muted">{ws.problemCount} problems</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <p className="mb-2 font-mono text-[10px] font-medium uppercase tracking-wider text-muted">
            Problems
          </p>
          {problems.length === 0 ? (
            <p className="text-xs text-muted">No matching problems.</p>
          ) : (
            <div className="space-y-1">
              {problems.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => go(`/workspaces/${p.workspaceId}/problems/${p.id}`)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-surface-2"
                >
                  <span className="flex min-w-0 items-center gap-2.5 text-ink">
                    <Lightbulb className="h-4 w-4 shrink-0 text-warn" />
                    <span className="truncate">
                      <span className="font-medium">{p.title}</span>
                      <span className="ml-2 text-xs text-muted">{p.workspaceName}</span>
                    </span>
                  </span>
                  <ProblemStatusBadge status={p.status} />
                </button>
              ))}
            </div>
          )}
        </div>

        {trimmed.length >= 2 ? (
          <div>
            <p className="mb-2 font-mono text-[10px] font-medium uppercase tracking-wider text-muted">
              Evidence & Documents
            </p>
            {evidence.length === 0 ? (
              <p className="text-xs text-muted">No matching evidence.</p>
            ) : (
              <div className="space-y-1">
                {evidence.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      go(`/workspaces/${item.workspaceId}/problems/${item.problemId}`)
                    }
                    className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-surface-2"
                  >
                    <span className="flex min-w-0 items-center gap-2.5 text-ink">
                      <FileText className="h-4 w-4 shrink-0 text-info" />
                      <span className="truncate">
                        <span className="font-medium">{item.title}</span>
                        <span className="ml-2 text-xs text-muted">
                          {item.problemTitle}
                        </span>
                      </span>
                    </span>
                    <span className="font-mono text-[10px] uppercase text-muted">
                      {item.kind}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
