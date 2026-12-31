import { useEffect, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Activity,
  Bot,
  FileText,
  Lightbulb,
  Mail,
  Plus,
  Search,
  Settings,
  Trash2,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  archiveWorkspace,
  fetchKnowledgeEvidence,
  fetchWorkspace,
  fetchWorkspaceActivity,
  fetchWorkspaceInvitations,
  fetchWorkspaceMembers,
  fetchWorkspaceProblems,
  inviteWorkspaceMember,
  removeWorkspaceMember,
  revokeWorkspaceInvitation,
  updateWorkspace,
  updateWorkspaceMemberRole,
} from '../api/workspaces.js';
import { AlertBanner, Field } from '../components/FormField.jsx';
import { PresenceBar } from '../components/collab/PresenceBar.jsx';
import { ActivityFeed, CreateProblemDialog } from '../components/SharedModals.jsx';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CredibilityBadge,
  EmptyState,
  Input,
  PriorityBadge,
  ProblemStatusBadge,
  Select,
  Skeleton,
  StatCard,
  Textarea,
} from '../components/ui/primitives.jsx';
import { isPlatformAdmin } from '../constants/roles.js';
import {
  DOMAIN_LABELS,
  formatDate,
  formatRelativeTime,
  PROBLEM_STATUS_LABELS,
} from '../lib/utils.js';
import { useWorkspaceRealtime } from '../realtime/socket.js';
import { useAuthStore } from '../stores/authStore.js';
import { useUiStore } from '../stores/uiStore.js';

function tabClass(active) {
  return `inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm whitespace-nowrap transition-colors ${
    active
      ? 'border-accent font-medium text-accent'
      : 'border-transparent text-muted hover:text-ink'
  }`;
}

export function WorkspaceDetailPage() {
  const { workspaceId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const setActiveWorkspaceId = useUiStore((state) => state.setActiveWorkspaceId);

  const [tab, setTab] = useState('overview');
  const [problemOpen, setProblemOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [inviteFeedback, setInviteFeedback] = useState(null);

  const [wsName, setWsName] = useState('');
  const [wsDescription, setWsDescription] = useState('');
  const [wsDomain, setWsDomain] = useState('other');
  const [wsAllowMemberInvites, setWsAllowMemberInvites] = useState(false);
  const [settingsFeedback, setSettingsFeedback] = useState(null);

  const { connected: liveConnected, onlineMembers } = useWorkspaceRealtime(workspaceId);
  const onlineByUserId = new Map(onlineMembers.map((m) => [m.userId, m]));

  useEffect(() => {
    setActiveWorkspaceId(workspaceId);
  }, [workspaceId, setActiveWorkspaceId]);

  const workspaceQuery = useQuery({
    queryKey: ['workspace', workspaceId],
    queryFn: ({ signal }) => fetchWorkspace(workspaceId, signal),
  });

  const problemsQuery = useQuery({
    queryKey: [
      'workspace',
      workspaceId,
      'problems',
      { search, status: statusFilter, priority: priorityFilter },
    ],
    queryFn: ({ signal }) =>
      fetchWorkspaceProblems(
        workspaceId,
        {
          search: search.trim() || undefined,
          status: statusFilter || undefined,
          priority: priorityFilter || undefined,
        },
        signal,
      ),
  });

  const membersQuery = useQuery({
    queryKey: ['workspace', workspaceId, 'members'],
    queryFn: ({ signal }) => fetchWorkspaceMembers(workspaceId, signal),
  });

  const workspace = workspaceQuery.data;
  const isAdmin = workspace?.myRole === 'admin' || isPlatformAdmin(user?.role);
  const canCreate = isAdmin || workspace?.myRole === 'member';

  const invitationsQuery = useQuery({
    queryKey: ['workspace', workspaceId, 'invitations'],
    queryFn: ({ signal }) => fetchWorkspaceInvitations(workspaceId, signal),
    enabled: Boolean(isAdmin),
  });

  const activityQuery = useQuery({
    queryKey: ['workspace', workspaceId, 'activity'],
    queryFn: ({ signal }) => fetchWorkspaceActivity(workspaceId, { limit: 30 }, signal),
  });

  const evidenceQuery = useQuery({
    queryKey: ['knowledge', 'evidence', { workspaceId }],
    queryFn: ({ signal }) => fetchKnowledgeEvidence({}, signal),
    enabled: tab === 'evidence' || tab === 'overview',
  });

  useEffect(() => {
    if (!workspace) return;
    setWsName(workspace.name || '');
    setWsDescription(workspace.description || '');
    setWsDomain(workspace.domain || 'other');
    setWsAllowMemberInvites(Boolean(workspace.settings?.allowMemberInvites));
  }, [workspace]);

  const inviteMutation = useMutation({
    mutationFn: (payload) => inviteWorkspaceMember(workspaceId, payload),
    onSuccess(invitation) {
      setInviteEmail('');
      setInviteFeedback({
        tone: 'success',
        text: `Invitation sent to ${invitation.email}. In dev mode, check backend logs for the invite link.`,
      });
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspaceId, 'invitations'],
      });
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'activity'] });
    },
    onError(err) {
      setInviteFeedback({ tone: 'error', text: err.message });
    },
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (invitationId) => revokeWorkspaceInvitation(workspaceId, invitationId),
    onSuccess() {
      queryClient.invalidateQueries({
        queryKey: ['workspace', workspaceId, 'invitations'],
      });
    },
  });

  const roleMutation = useMutation({
    mutationFn: ({ memberId, role }) =>
      updateWorkspaceMemberRole(workspaceId, memberId, role),
    onSuccess() {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'members'] });
    },
  });

  const removeMemberMutation = useMutation({
    mutationFn: (memberId) => removeWorkspaceMember(workspaceId, memberId),
    onSuccess() {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'members'] });
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] });
    },
  });

  const updateSettingsMutation = useMutation({
    mutationFn: (payload) => updateWorkspace(workspaceId, payload),
    onSuccess() {
      queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId] });
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setSettingsFeedback({ tone: 'success', text: 'Workspace settings saved.' });
    },
    onError(err) {
      setSettingsFeedback({ tone: 'error', text: err.message });
    },
  });

  const archiveMutation = useMutation({
    mutationFn: () => archiveWorkspace(workspaceId),
    onSuccess() {
      queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      navigate('/workspaces');
    },
  });

  if (workspaceQuery.isLoading) {
    return (
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-6 lg:px-8">
        <Skeleton className="h-20" />
        <Skeleton className="h-64" />
      </main>
    );
  }

  if (workspaceQuery.isError || !workspace) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12">
        <AlertBanner tone="error">
          {workspaceQuery.error?.message || 'Workspace could not be loaded.'}
        </AlertBanner>
      </main>
    );
  }

  const problems = problemsQuery.data?.problems || [];
  const members = membersQuery.data || [];
  const invitations = invitationsQuery.data || [];
  const activity = activityQuery.data?.activity || [];
  const workspaceEvidence = (evidenceQuery.data || []).filter(
    (item) => item.workspaceId === workspaceId,
  );

  const statusCounts = {};
  for (const p of problems) {
    statusCounts[p.status] = (statusCounts[p.status] || 0) + 1;
  }
  const progressData = Object.entries(PROBLEM_STATUS_LABELS).map(([key, label]) => ({
    name: label,
    count: statusCounts[key] || 0,
  }));

  const approvedSolutionsProblems = problems.filter(
    (p) => p.status === 'solution_review' || p.status === 'resolved',
  );

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">
              {DOMAIN_LABELS[workspace.domain] || workspace.domain}
            </Badge>
            <Badge tone={liveConnected ? 'ok' : 'neutral'}>
              {liveConnected ? (
                <>
                  <Wifi className="h-3 w-3" /> Live sync
                </>
              ) : (
                <>
                  <WifiOff className="h-3 w-3" /> Standard sync
                </>
              )}
            </Badge>
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
              Role: {workspace.myRole}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
            {workspace.name}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            {workspace.description || 'Collaborative problem-solving workspace.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PresenceBar
            connected={liveConnected}
            onlineMembers={onlineMembers}
            totalMembers={workspace.memberCount}
          />
          {canCreate ? (
            <Button onClick={() => setProblemOpen(true)}>
              <Plus className="h-4 w-4" />
              Submit problem
            </Button>
          ) : null}
        </div>
      </div>

      {/* Tabs */}
      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List className="flex overflow-x-auto border-b border-line">
          <Tabs.Trigger value="overview" className={tabClass(tab === 'overview')}>
            Overview
          </Tabs.Trigger>
          <Tabs.Trigger value="problems" className={tabClass(tab === 'problems')}>
            <Lightbulb className="h-3.5 w-3.5" />
            Problems ({workspace.problemCount})
          </Tabs.Trigger>
          <Tabs.Trigger value="members" className={tabClass(tab === 'members')}>
            <Users className="h-3.5 w-3.5" />
            Members ({workspace.memberCount})
          </Tabs.Trigger>
          <Tabs.Trigger value="evidence" className={tabClass(tab === 'evidence')}>
            <FileText className="h-3.5 w-3.5" />
            Evidence ({workspaceEvidence.length})
          </Tabs.Trigger>
          <Tabs.Trigger value="workflows" className={tabClass(tab === 'workflows')}>
            <Bot className="h-3.5 w-3.5" />
            AI Workflows
          </Tabs.Trigger>
          <Tabs.Trigger value="activity" className={tabClass(tab === 'activity')}>
            <Activity className="h-3.5 w-3.5" />
            Discussions & Activity
          </Tabs.Trigger>
          {isAdmin ? (
            <Tabs.Trigger value="settings" className={tabClass(tab === 'settings')}>
              <Settings className="h-3.5 w-3.5" />
              Settings
            </Tabs.Trigger>
          ) : null}
        </Tabs.List>

        {/* Overview Tab */}
        <Tabs.Content value="overview" className="mt-6 space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Active problems"
              value={workspace.problemCount}
              icon={Lightbulb}
              tone="warn"
            />
            <StatCard
              label="Members"
              value={workspace.memberCount}
              icon={Users}
              tone="accent"
            />
            <StatCard
              label="Evidence collected"
              value={workspaceEvidence.length}
              icon={FileText}
              tone="ok"
            />
            <StatCard
              label="Solutions / Review"
              value={approvedSolutionsProblems.length}
              hint="0 active AI workflows"
              icon={Bot}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Problem progress</CardTitle>
                <CardDescription>
                  Real status counts inside this workspace.
                </CardDescription>
              </CardHeader>
              <CardContent className="h-56">
                {problems.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={progressData}
                      margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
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
                      <Bar
                        dataKey="count"
                        fill="var(--ui-accent)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyState
                    className="h-full py-6"
                    title="No problems yet"
                    description="Submit your first problem to start tracking progress."
                  />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Recent evidence</CardTitle>
                <CardDescription>
                  Latest files, URLs, and notes across problems.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {workspaceEvidence.length === 0 ? (
                  <EmptyState
                    className="py-6"
                    icon={FileText}
                    title="No evidence uploaded"
                    description="Open any problem to attach PDFs, CSVs, links, or research notes."
                  />
                ) : (
                  <ul className="divide-y divide-line">
                    {workspaceEvidence.slice(0, 5).map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <Link
                            to={`/workspaces/${workspaceId}/problems/${item.problemId}`}
                            className="truncate text-sm font-medium text-ink hover:text-accent"
                          >
                            {item.title}
                          </Link>
                          <p className="truncate text-xs text-muted">
                            {item.problemTitle}
                          </p>
                        </div>
                        <CredibilityBadge status={item.credibilityStatus} />
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Recent activity</CardTitle>
            </CardHeader>
            <CardContent>
              <ActivityFeed items={activity.slice(0, 8)} />
            </CardContent>
          </Card>
        </Tabs.Content>

        {/* Problems Tab */}
        <Tabs.Content value="problems" className="mt-6 space-y-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
              <Input
                type="search"
                placeholder="Search problems..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="pl-9"
              />
            </div>
            <Select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="w-40"
            >
              <option value="">All statuses</option>
              {Object.entries(PROBLEM_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            <Select
              value={priorityFilter}
              onChange={(event) => setPriorityFilter(event.target.value)}
              className="w-36"
            >
              <option value="">All priorities</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </Select>
          </div>

          {problems.length === 0 ? (
            <EmptyState
              icon={Lightbulb}
              title="No problems match your filter"
              description="Submit a structured real-world problem to begin research, evidence review, and AI analysis."
              action={
                canCreate ? (
                  <Button onClick={() => setProblemOpen(true)}>
                    <Plus className="h-4 w-4" />
                    Submit problem
                  </Button>
                ) : null
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-line bg-panel">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-line bg-surface-2/60 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3 font-medium">Problem</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Priority</th>
                    <th className="px-4 py-3 font-medium">Evidence</th>
                    <th className="px-4 py-3 font-medium">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {problems.map((p) => (
                    <tr key={p.id} className="transition hover:bg-surface-2/40">
                      <td className="px-4 py-3">
                        <Link
                          to={`/workspaces/${workspaceId}/problems/${p.id}`}
                          className="font-medium text-ink hover:text-accent"
                        >
                          {p.title}
                        </Link>
                        {p.summary ? (
                          <p className="mt-0.5 line-clamp-1 text-xs text-muted">
                            {p.summary}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <ProblemStatusBadge status={p.status} />
                      </td>
                      <td className="px-4 py-3">
                        <PriorityBadge priority={p.priority} />
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {p.evidenceCount} items · {p.commentCount} notes
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-muted">
                        {formatRelativeTime(p.updatedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Tabs.Content>

        {/* Members Tab */}
        <Tabs.Content value="members" className="mt-6 space-y-6">
          {isAdmin ||
          (workspace.settings?.allowMemberInvites && workspace.myRole === 'member') ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-accent" />
                  Invite a teammate
                </CardTitle>
                <CardDescription>
                  Sends a single-use hashed invitation link (logged to console in dev
                  mode).
                </CardDescription>
              </CardHeader>
              <CardContent>
                {inviteFeedback ? (
                  <div className="mb-4">
                    <AlertBanner tone={inviteFeedback.tone}>
                      {inviteFeedback.text}
                    </AlertBanner>
                  </div>
                ) : null}
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    setInviteFeedback(null);
                    inviteMutation.mutate({
                      email: inviteEmail.trim(),
                      role: inviteRole,
                    });
                  }}
                  className="flex flex-wrap items-end gap-3"
                >
                  <div className="min-w-60 flex-1">
                    <Field id="invite-email" label="Email address">
                      <Input
                        id="invite-email"
                        type="email"
                        required
                        placeholder="colleague@example.org"
                        value={inviteEmail}
                        onChange={(event) => setInviteEmail(event.target.value)}
                      />
                    </Field>
                  </div>
                  {isAdmin ? (
                    <div className="w-40">
                      <Field id="invite-role" label="Workspace role">
                        <Select
                          id="invite-role"
                          value={inviteRole}
                          onChange={(event) => setInviteRole(event.target.value)}
                        >
                          <option value="member">Member</option>
                          <option value="viewer">Viewer</option>
                          <option value="admin">Admin</option>
                        </Select>
                      </Field>
                    </div>
                  ) : null}
                  <Button type="submit" disabled={inviteMutation.isPending}>
                    {inviteMutation.isPending ? 'Sending...' : 'Send invite'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Members</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-line">
                {members.map((m) => {
                  const presence = onlineByUserId.get(m.userId);
                  const viewingProblem = presence?.problemId
                    ? problems.find((p) => p.id === presence.problemId)
                    : null;

                  return (
                    <li
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              presence ? 'bg-ok' : 'bg-line'
                            }`}
                            title={presence ? 'Online' : 'Offline'}
                          />
                          <p className="text-sm font-medium text-ink">
                            {m.user?.fullName || 'Member'}
                          </p>
                          <span className="font-mono text-[10px] uppercase text-muted">
                            {presence ? 'online' : 'offline'}
                          </span>
                          {viewingProblem ? (
                            <Link
                              to={`/workspaces/${workspaceId}/problems/${viewingProblem.id}`}
                              className="rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-accent hover:underline"
                            >
                              Viewing: {viewingProblem.title}
                            </Link>
                          ) : null}
                        </div>
                        <p className="font-mono text-xs text-muted">
                          {m.user?.email} · Joined {formatDate(m.joinedAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {isAdmin ? (
                          <Select
                            aria-label={`Role for ${m.user?.fullName}`}
                            value={m.role}
                            onChange={(event) =>
                              roleMutation.mutate({
                                memberId: m.id,
                                role: event.target.value,
                              })
                            }
                            className="h-8 w-28 text-xs"
                          >
                            <option value="admin">Admin</option>
                            <option value="member">Member</option>
                            <option value="viewer">Viewer</option>
                          </Select>
                        ) : (
                          <Badge>{m.role}</Badge>
                        )}
                        {isAdmin || m.userId === user?.id ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Remove member"
                            onClick={() => removeMemberMutation.mutate(m.id)}
                          >
                            <Trash2 className="h-4 w-4 text-muted hover:text-down" />
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>

          {isAdmin && invitations.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Pending invitations</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="divide-y divide-line">
                  {invitations.map((inv) => (
                    <li
                      key={inv.id}
                      className="flex items-center justify-between gap-3 py-2.5"
                    >
                      <div>
                        <p className="text-sm text-ink">{inv.email}</p>
                        <p className="font-mono text-[11px] text-muted">
                          {inv.role} · Expires {formatDate(inv.expiresAt)}
                        </p>
                      </div>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => revokeInviteMutation.mutate(inv.id)}
                      >
                        Revoke
                      </Button>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </Tabs.Content>

        {/* Evidence Tab */}
        <Tabs.Content value="evidence" className="mt-6">
          {workspaceEvidence.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No evidence items in this workspace"
              description="Open any problem and upload documents, links, or structured notes."
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {workspaceEvidence.map((item) => (
                <Card key={item.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-ink">{item.title}</p>
                      <Link
                        to={`/workspaces/${workspaceId}/problems/${item.problemId}`}
                        className="mt-0.5 block text-xs text-accent hover:underline"
                      >
                        {item.problemTitle}
                      </Link>
                    </div>
                    <CredibilityBadge status={item.credibilityStatus} />
                  </div>
                  {item.description ? (
                    <p className="mt-2 line-clamp-2 text-xs text-muted">
                      {item.description}
                    </p>
                  ) : null}
                </Card>
              ))}
            </div>
          )}
        </Tabs.Content>

        {/* AI Workflows Tab */}
        <Tabs.Content value="workflows" className="mt-6">
          <EmptyState
            icon={Bot}
            title="No AI workflows running"
            description="LangGraph persistence is connected to MongoDB. Automated multi-agent workflows for this workspace will appear here in the AI workflow phase."
            action={
              <Button variant="outline" asChild>
                <Link to="/agents">Inspect Agent Control Room</Link>
              </Button>
            }
          />
        </Tabs.Content>

        {/* Activity Tab */}
        <Tabs.Content value="activity" className="mt-6">
          <Card>
            <CardHeader>
              <CardTitle>Workspace activity log</CardTitle>
              <CardDescription>
                Real-time Socket.IO hints refresh this audited MongoDB feed automatically.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ActivityFeed items={activity} />
            </CardContent>
          </Card>
        </Tabs.Content>

        {/* Settings Tab */}
        {isAdmin ? (
          <Tabs.Content value="settings" className="mt-6 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Workspace settings</CardTitle>
              </CardHeader>
              <CardContent>
                {settingsFeedback ? (
                  <div className="mb-4">
                    <AlertBanner tone={settingsFeedback.tone}>
                      {settingsFeedback.text}
                    </AlertBanner>
                  </div>
                ) : null}
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    setSettingsFeedback(null);
                    updateSettingsMutation.mutate({
                      name: wsName.trim(),
                      description: wsDescription.trim(),
                      domain: wsDomain,
                      settings: { allowMemberInvites: wsAllowMemberInvites },
                    });
                  }}
                  className="space-y-4 max-w-xl"
                >
                  <Field id="ws-edit-name" label="Workspace name">
                    <Input
                      id="ws-edit-name"
                      value={wsName}
                      onChange={(event) => setWsName(event.target.value)}
                    />
                  </Field>
                  <Field id="ws-edit-desc" label="Description">
                    <Textarea
                      id="ws-edit-desc"
                      value={wsDescription}
                      onChange={(event) => setWsDescription(event.target.value)}
                    />
                  </Field>
                  <Field id="ws-edit-domain" label="Domain">
                    <Select
                      id="ws-edit-domain"
                      value={wsDomain}
                      onChange={(event) => setWsDomain(event.target.value)}
                    >
                      {Object.entries(DOMAIN_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <label className="flex items-center gap-2.5 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={wsAllowMemberInvites}
                      onChange={(event) => setWsAllowMemberInvites(event.target.checked)}
                      className="h-4 w-4 accent-accent"
                    />
                    Allow workspace members to invite collaborators
                  </label>
                  <Button type="submit" disabled={updateSettingsMutation.isPending}>
                    {updateSettingsMutation.isPending ? 'Saving...' : 'Save changes'}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="border-down/30">
              <CardHeader>
                <CardTitle className="text-down">Archive workspace</CardTitle>
                <CardDescription>
                  Archiving removes this workspace from active lists while preserving
                  history in MongoDB.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  variant="destructive"
                  disabled={archiveMutation.isPending}
                  onClick={() => archiveMutation.mutate()}
                >
                  Archive workspace
                </Button>
              </CardContent>
            </Card>
          </Tabs.Content>
        ) : null}
      </Tabs.Root>

      <CreateProblemDialog
        open={problemOpen}
        onOpenChange={setProblemOpen}
        workspaceId={workspaceId}
        onCreated={(p) => navigate(`/workspaces/${workspaceId}/problems/${p.id}`)}
      />
    </motion.main>
  );
}
