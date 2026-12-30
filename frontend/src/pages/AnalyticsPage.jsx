import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  BarChart3,
  FileText,
  FolderKanban,
  Lightbulb,
  MessageSquare,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchDashboardSummary } from '../api/workspaces.js';
import { AlertBanner } from '../components/FormField.jsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  Skeleton,
  StatCard,
} from '../components/ui/primitives.jsx';
import { PRIORITY_LABELS, PROBLEM_STATUS_LABELS } from '../lib/utils.js';

const CHART_COLORS = ['#0f766e', '#2563eb', '#d97706', '#be123c', '#64748b', '#059669'];

export function AnalyticsPage() {
  const query = useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: ({ signal }) => fetchDashboardSummary(signal),
  });

  const data = query.data;
  const metrics = data?.metrics;

  const statusData = (data?.breakdowns?.problemsByStatus || [])
    .map((item) => ({
      name: PROBLEM_STATUS_LABELS[item.status] || item.status,
      value: item.count,
    }))
    .filter((item) => item.value > 0);

  const priorityData = (data?.breakdowns?.problemsByPriority || []).map((item) => ({
    name: PRIORITY_LABELS[item.priority] || item.priority,
    count: item.count,
  }));

  const hasData = (metrics?.totalProblems || 0) > 0;

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      <PageHeader
        eyebrow="Insights"
        title="Analytics"
        description="Real-time metrics aggregated directly from MongoDB across your accessible workspaces."
      />

      {query.isError ? (
        <AlertBanner tone="error">{query.error?.message}</AlertBanner>
      ) : null}

      {query.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Workspaces"
            value={metrics?.activeWorkspaces ?? 0}
            icon={FolderKanban}
            tone="accent"
          />
          <StatCard
            label="Problems tracked"
            value={metrics?.totalProblems ?? 0}
            hint={`${metrics?.resolvedProblems ?? 0} resolved`}
            icon={Lightbulb}
            tone="warn"
          />
          <StatCard
            label="Evidence records"
            value={metrics?.evidenceCount ?? 0}
            icon={FileText}
            tone="ok"
          />
          <StatCard
            label="Discussions"
            value={metrics?.commentCount ?? 0}
            icon={MessageSquare}
          />
        </section>
      )}

      {!hasData ? (
        <EmptyState
          icon={BarChart3}
          title="Not enough data to chart yet"
          description="Submit problems and upload evidence inside your workspaces to unlock live breakdowns. No synthetic metrics are displayed."
        />
      ) : (
        <section className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Status share</CardTitle>
              <CardDescription>
                Proportion of problems in each lifecycle stage.
              </CardDescription>
            </CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={90}
                    paddingAngle={3}
                  >
                    {statusData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={CHART_COLORS[idx % CHART_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: 'var(--ui-surface)',
                      borderColor: 'var(--ui-border)',
                      borderRadius: 8,
                      fontSize: 12,
                      color: 'var(--ui-ink)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Problems by priority</CardTitle>
              <CardDescription>Distribution across urgency levels.</CardDescription>
            </CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={priorityData}
                  margin={{ top: 12, right: 12, left: -18, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--ui-border)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 12, fill: 'var(--ui-muted)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: 'var(--ui-muted)' }}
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
            </CardContent>
          </Card>
        </section>
      )}
    </motion.main>
  );
}
