import { useQuery } from '@tanstack/react-query';
import { Background, Controls, ReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { motion } from 'framer-motion';
import { Bot, Cpu, Database, Server } from 'lucide-react';
import { getSystemHealth } from '../api/client.js';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  StatCard,
} from '../components/ui/primitives.jsx';

const AGENT_NODES = [
  {
    id: 'intake',
    position: { x: 20, y: 120 },
    data: { label: 'Problem Framing Agent' },
    style: {
      background: 'var(--ui-surface)',
      color: 'var(--ui-ink)',
      border: '1px solid var(--ui-border)',
      borderRadius: 10,
      padding: 12,
      fontSize: 12,
      fontWeight: 500,
    },
  },
  {
    id: 'research',
    position: { x: 250, y: 40 },
    data: { label: 'Evidence Retrieval Agent' },
    style: {
      background: 'var(--ui-surface)',
      color: 'var(--ui-ink)',
      border: '1px solid var(--ui-accent)',
      borderRadius: 10,
      padding: 12,
      fontSize: 12,
      fontWeight: 500,
    },
  },
  {
    id: 'analysis',
    position: { x: 250, y: 200 },
    data: { label: 'Constraint & Risk Agent' },
    style: {
      background: 'var(--ui-surface)',
      color: 'var(--ui-ink)',
      border: '1px solid var(--ui-border)',
      borderRadius: 10,
      padding: 12,
      fontSize: 12,
      fontWeight: 500,
    },
  },
  {
    id: 'synthesis',
    position: { x: 500, y: 120 },
    data: { label: 'Solution Synthesis Agent' },
    style: {
      background: 'var(--ui-surface)',
      color: 'var(--ui-ink)',
      border: '1px solid var(--ui-accent)',
      borderRadius: 10,
      padding: 12,
      fontSize: 12,
      fontWeight: 500,
    },
  },
  {
    id: 'human',
    position: { x: 740, y: 120 },
    data: { label: 'Human Approval Gate' },
    style: {
      background: 'var(--ui-surface)',
      color: 'var(--ui-ink)',
      border: '1px solid var(--ui-ok)',
      borderRadius: 10,
      padding: 12,
      fontSize: 12,
      fontWeight: 500,
    },
  },
];

const AGENT_EDGES = [
  { id: 'a1', source: 'intake', target: 'research', animated: true },
  { id: 'a2', source: 'intake', target: 'analysis', animated: true },
  { id: 'a3', source: 'research', target: 'synthesis' },
  { id: 'a4', source: 'analysis', target: 'synthesis' },
  { id: 'a5', source: 'synthesis', target: 'human' },
];

export function AgentControlRoomPage() {
  const healthQuery = useQuery({
    queryKey: ['system', 'health'],
    queryFn: ({ signal }) => getSystemHealth(signal),
    refetchInterval: 15000,
  });

  const checks = healthQuery.data?.health?.checks;
  const aiStatus = checks?.aiService?.status || 'checking';
  const queueStatus = checks?.queue?.status || 'checking';
  const mongoStatus = checks?.mongodb?.status || 'checking';

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="mx-auto max-w-7xl space-y-6 px-4 py-6 lg:px-8"
    >
      <PageHeader
        eyebrow="AI Runtime"
        title="Agent Control Room"
        description="Monitor the FastAPI + LangGraph runtime, checkpoint persistence, and orchestrated multi-agent topology."
        actions={
          <Badge tone={aiStatus === 'up' ? 'ok' : 'warn'}>AI Service: {aiStatus}</Badge>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="AI workflow runtime"
          value={aiStatus.toUpperCase()}
          hint={
            typeof checks?.aiService?.latencyMs === 'number'
              ? `${checks.aiService.latencyMs} ms probe latency`
              : 'FastAPI internal health'
          }
          icon={Cpu}
          tone={aiStatus === 'up' ? 'ok' : 'warn'}
        />
        <StatCard
          label="Checkpoint store"
          value={mongoStatus === 'up' ? 'READY' : mongoStatus.toUpperCase()}
          hint="MongoDB LangGraph persistence"
          icon={Database}
          tone={mongoStatus === 'up' ? 'accent' : 'warn'}
        />
        <StatCard
          label="BullMQ job queue"
          value={queueStatus.toUpperCase()}
          hint={checks?.queue?.worker || 'worker not registered'}
          icon={Server}
        />
        <StatCard
          label="Active workflow runs"
          value={0}
          hint="No AI runs executed yet"
          icon={Bot}
        />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Orchestration topology blueprint</CardTitle>
          <CardDescription>
            Reference LangGraph execution graph for free/local or free-tier LLM providers
            (pluggable; zero paid keys required by default).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-[340px] overflow-hidden rounded-lg border border-line bg-paper/60">
            <ReactFlow nodes={AGENT_NODES} edges={AGENT_EDGES} fitView>
              <Background gap={18} size={1} />
              <Controls />
            </ReactFlow>
          </div>
        </CardContent>
      </Card>

      <EmptyState
        icon={Bot}
        title="No workflow runs recorded yet"
        description="Once the AI workflow engine phase connects free/open-source model providers to this LangGraph runtime, live runs, checkpoints, and human-in-the-loop pause/resume controls will appear here."
      />
    </motion.main>
  );
}
