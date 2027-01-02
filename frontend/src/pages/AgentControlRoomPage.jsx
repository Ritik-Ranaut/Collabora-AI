import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import {
  Activity,
  Bot,
  Cpu,
  Database,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { getSystemHealth } from '../api/client.js';
import {
  cancelWorkflow,
  fetchWorkflow,
  fetchWorkflowEvents,
  fetchWorkflowTopology,
  fetchWorkflows,
  pauseWorkflow,
  resumeWorkflow,
  retryWorkflow,
  startWorkflow,
} from '../api/workflows.js';
import { fetchWorkspaceProblems, fetchWorkspaces } from '../api/workspaces.js';
import { AgentDetailDrawer } from '../components/agents/AgentDetailDrawer.jsx';
import { AgentOverviewTable } from '../components/agents/AgentOverviewTable.jsx';
import { ApprovalPanel } from '../components/agents/ApprovalPanel.jsx';
import { LiveActivityFeed } from '../components/agents/LiveActivityFeed.jsx';
import { StartWorkflowDialog } from '../components/agents/StartWorkflowDialog.jsx';
import { WorkflowGraphCanvas } from '../components/agents/WorkflowGraphCanvas.jsx';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  StatCard,
} from '../components/ui/primitives.jsx';
import { useWorkflowRealtime } from '../realtime/socket.js';

function statusTone(status) {
  if (status === 'completed') return 'ok';
  if (status === 'running') return 'accent';
  if (status === 'awaiting_approval' || status === 'paused') return 'warn';
  if (status === 'failed' || status === 'cancelled' || status === 'rejected') {
    return 'danger';
  }
  return 'default';
}

export function AgentControlRoomPage() {
  const queryClient = useQueryClient();
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState('');
  const [selectedWorkflowId, setSelectedWorkflowId] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [startOpen, setStartOpen] = useState(false);
  const [actionError, setActionError] = useState('');

  const healthQuery = useQuery({
    queryKey: ['system', 'health'],
    queryFn: ({ signal }) => getSystemHealth(signal),
    refetchInterval: 15000,
  });

  const workspacesQuery = useQuery({
    queryKey: ['workspaces', 'mine'],
    queryFn: ({ signal }) => fetchWorkspaces({ scope: 'mine' }, signal),
  });

  const workspaces = useMemo(() => workspacesQuery.data || [], [workspacesQuery.data]);
  const activeWorkspaceId = selectedWorkspaceId || workspaces[0]?.id || '';

  const topologyQuery = useQuery({
    queryKey: ['workflow-topology', activeWorkspaceId],
    queryFn: ({ signal }) => fetchWorkflowTopology(activeWorkspaceId, signal),
    enabled: Boolean(activeWorkspaceId),
  });

  const problemsQuery = useQuery({
    queryKey: ['workspace', activeWorkspaceId, 'problems', 'all'],
    queryFn: ({ signal }) =>
      fetchWorkspaceProblems(activeWorkspaceId, { limit: 50 }, signal),
    enabled: Boolean(activeWorkspaceId),
  });

  const workflowsQuery = useQuery({
    queryKey: ['workflows', activeWorkspaceId],
    queryFn: ({ signal }) => fetchWorkflows(activeWorkspaceId, {}, signal),
    enabled: Boolean(activeWorkspaceId),
  });

  const workflows = useMemo(() => workflowsQuery.data || [], [workflowsQuery.data]);
  const activeWorkflowId =
    selectedWorkflowId && workflows.some((w) => w.id === selectedWorkflowId)
      ? selectedWorkflowId
      : workflows[0]?.id || '';

  const workflowDetailQuery = useQuery({
    queryKey: ['workflow', activeWorkspaceId, activeWorkflowId],
    queryFn: ({ signal }) => fetchWorkflow(activeWorkspaceId, activeWorkflowId, signal),
    enabled: Boolean(activeWorkspaceId && activeWorkflowId),
  });

  const eventsQuery = useQuery({
    queryKey: ['workflow', activeWorkspaceId, activeWorkflowId, 'events'],
    queryFn: ({ signal }) =>
      fetchWorkflowEvents(activeWorkspaceId, activeWorkflowId, { afterSeq: 0 }, signal),
    enabled: Boolean(activeWorkspaceId && activeWorkflowId),
  });

  const realtime = useWorkflowRealtime(activeWorkspaceId, activeWorkflowId);

  const activeWorkflow = workflowDetailQuery.data || null;
  const effectiveTopology =
    activeWorkflow?.topology?.nodes?.length > 0
      ? activeWorkflow.topology
      : topologyQuery.data || { nodes: [], edges: [] };

  // Merge durable REST events with live Socket.IO + replayed events (deduped by eventId).
  const mergedEvents = useMemo(() => {
    const map = new Map();
    for (const evt of eventsQuery.data || []) {
      map.set(evt.eventId, evt);
    }
    for (const evt of realtime.events || []) {
      map.set(evt.eventId, evt);
    }
    return Array.from(map.values()).sort((a, b) => (a.seq || 0) - (b.seq || 0));
  }, [eventsQuery.data, realtime.events]);

  useEffect(() => {
    setActionError('');
  }, [activeWorkspaceId, activeWorkflowId]);

  const invalidate = (workflowId = activeWorkflowId) => {
    queryClient.invalidateQueries({ queryKey: ['workflows', activeWorkspaceId] });
    if (workflowId) {
      queryClient.invalidateQueries({
        queryKey: ['workflow', activeWorkspaceId, workflowId],
      });
      queryClient.invalidateQueries({
        queryKey: ['workflow', activeWorkspaceId, workflowId, 'events'],
      });
    }
  };

  const startMutation = useMutation({
    mutationFn: (payload) => startWorkflow(activeWorkspaceId, payload),
    onSuccess: (created) => {
      setStartOpen(false);
      setActionError('');
      setSelectedWorkflowId(created.id);
      setSelectedNodeId('orchestrator_init');
      invalidate(created.id);
    },
    onError: (err) => setActionError(err.message || 'Could not start workflow'),
  });

  const pauseMutation = useMutation({
    mutationFn: () => pauseWorkflow(activeWorkspaceId, activeWorkflowId),
    onSuccess: () => {
      setActionError('');
      invalidate();
    },
    onError: (err) => setActionError(err.message || 'Could not pause workflow'),
  });

  const resumeMutation = useMutation({
    mutationFn: (payload) => resumeWorkflow(activeWorkspaceId, activeWorkflowId, payload),
    onSuccess: () => {
      setActionError('');
      invalidate();
    },
    onError: (err) => setActionError(err.message || 'Could not resume workflow'),
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelWorkflow(activeWorkspaceId, activeWorkflowId),
    onSuccess: () => {
      setActionError('');
      invalidate();
    },
    onError: (err) => setActionError(err.message || 'Could not cancel workflow'),
  });

  const retryMutation = useMutation({
    mutationFn: () => retryWorkflow(activeWorkspaceId, activeWorkflowId),
    onSuccess: () => {
      setActionError('');
      invalidate();
    },
    onError: (err) => setActionError(err.message || 'Could not retry workflow'),
  });

  const checks = healthQuery.data?.health?.checks;
  const aiStatus = checks?.aiService?.status || 'checking';
  const mongoStatus = checks?.mongodb?.status || 'checking';
  const wfStatus = activeWorkflow?.status;
  const activeCount = workflows.filter((w) =>
    ['running', 'awaiting_approval', 'paused'].includes(w.status),
  ).length;

  const canPause = ['running', 'awaiting_approval'].includes(wfStatus);
  const canResume = ['paused', 'awaiting_approval'].includes(wfStatus);
  const canCancel = ['queued', 'running', 'paused', 'awaiting_approval'].includes(
    wfStatus,
  );
  const canRetry = ['failed', 'cancelled'].includes(wfStatus);

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      <PageHeader
        eyebrow="Multi-Agent Operations"
        title="Agent Control Room"
        description="Monitor live LangGraph execution, inspect agent reasoning and verified evidence, and approve high-impact decisions in real time."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={realtime.connected ? 'ok' : 'default'}>
              {realtime.connected ? (
                <span className="inline-flex items-center gap-1">
                  <Wifi className="h-3 w-3" /> Live
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <WifiOff className="h-3 w-3" /> Syncing
                </span>
              )}
            </Badge>
            <Badge tone={aiStatus === 'up' ? 'ok' : 'warn'}>AI: {aiStatus}</Badge>
            <Button
              size="sm"
              disabled={!activeWorkspaceId}
              onClick={() => setStartOpen(true)}
            >
              <Play className="h-3.5 w-3.5" />
              Start Workflow
            </Button>
          </div>
        }
      />

      {/* Workspace & workflow run selectors + live controls */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-[180px]">
              <label className="block text-[10px] uppercase tracking-wide text-muted">
                Workspace
              </label>
              <select
                value={activeWorkspaceId}
                onChange={(e) => {
                  setSelectedWorkspaceId(e.target.value);
                  setSelectedWorkflowId('');
                  setSelectedNodeId(null);
                }}
                className="mt-0.5 w-full rounded-lg border border-line bg-paper px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
              >
                {workspaces.length === 0 && <option value="">No workspaces</option>}
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-[240px]">
              <label className="block text-[10px] uppercase tracking-wide text-muted">
                Workflow Run
              </label>
              <select
                value={activeWorkflowId}
                onChange={(e) => {
                  setSelectedWorkflowId(e.target.value);
                  setSelectedNodeId(null);
                }}
                className="mt-0.5 w-full rounded-lg border border-line bg-paper px-2.5 py-1.5 text-xs text-ink outline-none focus:border-accent"
              >
                {workflows.length === 0 && <option value="">No runs yet</option>}
                {workflows.map((wf) => (
                  <option key={wf.id} value={wf.id}>
                    {wf.title} ({wf.status.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {activeWorkflow && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={statusTone(wfStatus)}>
                {wfStatus.replace('_', ' ')} · {activeWorkflow.progress || 0}%
              </Badge>
              <Button
                size="sm"
                variant="outline"
                disabled={!canPause || pauseMutation.isPending}
                onClick={() => pauseMutation.mutate()}
              >
                <Pause className="h-3.5 w-3.5" /> Pause
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!canResume || resumeMutation.isPending}
                onClick={() => resumeMutation.mutate({ decision: 'approved' })}
              >
                <Play className="h-3.5 w-3.5" /> Resume
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!canRetry || retryMutation.isPending}
                onClick={() => retryMutation.mutate()}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Retry
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={!canCancel || cancelMutation.isPending}
                onClick={() => cancelMutation.mutate()}
              >
                <Square className="h-3.5 w-3.5" /> Cancel
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => invalidate()}
                aria-label="Refresh workflow"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {actionError && (
        <div className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-2.5 text-xs text-danger">
          {actionError}
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="AI workflow runtime"
          value={aiStatus.toUpperCase()}
          hint={
            typeof checks?.aiService?.latencyMs === 'number'
              ? `${checks.aiService.latencyMs} ms latency`
              : 'FastAPI LangGraph'
          }
          icon={Cpu}
          tone={aiStatus === 'up' ? 'ok' : 'warn'}
        />
        <StatCard
          label="Checkpoint store"
          value={mongoStatus === 'up' ? 'READY' : mongoStatus.toUpperCase()}
          hint="MongoDB durable state"
          icon={Database}
          tone={mongoStatus === 'up' ? 'accent' : 'warn'}
        />
        <StatCard
          label="Active runs"
          value={activeCount}
          hint={`${workflows.length} total in workspace`}
          icon={Bot}
        />
        <StatCard
          label="Events recorded"
          value={mergedEvents.length}
          hint={
            activeWorkflow
              ? `seq #${activeWorkflow.lastSeq || 0} · replay ready`
              : 'No run selected'
          }
          icon={Activity}
        />
      </section>

      {activeWorkflow?.status === 'awaiting_approval' && (
        <ApprovalPanel
          workflow={activeWorkflow}
          isSubmitting={resumeMutation.isPending}
          onDecision={(payload) => resumeMutation.mutate(payload)}
        />
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Live LangGraph Execution</CardTitle>
                <CardDescription>
                  Click any node to inspect inputs, outputs, verified evidence, errors,
                  and execution history.
                </CardDescription>
              </div>
              {activeWorkflow?.researchIteration > 0 && (
                <Badge tone="accent">
                  Research Loop #{activeWorkflow.researchIteration}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <WorkflowGraphCanvas
              topology={effectiveTopology}
              nodeStates={activeWorkflow?.nodeStates || {}}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Live Activity Feed</CardTitle>
            <CardDescription>
              Sequenced events persisted in MongoDB with reconnect replay.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <LiveActivityFeed
              events={mergedEvents}
              replayedCount={realtime.replayedCount}
              onSelectNode={setSelectedNodeId}
            />
          </CardContent>
        </Card>
      </div>

      {activeWorkflow && selectedNodeId && (
        <AgentDetailDrawer
          workflow={activeWorkflow}
          nodeId={selectedNodeId}
          onClose={() => setSelectedNodeId(null)}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Agent Overview</CardTitle>
          <CardDescription>
            Status, progress, duration, and last activity for every node in the active
            workflow.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {effectiveTopology?.nodes?.length > 0 ? (
            <AgentOverviewTable
              topology={effectiveTopology}
              nodeStates={activeWorkflow?.nodeStates || {}}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
            />
          ) : (
            <EmptyState
              icon={Bot}
              title="No topology loaded"
              description="Select a workspace or verify the AI service connection."
            />
          )}
        </CardContent>
      </Card>

      {!activeWorkflow && workflows.length === 0 && (
        <EmptyState
          icon={Bot}
          title="No workflow runs yet"
          description="Click Start Workflow above to launch the coordinated 6-agent LangGraph system on a real problem in this workspace."
        />
      )}

      <StartWorkflowDialog
        open={startOpen}
        problems={problemsQuery.data?.problems || []}
        isPending={startMutation.isPending}
        onClose={() => setStartOpen(false)}
        onStart={(payload) => startMutation.mutate(payload)}
      />
    </motion.main>
  );
}
