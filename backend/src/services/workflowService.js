import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { ROLES } from '../constants/roles.js';
import { WORKSPACE_ROLES } from '../constants/workspace.js';
import { AppError } from '../http/appError.js';
import {
  getWorkflowTopologyFromAi,
  streamResumeWorkflowWithAi,
  streamWorkflowWithAi,
} from '../integrations/aiService.js';
import { logger } from '../lib/logger.js';
import { Evidence } from '../models/Evidence.js';
import { Problem } from '../models/Problem.js';
import { WorkflowEvent } from '../models/WorkflowEvent.js';
import { WorkflowRun } from '../models/WorkflowRun.js';
import { emitWorkflowEvent, emitWorkflowUpdated } from '../realtime/io.js';

const activeControllers = new Map();

const ORDERED_NODES = [
  'orchestrator_init',
  'problem_analyst',
  'task_decomposition',
  'research_agent',
  'data_analyst',
  'findings_aggregation',
  'critical_reviewer',
  'solution_planner',
  'human_approval',
  'orchestrator_finalize',
];

const DEFAULT_TOPOLOGY = {
  nodes: [
    {
      id: 'orchestrator_init',
      agent_id: 'master_orchestrator',
      label: 'Master Orchestrator',
      role: 'Workflow Intake',
      description: 'Validates workspace authorization and initializes shared state.',
      kind: 'orchestrator',
      position: { x: 20, y: 170 },
    },
    {
      id: 'problem_analyst',
      agent_id: 'problem_analyst',
      label: 'Problem Analyst',
      role: 'Root Cause & Framing',
      description: 'Identifies root causes, objectives, constraints, and subtasks.',
      kind: 'agent',
      position: { x: 240, y: 170 },
    },
    {
      id: 'task_decomposition',
      agent_id: 'master_orchestrator',
      label: 'Task Decomposition',
      role: 'Parallel Dispatcher',
      description: 'Splits work into parallel Research Agent and Data Analyst branches.',
      kind: 'orchestrator',
      position: { x: 460, y: 170 },
    },
    {
      id: 'research_agent',
      agent_id: 'research_agent',
      label: 'Research Agent',
      role: 'RAG Evidence Specialist',
      description: 'Searches authorized workspace documents and verifies citations.',
      kind: 'agent',
      position: { x: 690, y: 60 },
    },
    {
      id: 'data_analyst',
      agent_id: 'data_analyst',
      label: 'Data Analyst',
      role: 'Quantitative Specialist',
      description: 'Computes deterministic metrics, trends, and anomalies from CSV.',
      kind: 'agent',
      position: { x: 690, y: 280 },
    },
    {
      id: 'findings_aggregation',
      agent_id: 'master_orchestrator',
      label: 'Findings Aggregation',
      role: 'Parallel Join',
      description: 'Combines parallel research evidence and quantitative findings.',
      kind: 'orchestrator',
      position: { x: 920, y: 170 },
    },
    {
      id: 'critical_reviewer',
      agent_id: 'critical_reviewer',
      label: 'Critical Reviewer',
      role: 'Quality & Risk Audit',
      description: 'Challenges assumptions, identifies risks, and requests research.',
      kind: 'agent',
      position: { x: 1140, y: 170 },
    },
    {
      id: 'solution_planner',
      agent_id: 'solution_planner',
      label: 'Solution Planner',
      role: 'Options & Trade-offs',
      description: 'Generates comparative solutions with cost, risk, and feasibility.',
      kind: 'agent',
      position: { x: 1360, y: 170 },
    },
    {
      id: 'human_approval',
      agent_id: 'master_orchestrator',
      label: 'Human Approval Gate',
      role: 'Mandatory Checkpoint',
      description: 'Pauses via LangGraph interrupt() for human approval.',
      kind: 'gate',
      position: { x: 1580, y: 170 },
    },
    {
      id: 'orchestrator_finalize',
      agent_id: 'master_orchestrator',
      label: 'Finalize Result',
      role: 'Outcome Summary',
      description: 'Records final decision, token totals, and blocks auto-execution.',
      kind: 'orchestrator',
      position: { x: 1800, y: 170 },
    },
  ],
  edges: [
    {
      id: 'e-init-pa',
      source: 'orchestrator_init',
      target: 'problem_analyst',
      conditional: false,
      parallel: false,
    },
    {
      id: 'e-pa-td',
      source: 'problem_analyst',
      target: 'task_decomposition',
      conditional: false,
      parallel: false,
    },
    {
      id: 'e-td-ra',
      source: 'task_decomposition',
      target: 'research_agent',
      conditional: false,
      parallel: true,
      label: 'Parallel',
    },
    {
      id: 'e-td-da',
      source: 'task_decomposition',
      target: 'data_analyst',
      conditional: false,
      parallel: true,
      label: 'Parallel',
    },
    {
      id: 'e-ra-agg',
      source: 'research_agent',
      target: 'findings_aggregation',
      conditional: false,
      parallel: false,
    },
    {
      id: 'e-da-agg',
      source: 'data_analyst',
      target: 'findings_aggregation',
      conditional: false,
      parallel: false,
    },
    {
      id: 'e-agg-cr',
      source: 'findings_aggregation',
      target: 'critical_reviewer',
      conditional: false,
      parallel: false,
    },
    {
      id: 'e-cr-ra',
      source: 'critical_reviewer',
      target: 'research_agent',
      conditional: true,
      parallel: false,
      label: 'More research',
    },
    {
      id: 'e-cr-sp',
      source: 'critical_reviewer',
      target: 'solution_planner',
      conditional: true,
      parallel: false,
      label: 'Approved',
    },
    {
      id: 'e-sp-ha',
      source: 'solution_planner',
      target: 'human_approval',
      conditional: false,
      parallel: false,
    },
    {
      id: 'e-ha-sp',
      source: 'human_approval',
      target: 'solution_planner',
      conditional: true,
      parallel: false,
      label: 'Revise',
    },
    {
      id: 'e-ha-fin',
      source: 'human_approval',
      target: 'orchestrator_finalize',
      conditional: true,
      parallel: false,
      label: 'Decided',
    },
  ],
};

function buildInitialNodeStates(topology) {
  const nodes = topology?.nodes?.length ? topology.nodes : DEFAULT_TOPOLOGY.nodes;
  const states = {};
  for (const node of nodes) {
    states[node.id] = {
      nodeId: node.id,
      agentId: node.agent_id || node.id,
      label: node.label,
      role: node.role,
      description: node.description || '',
      status: 'waiting',
      progress: 0,
      startedAt: null,
      completedAt: null,
      durationMs: 0,
      attempts: 0,
      summary: null,
      error: null,
      output: null,
      usage: null,
      lastActivityAt: null,
    };
  }
  return states;
}

function computeProgress(nodeStates, status) {
  if (status === 'completed' || status === 'rejected') return 100;
  const keys = Object.keys(nodeStates || {});
  if (!keys.length) return 0;
  let done = 0;
  for (const key of keys) {
    const st = nodeStates[key]?.status;
    if (st === 'completed' || st === 'skipped') done += 1;
    else if (st === 'running') done += 0.4;
    else if (st === 'awaiting_approval') done += 0.85;
  }
  return Math.min(99, Math.round((done / keys.length) * 100));
}

export function serializeWorkflowRun(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: String(obj._id),
    workspaceId: String(obj.workspaceId),
    problemId: String(obj.problemId),
    threadId: obj.threadId,
    createdBy: obj.createdBy ? String(obj.createdBy) : null,
    title: obj.title,
    status: obj.status,
    provider: obj.provider || null,
    model: obj.model || null,
    maxResearchIterations: obj.maxResearchIterations,
    maxRevisions: obj.maxRevisions,
    currentNode: obj.currentNode || null,
    progress: obj.progress || 0,
    topology: obj.topology || DEFAULT_TOPOLOGY,
    nodeStates: obj.nodeStates || {},
    problemSnapshot: obj.problemSnapshot || null,
    csvFilename: obj.csvFilename || null,
    problemAnalysis: obj.problemAnalysis || null,
    researchFindings: obj.researchFindings || null,
    evidenceRefs: obj.evidenceRefs || [],
    dataAnalysis: obj.dataAnalysis || null,
    aggregatedFindings: obj.aggregatedFindings || null,
    assumptions: obj.assumptions || [],
    reviewerFeedback: obj.reviewerFeedback || null,
    risks: obj.risks || [],
    proposedSolutions: obj.proposedSolutions || null,
    approval: obj.approval || { status: 'pending' },
    pendingApproval: obj.pendingApproval || null,
    finalResult: obj.finalResult || null,
    executionHistory: obj.executionHistory || [],
    errors: obj.errors || [],
    researchIteration: obj.researchIteration || 0,
    revisionIteration: obj.revisionIteration || 0,
    retryCount: obj.retryCount || 0,
    lastSeq: obj.lastSeq || 0,
    pauseRequested: Boolean(obj.pauseRequested),
    cancelRequested: Boolean(obj.cancelRequested),
    startedAt: obj.startedAt || null,
    pausedAt: obj.pausedAt || null,
    cancelledAt: obj.cancelledAt || null,
    completedAt: obj.completedAt || null,
    lastActivityAt: obj.lastActivityAt || obj.updatedAt || null,
    createdAt: obj.createdAt || null,
    updatedAt: obj.updatedAt || null,
  };
}

export function serializeWorkflowEvent(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  return {
    eventId: obj.eventId,
    seq: obj.seq,
    workspaceId: String(obj.workspaceId),
    problemId: String(obj.problemId),
    workflowId: String(obj.workflowId),
    agentId: obj.agentId || null,
    eventType: obj.eventType,
    timestamp: obj.timestamp
      ? new Date(obj.timestamp).toISOString()
      : new Date().toISOString(),
    payload: obj.payload || {},
  };
}

function assertWorkflowControlPermission(workflow, user, workspaceRole) {
  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  const isOwner = String(workflow.createdBy) === String(user._id);
  const isAdmin =
    user.role === ROLES.PLATFORM_ADMIN || workspaceRole === WORKSPACE_ROLES.ADMIN;
  if (!isOwner && !isAdmin) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the workflow owner or a workspace admin can control this workflow',
    );
  }
}

export async function fetchWorkflowTopology(requestId) {
  try {
    return await getWorkflowTopologyFromAi(requestId);
  } catch (error) {
    logger.warn('Falling back to reference workflow topology', {
      message: error.message,
    });
    return { ...DEFAULT_TOPOLOGY, source: 'fallback' };
  }
}

export async function recordWorkflowEvent(workflowId, rawEvent) {
  const workflow = await WorkflowRun.findByIdAndUpdate(
    workflowId,
    { $inc: { lastSeq: 1 }, $set: { lastActivityAt: new Date() } },
    { new: true },
  );
  if (!workflow) return null;

  const eventType = rawEvent.event_type || rawEvent.eventType || 'node.completed';
  const eventId = rawEvent.event_id || rawEvent.eventId || `evt-${crypto.randomUUID()}`;
  const agentId = rawEvent.agent_id ?? rawEvent.agentId ?? null;
  const timestamp = rawEvent.timestamp ? new Date(rawEvent.timestamp) : new Date();
  const payload = rawEvent.payload || {};
  const nodeId = payload.node_id || payload.nodeId || null;

  const created = await WorkflowEvent.create({
    eventId,
    seq: workflow.lastSeq,
    workspaceId: workflow.workspaceId,
    problemId: workflow.problemId,
    workflowId: workflow._id,
    agentId,
    eventType,
    timestamp,
    payload,
  });

  // Synchronize nodeStates & workflow status durably in MongoDB.
  const nodeStates = { ...(workflow.nodeStates || {}) };
  const updates = {};

  if (nodeId && nodeStates[nodeId]) {
    const prev = nodeStates[nodeId];
    const nextNodeState = {
      ...prev,
      lastActivityAt: timestamp.toISOString(),
    };

    if (eventType === 'agent.started') {
      nextNodeState.status = 'running';
      nextNodeState.progress = 35;
      nextNodeState.startedAt = prev.startedAt || timestamp.toISOString();
      nextNodeState.error = null;
      updates.currentNode = nodeId;
    } else if (eventType === 'agent.failed') {
      nextNodeState.status = 'failed';
      nextNodeState.progress = 100;
      nextNodeState.completedAt = timestamp.toISOString();
      nextNodeState.durationMs = payload.duration_ms ?? prev.durationMs;
      nextNodeState.attempts = payload.attempts ?? prev.attempts;
      nextNodeState.error = payload.error || 'Agent execution failed';
    } else if (eventType === 'approval.requested') {
      nextNodeState.status = 'awaiting_approval';
      nextNodeState.progress = 85;
      updates.currentNode = nodeId;
      updates.status = 'awaiting_approval';
      updates.pendingApproval = payload.approval_prompt || null;
    } else if (
      eventType === 'node.completed' ||
      eventType === 'task.assigned' ||
      eventType === 'research.completed' ||
      eventType === 'reviewer.feedback' ||
      eventType === 'workflow.completed'
    ) {
      nextNodeState.status = payload.status === 'skipped' ? 'skipped' : 'completed';
      nextNodeState.progress = 100;
      nextNodeState.completedAt = timestamp.toISOString();
      nextNodeState.durationMs = payload.duration_ms ?? prev.durationMs;
      nextNodeState.attempts = payload.attempts ?? prev.attempts;
      nextNodeState.summary = payload.summary || prev.summary;
      nextNodeState.usage = payload.usage || prev.usage;
      if (payload.output !== undefined) nextNodeState.output = payload.output;
      if (payload.findings !== undefined) nextNodeState.output = payload.findings;
      if (payload.feedback !== undefined) nextNodeState.output = payload.feedback;
      if (payload.tasks !== undefined) nextNodeState.output = payload.tasks;
      if (payload.final_result !== undefined) nextNodeState.output = payload.final_result;
      updates.currentNode = nodeId;
    }

    nodeStates[nodeId] = nextNodeState;
    updates.nodeStates = nodeStates;
  }

  if (eventType === 'workflow.started') {
    updates.status = 'running';
    updates.startedAt = workflow.startedAt || timestamp;
    if (payload.topology?.nodes?.length) {
      updates.topology = payload.topology;
    }
  } else if (eventType === 'workflow.paused') {
    updates.status = 'paused';
    updates.pausedAt = timestamp;
  } else if (eventType === 'workflow.resumed') {
    updates.status = 'running';
    updates.pauseRequested = false;
  } else if (eventType === 'workflow.cancelled') {
    updates.status = 'cancelled';
    updates.cancelledAt = timestamp;
    updates.cancelRequested = true;
  } else if (eventType === 'workflow.failed') {
    updates.status = 'failed';
  } else if (eventType === 'workflow.completed') {
    updates.status = payload.workflow_status || 'completed';
    updates.completedAt = timestamp;
    updates.pendingApproval = null;
  }

  const finalStatus = updates.status || workflow.status;
  updates.progress = computeProgress(updates.nodeStates || nodeStates, finalStatus);

  const updated = await WorkflowRun.findByIdAndUpdate(
    workflow._id,
    { $set: updates },
    { new: true },
  );

  const serializedEvent = serializeWorkflowEvent(created);
  emitWorkflowEvent(workflow.workspaceId, workflow._id, serializedEvent);

  if (updated) {
    emitWorkflowUpdated(workflow.workspaceId, workflow._id, {
      workflowId: String(workflow._id),
      problemId: String(workflow.problemId),
      status: updated.status,
      progress: updated.progress,
      currentNode: updated.currentNode,
      lastSeq: updated.lastSeq,
    });
  }

  return serializedEvent;
}

async function applySnapshot(workflowId, snapshot) {
  if (!snapshot) return null;
  const status = snapshot.interrupted
    ? 'awaiting_approval'
    : snapshot.workflow_status || 'completed';

  const existing = await WorkflowRun.findById(workflowId);
  if (!existing) return null;

  const updates = {
    status: existing.cancelRequested ? 'cancelled' : status,
    pendingApproval: snapshot.pending_approval || null,
    problemAnalysis: snapshot.problem_analysis ?? existing.problemAnalysis,
    researchFindings: snapshot.research_findings ?? existing.researchFindings,
    evidenceRefs: snapshot.evidence_refs || existing.evidenceRefs,
    dataAnalysis: snapshot.data_analysis ?? existing.dataAnalysis,
    aggregatedFindings: snapshot.aggregated_findings ?? existing.aggregatedFindings,
    assumptions: snapshot.assumptions || existing.assumptions,
    reviewerFeedback: snapshot.reviewer_feedback ?? existing.reviewerFeedback,
    risks: snapshot.risks || existing.risks,
    proposedSolutions: snapshot.proposed_solutions ?? existing.proposedSolutions,
    approval: snapshot.approval || existing.approval,
    finalResult: snapshot.final_result ?? existing.finalResult,
    executionHistory: snapshot.execution_history || existing.executionHistory,
    errors: snapshot.errors || existing.errors,
    researchIteration: snapshot.research_iteration ?? existing.researchIteration,
    revisionIteration: snapshot.revision_iteration ?? existing.revisionIteration,
    lastActivityAt: new Date(),
  };

  if (updates.status === 'completed' || updates.status === 'rejected') {
    updates.completedAt = existing.completedAt || new Date();
  }
  updates.progress = computeProgress(existing.nodeStates, updates.status);

  const saved = await WorkflowRun.findByIdAndUpdate(
    workflowId,
    { $set: updates },
    { new: true },
  );
  if (saved) {
    emitWorkflowUpdated(saved.workspaceId, saved._id, {
      workflowId: String(saved._id),
      problemId: String(saved.problemId),
      status: saved.status,
      progress: saved.progress,
      currentNode: saved.currentNode,
      lastSeq: saved.lastSeq,
    });
  }
  return saved;
}

async function resolveAttachedCsv(workspaceId, problemId) {
  const csvEvidence = await Evidence.findOne({
    workspaceId,
    problemId,
    kind: 'file',
    'file.originalName': /\.csv$/i,
  })
    .sort({ createdAt: -1 })
    .lean();

  if (!csvEvidence?.file?.storagePath) return { rawCsvData: null, csvFilename: null };

  try {
    const content = await fs.readFile(csvEvidence.file.storagePath, 'utf8');
    return {
      rawCsvData: content.slice(0, 180000),
      csvFilename: csvEvidence.file.originalName,
    };
  } catch {
    return { rawCsvData: null, csvFilename: null };
  }
}

function runStreamInBackground({ workflowId, threadId, payload, requestId, mode }) {
  const controller = new AbortController();
  activeControllers.set(String(workflowId), controller);

  const runner = async () => {
    try {
      const onItem = async (item) => {
        if (!item) return;
        if (item.kind === 'event' && item.event) {
          await recordWorkflowEvent(workflowId, item.event);
        } else if (item.kind === 'snapshot' && item.snapshot) {
          await applySnapshot(workflowId, item.snapshot);
        } else if (item.kind === 'error' && item.error) {
          await recordWorkflowEvent(workflowId, {
            event_type: 'workflow.failed',
            agent_id: 'master_orchestrator',
            payload: item.error,
          });
        }
      };

      if (mode === 'resume') {
        await streamResumeWorkflowWithAi(threadId, payload, {
          requestId,
          signal: controller.signal,
          onItem,
        });
      } else {
        await streamWorkflowWithAi(payload, {
          requestId,
          signal: controller.signal,
          onItem,
        });
      }
    } catch (error) {
      if (error?.code === 'WORKFLOW_ABORTED' || controller.signal.aborted) {
        const current = await WorkflowRun.findById(workflowId);
        if (current && current.status !== 'cancelled') {
          await recordWorkflowEvent(workflowId, {
            event_type: 'workflow.cancelled',
            agent_id: 'master_orchestrator',
            payload: { reason: 'Cancelled by user request' },
          });
        }
        return;
      }

      logger.error('Workflow stream execution failed', {
        workflowId: String(workflowId),
        code: error.code,
        message: error.message,
      });

      await WorkflowRun.findByIdAndUpdate(workflowId, {
        $push: {
          errors: {
            agent: 'master_orchestrator',
            code: error.code || 'WORKFLOW_ERROR',
            message: error.message || 'Workflow execution failed',
            timestamp: new Date().toISOString(),
          },
        },
      });
      await recordWorkflowEvent(workflowId, {
        event_type: 'workflow.failed',
        agent_id: 'master_orchestrator',
        payload: {
          code: error.code || 'WORKFLOW_ERROR',
          message: error.message || 'Workflow execution failed',
        },
      });
    } finally {
      activeControllers.delete(String(workflowId));
    }
  };

  setImmediate(runner);
}

export async function startWorkflowRun(
  workspaceId,
  problemId,
  user,
  input = {},
  ctx = {},
) {
  const problem = await Problem.findOne({ _id: problemId, workspaceId });
  if (!problem) {
    throw new AppError(404, 'NOT_FOUND', 'Problem not found in this workspace');
  }

  const topology = await fetchWorkflowTopology(ctx.requestId);
  let rawCsvData = input.rawCsvData || null;
  let csvFilename = input.csvFilename || null;
  if (!rawCsvData) {
    const attached = await resolveAttachedCsv(workspaceId, problemId);
    rawCsvData = attached.rawCsvData;
    csvFilename = attached.csvFilename;
  }

  const threadId = `wf-${crypto.randomUUID()}`;
  const nodeStates = buildInitialNodeStates(topology);
  const problemSnapshot = {
    problemId: String(problem._id),
    title: problem.title,
    description: problem.description || problem.summary || problem.title,
    domain: problem.domain || problem.category || null,
    objectives: problem.objectives || problem.successCriteria || [],
    constraints: problem.constraints || [],
    stakeholders: problem.stakeholders || [],
  };

  const workflow = await WorkflowRun.create({
    workspaceId,
    problemId,
    threadId,
    createdBy: user._id,
    title: problem.title,
    status: 'running',
    provider: input.provider || null,
    model: input.model || null,
    maxResearchIterations: input.maxResearchIterations ?? 2,
    maxRevisions: input.maxRevisions ?? 1,
    currentNode: ORDERED_NODES[0],
    progress: 2,
    topology,
    nodeStates,
    problemSnapshot,
    rawCsvData,
    csvFilename,
    startedAt: new Date(),
    lastActivityAt: new Date(),
  });

  const aiPayload = {
    thread_id: threadId,
    workspace_id: String(workspaceId),
    authorized_workspace_ids: [String(workspaceId)],
    actor_id: String(user._id),
    problem_id: String(problemId),
    title: problemSnapshot.title,
    description: problemSnapshot.description,
    domain: problemSnapshot.domain,
    objectives: problemSnapshot.objectives,
    constraints: problemSnapshot.constraints,
    stakeholders: problemSnapshot.stakeholders,
    raw_csv_data: rawCsvData,
    csv_filename: csvFilename,
    max_research_iterations: workflow.maxResearchIterations,
    max_revisions: workflow.maxRevisions,
    provider: workflow.provider || undefined,
    model: workflow.model || undefined,
  };

  runStreamInBackground({
    workflowId: workflow._id,
    threadId,
    payload: aiPayload,
    requestId: ctx.requestId,
    mode: 'start',
  });

  return serializeWorkflowRun(workflow);
}

export async function listWorkflowRuns(
  workspaceId,
  { problemId, status, limit = 30 } = {},
) {
  const filter = { workspaceId };
  if (problemId) filter.problemId = problemId;
  if (status) filter.status = status;

  const docs = await WorkflowRun.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(Number(limit) || 30, 1), 100));

  return docs.map(serializeWorkflowRun);
}

export async function getWorkflowRun(workspaceId, workflowId) {
  const workflow = await WorkflowRun.findOne({ _id: workflowId, workspaceId });
  if (!workflow) {
    throw new AppError(404, 'NOT_FOUND', 'Workflow run not found');
  }
  return serializeWorkflowRun(workflow);
}

export async function getWorkflowEvents(
  workspaceId,
  workflowId,
  { afterSeq = 0, limit = 200 } = {},
) {
  const exists = await WorkflowRun.exists({ _id: workflowId, workspaceId });
  if (!exists) {
    throw new AppError(404, 'NOT_FOUND', 'Workflow run not found');
  }

  const docs = await WorkflowEvent.find({
    workflowId,
    workspaceId,
    seq: { $gt: Math.max(0, Number(afterSeq) || 0) },
  })
    .sort({ seq: 1 })
    .limit(Math.min(Math.max(Number(limit) || 200, 1), 500));

  return docs.map(serializeWorkflowEvent);
}

export async function pauseWorkflowRun(workspaceId, workflowId, user, workspaceRole) {
  const workflow = await WorkflowRun.findOne({ _id: workflowId, workspaceId });
  if (!workflow) {
    throw new AppError(404, 'NOT_FOUND', 'Workflow run not found');
  }
  assertWorkflowControlPermission(workflow, user, workspaceRole);

  if (!['running', 'awaiting_approval'].includes(workflow.status)) {
    throw new AppError(
      409,
      'INVALID_WORKFLOW_STATE',
      `Cannot pause workflow in status '${workflow.status}'`,
    );
  }

  workflow.pauseRequested = true;
  await workflow.save();
  await recordWorkflowEvent(workflow._id, {
    event_type: 'workflow.paused',
    agent_id: 'master_orchestrator',
    payload: {
      pausedBy: String(user._id),
      reason: 'Paused by user at safe checkpoint',
    },
  });

  const refreshed = await WorkflowRun.findById(workflow._id);
  return serializeWorkflowRun(refreshed);
}

export async function resumeWorkflowRun(
  workspaceId,
  workflowId,
  user,
  workspaceRole,
  input = {},
  ctx = {},
) {
  const workflow = await WorkflowRun.findOne({ _id: workflowId, workspaceId });
  if (!workflow) {
    throw new AppError(404, 'NOT_FOUND', 'Workflow run not found');
  }
  assertWorkflowControlPermission(workflow, user, workspaceRole);

  if (workflow.status === 'paused' && !workflow.pendingApproval) {
    workflow.pauseRequested = false;
    workflow.status = 'running';
    await workflow.save();
    await recordWorkflowEvent(workflow._id, {
      event_type: 'workflow.resumed',
      agent_id: 'master_orchestrator',
      payload: { resumedBy: String(user._id) },
    });
    return serializeWorkflowRun(workflow);
  }

  if (!['awaiting_approval', 'paused'].includes(workflow.status)) {
    throw new AppError(
      409,
      'INVALID_WORKFLOW_STATE',
      `Cannot resume workflow in status '${workflow.status}'`,
    );
  }

  const decision = input.decision || 'approved';
  workflow.status = 'running';
  workflow.pauseRequested = false;
  await workflow.save();

  runStreamInBackground({
    workflowId: workflow._id,
    threadId: workflow.threadId,
    payload: {
      decision,
      reviewer_id: String(user._id),
      comment: input.comment || null,
      selected_option_id: input.selectedOptionId || null,
    },
    requestId: ctx.requestId,
    mode: 'resume',
  });

  return serializeWorkflowRun(workflow);
}

export async function cancelWorkflowRun(workspaceId, workflowId, user, workspaceRole) {
  const workflow = await WorkflowRun.findOne({ _id: workflowId, workspaceId });
  if (!workflow) {
    throw new AppError(404, 'NOT_FOUND', 'Workflow run not found');
  }
  assertWorkflowControlPermission(workflow, user, workspaceRole);

  if (['completed', 'rejected', 'cancelled'].includes(workflow.status)) {
    throw new AppError(
      409,
      'INVALID_WORKFLOW_STATE',
      `Workflow is already '${workflow.status}'`,
    );
  }

  workflow.cancelRequested = true;
  await workflow.save();

  const controller = activeControllers.get(String(workflow._id));
  if (controller) {
    controller.abort();
  }

  await recordWorkflowEvent(workflow._id, {
    event_type: 'workflow.cancelled',
    agent_id: 'master_orchestrator',
    payload: {
      cancelledBy: String(user._id),
      reason: 'Cancelled safely by user',
    },
  });

  const refreshed = await WorkflowRun.findById(workflow._id);
  return serializeWorkflowRun(refreshed);
}

export async function retryWorkflowRun(
  workspaceId,
  workflowId,
  user,
  workspaceRole,
  ctx = {},
) {
  const workflow = await WorkflowRun.findOne({ _id: workflowId, workspaceId }).select(
    '+rawCsvData',
  );
  if (!workflow) {
    throw new AppError(404, 'NOT_FOUND', 'Workflow run not found');
  }
  assertWorkflowControlPermission(workflow, user, workspaceRole);

  if (!['failed', 'cancelled'].includes(workflow.status)) {
    throw new AppError(
      409,
      'INVALID_WORKFLOW_STATE',
      `Only failed or cancelled workflows can be retried (current: '${workflow.status}')`,
    );
  }

  const nextThreadId = `wf-${crypto.randomUUID()}`;
  const topology = workflow.topology?.nodes?.length
    ? workflow.topology
    : await fetchWorkflowTopology(ctx.requestId);

  workflow.threadId = nextThreadId;
  workflow.status = 'running';
  workflow.retryCount = (workflow.retryCount || 0) + 1;
  workflow.cancelRequested = false;
  workflow.pauseRequested = false;
  workflow.cancelledAt = null;
  workflow.completedAt = null;
  workflow.pendingApproval = null;
  workflow.currentNode = ORDERED_NODES[0];
  workflow.progress = 2;
  workflow.nodeStates = buildInitialNodeStates(topology);
  workflow.errors = [];
  workflow.startedAt = new Date();
  await workflow.save();

  const snap = workflow.problemSnapshot || {
    problemId: String(workflow.problemId),
    title: workflow.title,
    description: workflow.title,
    objectives: [],
    constraints: [],
    stakeholders: [],
  };

  runStreamInBackground({
    workflowId: workflow._id,
    threadId: nextThreadId,
    payload: {
      thread_id: nextThreadId,
      workspace_id: String(workspaceId),
      authorized_workspace_ids: [String(workspaceId)],
      actor_id: String(user._id),
      problem_id: String(workflow.problemId),
      title: snap.title,
      description: snap.description,
      domain: snap.domain || undefined,
      objectives: snap.objectives || [],
      constraints: snap.constraints || [],
      stakeholders: snap.stakeholders || [],
      raw_csv_data: workflow.rawCsvData || undefined,
      csv_filename: workflow.csvFilename || undefined,
      max_research_iterations: workflow.maxResearchIterations,
      max_revisions: workflow.maxRevisions,
      provider: workflow.provider || undefined,
      model: workflow.model || undefined,
    },
    requestId: ctx.requestId,
    mode: 'start',
  });

  return serializeWorkflowRun(workflow);
}

export function abortAllActiveWorkflows() {
  for (const controller of activeControllers.values()) {
    controller.abort();
  }
  activeControllers.clear();
}
