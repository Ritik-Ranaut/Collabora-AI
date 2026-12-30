import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Compass, Lightbulb, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchExploreProblems } from '../api/workspaces.js';
import { AlertBanner } from '../components/FormField.jsx';
import {
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  PriorityBadge,
  ProblemStatusBadge,
  Select,
  Skeleton,
} from '../components/ui/primitives.jsx';
import { formatRelativeTime, PROBLEM_STATUS_LABELS } from '../lib/utils.js';

export function ExploreProblemsPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');

  const query = useQuery({
    queryKey: ['explore', 'problems', { search, status, priority }],
    queryFn: ({ signal }) =>
      fetchExploreProblems(
        {
          search: search.trim() || undefined,
          status: status || undefined,
          priority: priority || undefined,
        },
        signal,
      ),
  });

  const problems = query.data || [];

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      <PageHeader
        eyebrow="Discovery"
        title="Explore Problems"
        description="Browse and filter real-world problems across all workspaces you can access."
        actions={
          <Button variant="outline" asChild>
            <Link to="/workspaces">Go to My Workspaces</Link>
          </Button>
        }
      />

      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
          <Input
            type="search"
            placeholder="Search title, summary, category, or tags..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9"
          />
        </div>
        <Select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="w-44"
        >
          <option value="">All statuses</option>
          {Object.entries(PROBLEM_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Select
          value={priority}
          onChange={(event) => setPriority(event.target.value)}
          className="w-36"
        >
          <option value="">All priorities</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
        </Select>
      </div>

      {query.isError ? (
        <AlertBanner tone="error">{query.error?.message}</AlertBanner>
      ) : null}

      {query.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-36" />
          ))}
        </div>
      ) : problems.length === 0 ? (
        <EmptyState
          icon={Compass}
          title="No problems found"
          description="Submit problems inside any workspace to discover and analyze them here."
          action={
            <Button asChild>
              <Link to="/workspaces">Open workspaces</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {problems.map((p) => (
            <Link
              key={p.id}
              to={`/workspaces/${p.workspaceId}/problems/${p.id}`}
              className="group block"
            >
              <Card className="flex h-full flex-col justify-between p-5 transition group-hover:border-accent/50">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                      <Lightbulb className="h-3.5 w-3.5 text-warn" />
                      {p.workspaceName}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <PriorityBadge priority={p.priority} />
                      <ProblemStatusBadge status={p.status} />
                    </div>
                  </div>
                  <h2 className="mt-2.5 text-base font-semibold text-ink group-hover:text-accent">
                    {p.title}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">
                    {p.summary || p.description || 'No summary provided.'}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-xs text-muted">
                  <span>
                    {p.evidenceCount} evidence · {p.commentCount} comments
                  </span>
                  <span className="font-mono text-[11px]">
                    {formatRelativeTime(p.updatedAt)}
                  </span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </motion.main>
  );
}
