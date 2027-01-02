import { useMemo } from 'react';
import { Background, Controls, MarkerType, MiniMap, ReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { WorkflowNodeCard } from './WorkflowNodeCard.jsx';

const NODE_TYPES = { workflowNode: WorkflowNodeCard };

function edgeStroke(sourceStatus, conditional) {
  if (sourceStatus === 'failed') return 'var(--ui-danger)';
  if (sourceStatus === 'running') return 'var(--ui-accent)';
  if (sourceStatus === 'completed') return 'var(--ui-ok)';
  if (conditional) return 'var(--ui-warn)';
  return 'var(--ui-border)';
}

export function WorkflowGraphCanvas({
  topology,
  nodeStates = {},
  selectedNodeId = null,
  onSelectNode,
}) {
  const nodes = useMemo(() => {
    const rawNodes = topology?.nodes || [];
    return rawNodes.map((node) => {
      const state = nodeStates[node.id] || {};
      return {
        id: node.id,
        type: 'workflowNode',
        position: node.position || { x: 0, y: 0 },
        selected: node.id === selectedNodeId,
        data: {
          label: node.label,
          role: node.role,
          kind: node.kind,
          agentId: node.agent_id,
          status: state.status || 'waiting',
          durationMs: state.durationMs || 0,
          attempts: state.attempts || 0,
        },
      };
    });
  }, [topology, nodeStates, selectedNodeId]);

  const edges = useMemo(() => {
    const rawEdges = topology?.edges || [];
    return rawEdges.map((edge) => {
      const sourceStatus = nodeStates[edge.source]?.status || 'waiting';
      const targetStatus = nodeStates[edge.target]?.status || 'waiting';
      const active =
        sourceStatus === 'running' ||
        targetStatus === 'running' ||
        (edge.parallel && sourceStatus === 'completed' && targetStatus !== 'completed');

      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label || undefined,
        animated: active,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: edgeStroke(sourceStatus, edge.conditional),
        },
        style: {
          stroke: edgeStroke(sourceStatus, edge.conditional),
          strokeWidth: active ? 2.2 : 1.5,
          strokeDasharray: edge.conditional ? '5 4' : undefined,
        },
        labelStyle: {
          fill: 'var(--ui-muted)',
          fontSize: 10,
          fontWeight: 500,
        },
        labelBgStyle: {
          fill: 'var(--ui-surface)',
          fillOpacity: 0.9,
        },
      };
    });
  }, [topology, nodeStates]);

  return (
    <div className="h-[420px] w-full overflow-hidden rounded-xl border border-line bg-paper/70">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodeClick={(_, node) => onSelectNode?.(node.id)}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.35}
        maxZoom={1.6}
      >
        <Background gap={20} size={1} />
        <Controls />
        <MiniMap
          zoomable
          pannable
          nodeColor={(n) => {
            const st = n.data?.status;
            if (st === 'running') return '#6366f1';
            if (st === 'completed') return '#16a34a';
            if (st === 'failed') return '#dc2626';
            if (st === 'awaiting_approval') return '#d97706';
            return '#94a3b8';
          }}
        />
      </ReactFlow>
    </div>
  );
}
