import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bot,
  CheckSquare,
  FolderKanban,
  Gavel,
  Lightbulb,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { acceptWorkspaceInvitation, fetchDashboardSummary } from '../api/workspaces.js';
import { AlertBanner } from '../components/FormField.jsx';
import { ActivityFeed, CreateWorkspaceDialog } from '../components/SharedModals.jsx';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PriorityBadge,
  ProblemStatusBadge,
  Skeleton,
  StatCard,
} from '../components/ui/primitives.jsx';
import { DOMAIN_LABELS, PRIORITY_LABELS, PROBLEM_STATUS_LABELS } from '../lib/utils.js';
import { useAuthStore } from '../stores/authStore.js';

const STATUS_COLORS = {
  draft: '#64748b',
  open: '#2563eb',
  investigating: '#d97706',
  solution_review: '#0f766e',
  resolved: '#059669',
  archived: '#94a3b8',
};

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const [createOpen, setCreateOpen] = useState(false);

  const summaryQuery = useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: ({ signal }) => fetchDashboardSummary(signal),
  });

  const acceptInviteMutation = useMutation({
    mutationFn: acceptWorkspaceInvitation,
    onSuccess(ws) {
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      navigate(`/workspaces/${ws.id}`);
    },
  });

  const data = summaryQuery.data;
  const metrics = data?.metrics;

  const statusChartData = (data?.breakdowns?.problemsByStatus || []).map((item) => ({
    key: item.status,
    name: PROBLEM_STATUS_LABELS[item.status] || item.status,
    count: item.count,
  }));

  const priorityChartData = (data?.breakdowns?.problemsByPriority || []).map((item) => ({
    key: item.priority,
    name: PRIORITY_LABELS[item.priority] || item.priority,
    count: item.count,
  }));

  const firstName = (user?.fullName || 'there').split(' ')[0];
  const hasProblems = (metrics?.totalProblems || 0) > 0;

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      {/* Welcome header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-accent">
            Overview
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">
            Welcome back, {firstName}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Live snapshot of your workspaces, problem pipeline, evidence, and team
            activity.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild>
            <Link to="/agents">Agent Control Room</Link>
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New workspace
          </Button>
        </div>
      </div>

      {summaryQuery.isError ? (
        <AlertBanner tone="error">
          {summaryQuery.error?.message || 'Unable to load dashboard summary.'}
        </AlertBanner>
      ) : null}

      {/* Pending workspace invitations */}
      {(data?.pendingInvitations?.length || 0) > 0 ? (
        <Card className="border-accent/30 bg-accent/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink">
                You have {data.pendingInvitations.length} pending workspace invitation(s)
              </p>
              <p className="text-xs text-muted">
                Open Notifications to review and accept invitations sent to your email.
              </p>
            </div>
            <Button size="sm" asChild>
              <Link to="/notifications">
                Review invitations
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
          {acceptInviteMutation.isError ? (
            <div className="mt-3">
              <AlertBanner tone="error">
                {acceptInviteMutation.error?.message}
              </AlertBanner>
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* KPI Metrics */}
      {summaryQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Active workspaces"
            value={metrics?.activeWorkspaces ?? 0}
            hint="Accessible active teams"
            icon={FolderKanban}
            tone="accent"
          />
          <StatCard
            label="Active problems"
            value={metrics?.activeProblems ?? 0}
            hint={`${metrics?.totalProblems ?? 0} total submitted`}
            icon={Lightbulb}
            tone="warn"
          />
          <StatCard
            label="Evidence items"
            value={metrics?.evidenceCount ?? 0}
            hint={`${metrics?.commentCount ?? 0} discussion comments`}
            icon={ShieldCheck}
            tone="ok"
          />
          <StatCard
            label="Pending approvals"
            value={metrics?.pendingApprovals ?? 0}
            hint={`${metrics?.assignedTasks ?? 0} assigned tasks · ${metrics?.activeAiWorkflows ?? 0} AI runs`}
            icon={Gavel}
          />
        </section>
      )}

      {/* Progress Charts */}
      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Problems by status</CardTitle>
            <CardDescription>
              Live distribution across your accessible workspaces.
            </CardDescription>
          </CardHeader>
          <CardContent className="h-60">
            {hasProblems ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={statusChartData}
                  margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--ui-border)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: 'var(--ui-muted)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: 'var(--ui-muted)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--ui-surface)',
                      borderColor: 'var(--ui-border)',
                      borderRadius: 8,
                      fontSize: 12,
                      color: 'var(--ui-ink)',
                    }}
                  />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                    {statusChartData.map((entry) => (
                      <Cell
                        key={entry.key}
                        fill={STATUS_COLORS[entry.key] || 'var(--ui-accent)'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                className="h-full py-6"
                title="No problems submitted yet"
                description="Submit your first problem inside a workspace to see real status distribution charts."
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Priority breakdown</CardTitle>
            <CardDescription>Real counts grouped by problem priority.</CardDescription>
          </CardHeader>
          <CardContent className="h-60">
            {hasProblems ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={priorityChartData}
                  margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--ui-border)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: 'var(--ui-muted)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: 'var(--ui-muted)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--ui-surface)',
                      borderColor: 'var(--ui-border)',
                      borderRadius: 8,
                      fontSize: 12,
                      color: 'var(--ui-ink)',
                    }}
                  />
                  <Bar dataKey="count" fill="var(--ui-accent)" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState
                className="h-full py-6"
                title="No priority metrics yet"
                description="Counts update automatically as problems are created and triaged."
              />
            )}
          </CardContent>
        </Card>
      </section>

      {/* Active Workspaces & Recent Problems */}
      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Active workspaces</CardTitle>
              <CardDescription>Jump back into your collaborative teams.</CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/workspaces">View all</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {(data?.recentWorkspaces?.length || 0) === 0 ? (
              <EmptyState
                icon={FolderKanban}
                title="No workspaces yet"
                description="Create your first workspace to organize teammates, problems, and evidence."
                action={
                  <Button size="sm" onClick={() => setCreateOpen(true)}>
                    Create workspace
                  </Button>
                }
              />
            ) : (
              <div className="space-y-2">
                {data.recentWorkspaces.map((ws) => (
                  <Link
                    key={ws.id}
                    to={`/workspaces/${ws.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-line bg-paper/50 p-3 transition hover:border-accent/40 hover:bg-surface-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{ws.name}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {DOMAIN_LABELS[ws.domain] || ws.domain} · {ws.memberCount}{' '}
                        member(s)
                      </p>
                    </div>
                    <Badge tone="neutral">{ws.problemCount} problems</Badge>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Recent problems</CardTitle>
              <CardDescription>
                Latest submitted and updated problem briefs.
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/problems">Explore</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {(data?.recentProblems?.length || 0) === 0 ? (
              <EmptyState
                icon={Lightbulb}
                title="No problems yet"
                description="Open a workspace and submit a real-world problem to begin gathering evidence."
              />
            ) : (
              <div className="space-y-2">
                {data.recentProblems.map((p) => (
                  <Link
                    key={p.id}
                    to={`/workspaces/${p.workspaceId}/problems/${p.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-line bg-paper/50 p-3 transition hover:border-accent/40 hover:bg-surface-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{p.title}</p>
                      <p className="mt-0.5 truncate text-xs text-muted">
                        {p.workspaceName} · {p.evidenceCount} evidence · {p.commentCount}{' '}
                        comments
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <PriorityBadge priority={p.priority} />
                      <ProblemStatusBadge status={p.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Honest Future-Phase Operational Panels */}
      <section className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-accent" />
              AI agent activity
            </CardTitle>
            <CardDescription>Persisted LangGraph execution history.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-xs leading-5 text-muted">
              No workflow runs have executed yet. The FastAPI checkpointer is ready for
              persistent agent runs.
            </p>
            <Button variant="outline" size="sm" className="mt-3" asChild>
              <Link to="/agents">Open Control Room</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Gavel className="h-4 w-4 text-warn" />
              Recent decisions
            </CardTitle>
            <CardDescription>Human-approved outcomes and reviews.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-xs leading-5 text-muted">
              {metrics?.resolvedProblems || 0} resolved problem(s) and{' '}
              {metrics?.solutionReviewCount || 0} currently in solution review.
            </p>
            <Button variant="outline" size="sm" className="mt-3" asChild>
              <Link to="/solutions">View solutions</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-info" />
              Assigned tasks
            </CardTitle>
            <CardDescription>Execution items linked to solutions.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-xs leading-5 text-muted">
              No tasks are assigned yet. Execution task tracking unlocks alongside
              approved solutions.
            </p>
            <Button variant="outline" size="sm" className="mt-3" asChild>
              <Link to="/tasks">Open Tasks</Link>
            </Button>
          </CardContent>
        </Card>
      </section>

      {/* Team Activity */}
      <Card>
        <CardHeader>
          <CardTitle>Team activity</CardTitle>
          <CardDescription>
            Audited events persisted directly in MongoDB across your workspaces.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActivityFeed
            items={data?.recentActivity || []}
            emptyTitle="No team activity yet"
          />
        </CardContent>
      </Card>

      <CreateWorkspaceDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(ws) => navigate(`/workspaces/${ws.id}`)}
      />
    </motion.main>
  );
}
