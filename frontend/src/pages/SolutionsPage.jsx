import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Lightbulb } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchExploreProblems } from '../api/workspaces.js';
import {
  Button,
  Card,
  EmptyState,
  PageHeader,
  PriorityBadge,
  ProblemStatusBadge,
  Skeleton,
} from '../components/ui/primitives.jsx';
import { formatRelativeTime } from '../lib/utils.js';

export function SolutionsPage() {
  const reviewQuery = useQuery({
    queryKey: ['explore', 'problems', { status: 'solution_review' }],
    queryFn: ({ signal }) => fetchExploreProblems({ status: 'solution_review' }, signal),
  });

  const resolvedQuery = useQuery({
    queryKey: ['explore', 'problems', { status: 'resolved' }],
    queryFn: ({ signal }) => fetchExploreProblems({ status: 'resolved' }, signal),
  });

  const combined = [...(reviewQuery.data || []), ...(resolvedQuery.data || [])];
  const loading = reviewQuery.isLoading || resolvedQuery.isLoading;

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      <PageHeader
        eyebrow="Decisions"
        title="Solutions"
        description="Track problems currently in solution review or resolved across your workspaces."
      />

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : combined.length === 0 ? (
        <EmptyState
          icon={Lightbulb}
          title="No solutions in review yet"
          description="Move any problem to Solution Review or Resolved to track decision outcomes here. Structured multi-option scoring and human approval gates arrive in the Solutions phase."
          action={
            <Button variant="outline" asChild>
              <Link to="/problems">Explore problems</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {combined.map((p) => (
            <Link
              key={p.id}
              to={`/workspaces/${p.workspaceId}/problems/${p.id}`}
              className="group block"
            >
              <Card className="p-5 transition group-hover:border-accent/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted">{p.workspaceName}</span>
                  <div className="flex items-center gap-1.5">
                    <PriorityBadge priority={p.priority} />
                    <ProblemStatusBadge status={p.status} />
                  </div>
                </div>
                <h2 className="mt-2 text-base font-semibold text-ink group-hover:text-accent">
                  {p.title}
                </h2>
                <p className="mt-1 line-clamp-2 text-xs text-muted">
                  {p.summary || p.description || 'Review evidence and outcomes.'}
                </p>
                <p className="mt-3 font-mono text-[11px] text-muted">
                  Updated {formatRelativeTime(p.updatedAt)}
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </motion.main>
  );
}
