import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { io as ioClient } from 'socket.io-client';

const uniqueDb = `collabora_workflows_test_${Date.now()}`;
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI || `mongodb://127.0.0.1:27017/${uniqueDb}`;
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379/0';
process.env.INTERNAL_SERVICE_TOKEN = 'test-internal-service-token-at-least-24-chars';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-key-must-be-at-least-32-chars-01';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-key-must-be-at-least-32-chars-02';
process.env.SOCKET_REDIS_ADAPTER = 'false';

// Spin up a stub FastAPI NDJSON streaming server BEFORE importing app/env.
let aiMode = 'normal';
let aiServer;
let aiPort;

aiServer = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;

  if (req.url === '/api/v1/workflows/graph/topology') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        success: true,
        data: {
          nodes: [
            {
              id: 'orchestrator_init',
              agent_id: 'master_orchestrator',
              label: 'Master Orchestrator',
              role: 'Workflow Intake',
              kind: 'orchestrator',
              position: { x: 0, y: 100 },
            },
            {
              id: 'research_agent',
              agent_id: 'research_agent',
              label: 'Research Agent',
              role: 'RAG Evidence',
              kind: 'agent',
              position: { x: 200, y: 40 },
            },
            {
              id: 'data_analyst',
              agent_id: 'data_analyst',
              label: 'Data Analyst',
              role: 'Quantitative',
              kind: 'agent',
              position: { x: 200, y: 160 },
            },
            {
              id: 'human_approval',
              agent_id: 'master_orchestrator',
              label: 'Human Approval Gate',
              role: 'Checkpoint',
              kind: 'gate',
              position: { x: 420, y: 100 },
            },
          ],
          edges: [
            {
              id: 'e1',
              source: 'orchestrator_init',
              target: 'research_agent',
              parallel: true,
            },
            {
              id: 'e2',
              source: 'orchestrator_init',
              target: 'data_analyst',
              parallel: true,
            },
            {
              id: 'e3',
              source: 'research_agent',
              target: 'human_approval',
              conditional: false,
            },
          ],
        },
      }),
    );
    return;
  }

  if (req.url === '/api/v1/workflows/stream') {
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    const send = (obj) => res.write(`${JSON.stringify(obj)}\n`);
    const base = {
      workspace_id: body.workspace_id,
      problem_id: body.problem_id,
      workflow_id: body.thread_id,
      timestamp: new Date().toISOString(),
    };

    if (aiMode === 'fail') {
      send({
        kind: 'event',
        event: {
          ...base,
          event_id: `evt-start-${Date.now()}`,
          agent_id: 'master_orchestrator',
          event_type: 'workflow.started',
          payload: { title: body.title },
        },
      });
      send({
        kind: 'error',
        error: { code: 'PROVIDER_TIMEOUT', message: 'Upstream LLM timed out' },
      });
      res.end();
      return;
    }

    send({
      kind: 'event',
      event: {
        ...base,
        event_id: `evt-1-${body.thread_id}`,
        agent_id: 'master_orchestrator',
        event_type: 'workflow.started',
        payload: { title: body.title },
      },
    });
    send({
      kind: 'event',
      event: {
        ...base,
        event_id: `evt-2-${body.thread_id}`,
        agent_id: 'research_agent',
        event_type: 'agent.started',
        payload: { node_id: 'research_agent', status: 'running' },
      },
    });
    send({
      kind: 'event',
      event: {
        ...base,
        event_id: `evt-3-${body.thread_id}`,
        agent_id: 'data_analyst',
        event_type: 'agent.started',
        payload: { node_id: 'data_analyst', status: 'running' },
      },
    });
    await new Promise((r) => setTimeout(r, 80));
    send({
      kind: 'event',
      event: {
        ...base,
        event_id: `evt-4-${body.thread_id}`,
        agent_id: 'research_agent',
        event_type: 'evidence.discovered',
        payload: { node_id: 'research_agent', count: 1 },
      },
    });
    send({
      kind: 'event',
      event: {
        ...base,
        event_id: `evt-5-${body.thread_id}`,
        agent_id: 'research_agent',
        event_type: 'research.completed',
        payload: { node_id: 'research_agent', duration_ms: 40, status: 'completed' },
      },
    });
    send({
      kind: 'event',
      event: {
        ...base,
        event_id: `evt-6-${body.thread_id}`,
        agent_id: 'data_analyst',
        event_type: 'node.completed',
        payload: { node_id: 'data_analyst', duration_ms: 25, status: 'completed' },
      },
    });
    send({
      kind: 'event',
      event: {
        ...base,
        event_id: `evt-7-${body.thread_id}`,
        agent_id: 'master_orchestrator',
        event_type: 'approval.requested',
        payload: {
          node_id: 'human_approval',
          approval_prompt: { recommended_option_id: 'opt-1' },
        },
      },
    });
    send({
      kind: 'snapshot',
      snapshot: {
        interrupted: true,
        workflow_status: 'awaiting_approval',
        pending_approval: { recommended_option_id: 'opt-1' },
        proposed_solutions: {
          recommended_option_id: 'opt-1',
          options: [{ option_id: 'opt-1', title: 'Passive cooling' }],
        },
      },
    });
    res.end();
    return;
  }

  if (req.url.endsWith('/resume/stream')) {
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
    const send = (obj) => res.write(`${JSON.stringify(obj)}\n`);
    send({
      kind: 'event',
      event: {
        event_id: `evt-res-${Date.now()}`,
        workspace_id: 'ws',
        problem_id: 'prob',
        workflow_id: 'wf',
        agent_id: 'master_orchestrator',
        event_type: 'workflow.resumed',
        timestamp: new Date().toISOString(),
        payload: { decision: body.decision },
      },
    });
    send({
      kind: 'event',
      event: {
        event_id: `evt-done-${Date.now()}`,
        workspace_id: 'ws',
        problem_id: 'prob',
        workflow_id: 'wf',
        agent_id: 'master_orchestrator',
        event_type: 'workflow.completed',
        timestamp: new Date().toISOString(),
        payload: {
          node_id: 'human_approval',
          workflow_status: 'completed',
          final_result: { autonomous_execution_blocked: true },
        },
      },
    });
    send({
      kind: 'snapshot',
      snapshot: {
        interrupted: false,
        workflow_status: 'completed',
        final_result: { autonomous_execution_blocked: true },
      },
    });
    res.end();
    return;
  }

  res.writeHead(404);
  res.end();
});

await new Promise((resolve) => aiServer.listen(0, '127.0.0.1', resolve));
aiPort = aiServer.address().port;
process.env.AI_SERVICE_URL = `http://127.0.0.1:${aiPort}`;

const mongoose = (await import('mongoose')).default;
const { createApp } = await import('../src/app.js');
const { attachRealtime, closeRealtime } = await import('../src/realtime/io.js');
const { abortAllActiveWorkflows } = await import('../src/services/workflowService.js');
const { closeQueue } = await import('../src/jobs/queues.js');
const { closeRedis } = await import('../src/config/redis.js');
const { User } = await import('../src/models/User.js');
const { Workspace } = await import('../src/models/Workspace.js');
const { WorkspaceMember } = await import('../src/models/WorkspaceMember.js');
const { Problem } = await import('../src/models/Problem.js');
const { Session } = await import('../src/models/Session.js');
const { signAccessToken } = await import('../src/services/tokenService.js');

let server;
let apiUrl;
let owner;
let member;
let viewer;
let ownerToken;
let memberToken;
let viewerToken;
let workspace;
let problem;

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${apiUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

async function createAuthedUser(email, name) {
  const user = await User.create({
    fullName: name,
    email,
    passwordHash: 'hashed-password-placeholder',
    role: 'workspace_member',
    status: 'active',
  });
  const session = await Session.create({
    userId: user._id,
    refreshTokenHash: `hash-${email}`,
    expiresAt: new Date(Date.now() + 86400000),
  });
  const token = signAccessToken({
    userId: String(user._id),
    sessionId: String(session._id),
    role: user.role,
  });
  return { user, token };
}

function connectSocket(token) {
  return ioClient(apiUrl, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
  });
}

describe('Agent Control Room backend & realtime replay', () => {
  before(async () => {
    await mongoose.connect(process.env.MONGODB_URI);
    const app = createApp();
    server = http.createServer(app);
    attachRealtime(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    apiUrl = `http://127.0.0.1:${server.address().port}`;

    ({ user: owner, token: ownerToken } = await createAuthedUser(
      'owner@test.dev',
      'Owner',
    ));
    ({ user: member, token: memberToken } = await createAuthedUser(
      'member@test.dev',
      'Member',
    ));
    ({ user: viewer, token: viewerToken } = await createAuthedUser(
      'viewer@test.dev',
      'Viewer',
    ));

    workspace = await Workspace.create({
      name: 'Control Room WS',
      slug: 'control-room-ws',
      ownerId: owner._id,
    });
    await WorkspaceMember.insertMany([
      { workspaceId: workspace._id, userId: owner._id, role: 'member' },
      { workspaceId: workspace._id, userId: member._id, role: 'member' },
      { workspaceId: workspace._id, userId: viewer._id, role: 'viewer' },
    ]);
    problem = await Problem.create({
      workspaceId: workspace._id,
      title: 'Transit Hub Cooling',
      description: 'Cut peak cooling load safely.',
      createdBy: owner._id,
    });
  });

  after(async () => {
    abortAllActiveWorkflows();
    await closeRealtime();
    await closeQueue().catch(() => {});
    await closeRedis().catch(() => {});
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => aiServer.close(resolve));
  });

  it('streams concurrent events to multiple users, enforces permissions, replays on reconnect, and resumes', async () => {
    aiMode = 'normal';
    const wsId = String(workspace._id);

    // Viewer cannot start a workflow.
    const deniedStart = await api(`/api/v1/workspaces/${wsId}/workflows`, {
      method: 'POST',
      token: viewerToken,
      body: { problemId: String(problem._id) },
    });
    assert.equal(deniedStart.status, 403);

    // Owner launches workflow.
    const created = await api(`/api/v1/workspaces/${wsId}/workflows`, {
      method: 'POST',
      token: ownerToken,
      body: { problemId: String(problem._id) },
    });
    assert.equal(created.status, 202);
    const wfId = created.json.data.workflow.id;

    // Two concurrent monitors (owner + viewer) join the workflow room.
    const sOwner = connectSocket(ownerToken);
    const sViewer = connectSocket(viewerToken);
    const ownerEvents = [];
    const viewerEvents = [];
    sOwner.on('workflow:event', (e) => ownerEvents.push(e));
    sViewer.on('workflow:event', (e) => viewerEvents.push(e));

    await Promise.all([
      new Promise((r) => sOwner.on('connect', r)),
      new Promise((r) => sViewer.on('connect', r)),
    ]);

    await Promise.all([
      new Promise((r) =>
        sOwner.emit('workflow:join', { workspaceId: wsId, workflowId: wfId }, r),
      ),
      new Promise((r) =>
        sViewer.emit('workflow:join', { workspaceId: wsId, workflowId: wfId }, r),
      ),
    ]);

    // Wait until workflow pauses at human approval checkpoint.
    let detail;
    for (let i = 0; i < 30; i += 1) {
      detail = await api(`/api/v1/workspaces/${wsId}/workflows/${wfId}`, {
        token: ownerToken,
      });
      if (detail.json.data.workflow.status === 'awaiting_approval') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(detail.json.data.workflow.status, 'awaiting_approval');

    // Parallel agent states persisted cleanly.
    assert.equal(detail.json.data.workflow.nodeStates.research_agent.status, 'completed');
    assert.equal(detail.json.data.workflow.nodeStates.data_analyst.status, 'completed');

    // Simulate reconnect replay from cursor afterSeq=2.
    sViewer.disconnect();
    const sReconnected = connectSocket(viewerToken);
    await new Promise((r) => sReconnected.on('connect', r));
    const replayAck = await new Promise((r) =>
      sReconnected.emit(
        'workflow:join',
        { workspaceId: wsId, workflowId: wfId, afterSeq: 2 },
        r,
      ),
    );
    assert.equal(replayAck.ok, true);
    assert.ok(replayAck.events.length >= 4);
    assert.ok(replayAck.events.every((e) => e.seq > 2));

    // Another non-owner member cannot resume/approve owner's workflow.
    const deniedResume = await api(
      `/api/v1/workspaces/${wsId}/workflows/${wfId}/resume`,
      {
        method: 'POST',
        token: memberToken,
        body: { decision: 'approved' },
      },
    );
    assert.equal(deniedResume.status, 403);

    // Owner pauses then resumes with human approval decision -> completes.
    const paused = await api(`/api/v1/workspaces/${wsId}/workflows/${wfId}/pause`, {
      method: 'POST',
      token: ownerToken,
    });
    assert.equal(paused.status, 200);
    assert.equal(paused.json.data.workflow.status, 'paused');

    const resumed = await api(`/api/v1/workspaces/${wsId}/workflows/${wfId}/resume`, {
      method: 'POST',
      token: ownerToken,
      body: { decision: 'approved', selectedOptionId: 'opt-1' },
    });
    assert.equal(resumed.status, 200);

    for (let i = 0; i < 30; i += 1) {
      detail = await api(`/api/v1/workspaces/${wsId}/workflows/${wfId}`, {
        token: ownerToken,
      });
      if (detail.json.data.workflow.status === 'completed') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(detail.json.data.workflow.status, 'completed');

    // REST replay API returns strictly ordered events.
    const restEvents = await api(
      `/api/v1/workspaces/${wsId}/workflows/${wfId}/events?afterSeq=0`,
      { token: viewerToken },
    );
    assert.equal(restEvents.status, 200);
    const seqs = restEvents.json.data.events.map((e) => e.seq);
    assert.deepEqual(
      seqs,
      [...seqs].sort((a, b) => a - b),
    );

    sOwner.disconnect();
    sReconnected.disconnect();
  });

  it('tracks failures and supports retrying a failed workflow', async () => {
    const wsId = String(workspace._id);
    aiMode = 'fail';

    const created = await api(`/api/v1/workspaces/${wsId}/workflows`, {
      method: 'POST',
      token: ownerToken,
      body: { problemId: String(problem._id) },
    });
    const wfId = created.json.data.workflow.id;

    let detail;
    for (let i = 0; i < 30; i += 1) {
      detail = await api(`/api/v1/workspaces/${wsId}/workflows/${wfId}`, {
        token: ownerToken,
      });
      if (detail.json.data.workflow.status === 'failed') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(detail.json.data.workflow.status, 'failed');

    // Switch AI service back to healthy and retry.
    aiMode = 'normal';
    const retried = await api(`/api/v1/workspaces/${wsId}/workflows/${wfId}/retry`, {
      method: 'POST',
      token: ownerToken,
    });
    assert.equal(retried.status, 202);
    assert.equal(retried.json.data.workflow.retryCount, 1);

    for (let i = 0; i < 30; i += 1) {
      detail = await api(`/api/v1/workspaces/${wsId}/workflows/${wfId}`, {
        token: ownerToken,
      });
      if (detail.json.data.workflow.status === 'awaiting_approval') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(detail.json.data.workflow.status, 'awaiting_approval');
  });
});
