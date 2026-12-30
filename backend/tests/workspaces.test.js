import assert from 'node:assert/strict';
import http from 'node:http';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';

const testUploadDir = path.resolve('uploads-test-phase3');

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI ||
  'mongodb://collabora:change-me-local-only@127.0.0.1:27018/collabora_phase3_test?authSource=admin';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379/0';
process.env.AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';
process.env.INTERNAL_SERVICE_TOKEN =
  process.env.INTERNAL_SERVICE_TOKEN || 'test-internal-service-token-at-least-24-chars';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-key-must-be-at-least-32-chars-01';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-key-must-be-at-least-32-chars-02';
process.env.BCRYPT_ROUNDS = '4';
process.env.COOKIE_SECURE = 'false';
process.env.EMAIL_TRANSPORT = 'disabled';
process.env.AUTH_RATE_LIMIT_MAX = '200';
process.env.SENSITIVE_RATE_LIMIT_MAX = '200';
process.env.UPLOAD_DIR = testUploadDir;

const { createApp } = await import('../src/app.js');
const { closeRedis } = await import('../src/config/redis.js');
const { closeQueue } = await import('../src/jobs/queues.js');
const { setEmailSender } = await import('../src/services/emailService.js');

const sentEmails = [];
let server;
let baseUrl;

async function api(route, { method = 'GET', body, token, isFormData = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
  });

  const json = isFormData
    ? await response.json().catch(() => null)
    : await response.json().catch(() => null);
  return { status: response.status, json, response };
}

async function registerUser(fullName, email) {
  const res = await api('/api/v1/auth/register', {
    method: 'POST',
    body: { fullName, email, password: 'StrongPassword1' },
  });
  assert.equal(res.status, 201);
  return {
    user: res.json.data.user,
    token: res.json.data.accessToken,
  };
}

describe('COLLABORA AI Phase 3: workspaces, problems, evidence & collaboration', () => {
  let owner;
  let member;
  let viewer;
  let outsider;
  let workspaceId;
  let problemId;

  before(async () => {
    setEmailSender(async (payload) => {
      sentEmails.push(payload);
    });

    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await mongoose.connection.db.dropDatabase();

    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;

    owner = await registerUser('Owner User', 'owner@example.org');
    member = await registerUser('Member User', 'member@example.org');
    viewer = await registerUser('Viewer User', 'viewer@example.org');
    outsider = await registerUser('Outsider User', 'outsider@example.org');
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await closeQueue().catch(() => {});
    await closeRedis().catch(() => {});
    await rm(testUploadDir, { recursive: true, force: true });
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it('creates a workspace, invites member & viewer, and blocks outsiders', async () => {
    const createRes = await api('/api/v1/workspaces', {
      method: 'POST',
      token: owner.token,
      body: {
        name: 'Climate Grid Lab',
        description: 'Solving urban peak cooling demand.',
        domain: 'climate',
      },
    });
    assert.equal(createRes.status, 201);
    workspaceId = createRes.json.data.workspace.id;
    assert.equal(createRes.json.data.workspace.myRole, 'admin');

    // Outsider cannot read workspace.
    const outsiderRes = await api(`/api/v1/workspaces/${workspaceId}`, {
      token: outsider.token,
    });
    assert.equal(outsiderRes.status, 403);

    // Invite member & viewer.
    const inviteMember = await api(`/api/v1/workspaces/${workspaceId}/invitations`, {
      method: 'POST',
      token: owner.token,
      body: { email: member.user.email, role: 'member' },
    });
    assert.equal(inviteMember.status, 201);
    const memberMail = sentEmails.find(
      (e) => e.to === member.user.email && e.subject.includes('Invitation'),
    );
    assert.ok(memberMail?.meta?.token);

    // Wrong email cannot accept member's invite token.
    const wrongAccept = await api('/api/v1/invitations/accept', {
      method: 'POST',
      token: outsider.token,
      body: { token: memberMail.meta.token },
    });
    assert.equal(wrongAccept.status, 403);
    assert.equal(wrongAccept.json.error.code, 'EMAIL_MISMATCH');

    const okAccept = await api('/api/v1/invitations/accept', {
      method: 'POST',
      token: member.token,
      body: { token: memberMail.meta.token },
    });
    assert.equal(okAccept.status, 200);
    assert.equal(okAccept.json.data.workspace.myRole, 'member');

    // Invite viewer & accept.
    await api(`/api/v1/workspaces/${workspaceId}/invitations`, {
      method: 'POST',
      token: owner.token,
      body: { email: viewer.user.email, role: 'viewer' },
    });
    const viewerMail = sentEmails.find(
      (e) => e.to === viewer.user.email && e.subject.includes('Invitation'),
    );
    const viewerAccept = await api('/api/v1/invitations/accept', {
      method: 'POST',
      token: viewer.token,
      body: { token: viewerMail.meta.token },
    });
    assert.equal(viewerAccept.status, 200);
  });

  it('supports problem CRUD while enforcing viewer read-only permissions', async () => {
    const viewerDenied = await api(`/api/v1/workspaces/${workspaceId}/problems`, {
      method: 'POST',
      token: viewer.token,
      body: { title: 'Viewer should not create' },
    });
    assert.equal(viewerDenied.status, 403);

    const createProb = await api(`/api/v1/workspaces/${workspaceId}/problems`, {
      method: 'POST',
      token: member.token,
      body: {
        title: 'Reduce peak cooling load in metro hubs',
        summary: 'Analyze passive cooling options for summer peaks.',
        priority: 'high',
        tags: ['Energy', 'Transit', 'energy'],
        constraints: ['Fixed municipal budget'],
        successCriteria: ['20% peak load reduction'],
      },
    });
    assert.equal(createProb.status, 201);
    problemId = createProb.json.data.problem.id;
    assert.deepEqual(createProb.json.data.problem.tags, ['Energy', 'Transit']);

    // Viewer can read problem.
    const viewerRead = await api(
      `/api/v1/workspaces/${workspaceId}/problems/${problemId}`,
      { token: viewer.token },
    );
    assert.equal(viewerRead.status, 200);

    // Owner (workspace admin) can update status.
    const updateRes = await api(
      `/api/v1/workspaces/${workspaceId}/problems/${problemId}`,
      {
        method: 'PATCH',
        token: owner.token,
        body: { status: 'solution_review' },
      },
    );
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.json.data.problem.status, 'solution_review');
  });

  it('handles local evidence file upload, authenticated download, URL evidence, and comments', async () => {
    // Reject disallowed file type.
    const badForm = new FormData();
    badForm.append('title', 'Bad script');
    badForm.append(
      'file',
      new Blob(['alert(1)'], { type: 'application/javascript' }),
      'evil.js',
    );
    const badUpload = await api(
      `/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence`,
      { method: 'POST', token: member.token, body: badForm, isFormData: true },
    );
    assert.equal(badUpload.status, 415);

    // Valid CSV upload.
    const csvContent = 'station,peak_kw\nCentral,420\nNorth,310\n';
    const form = new FormData();
    form.append('title', 'Summer Load Readings');
    form.append('description', 'Hourly peak audit dataset.');
    form.append('file', new Blob([csvContent], { type: 'text/csv' }), 'loads.csv');
    const uploadRes = await api(
      `/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence`,
      { method: 'POST', token: member.token, body: form, isFormData: true },
    );
    assert.equal(uploadRes.status, 201);
    const evidenceId = uploadRes.json.data.evidence.id;
    assert.equal(uploadRes.json.data.evidence.kind, 'file');
    assert.ok(uploadRes.json.data.evidence.file.sha256);

    // Outsider cannot download.
    const dlBlocked = await fetch(
      `${baseUrl}/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence/${evidenceId}/download`,
      { headers: { Authorization: `Bearer ${outsider.token}` } },
    );
    assert.equal(dlBlocked.status, 403);

    // Member can download with nosniff + attachment header.
    const dlOk = await fetch(
      `${baseUrl}/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence/${evidenceId}/download`,
      { headers: { Authorization: `Bearer ${viewer.token}` } },
    );
    assert.equal(dlOk.status, 200);
    assert.equal(dlOk.headers.get('x-content-type-options'), 'nosniff');
    assert.match(dlOk.headers.get('content-disposition') || '', /attachment/i);
    assert.equal(await dlOk.text(), csvContent);

    // Add URL research evidence.
    const urlRes = await api(
      `/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence`,
      {
        method: 'POST',
        token: member.token,
        body: {
          kind: 'url',
          title: 'IEA Cooling Report',
          sourceUrl: 'https://www.iea.org/reports/the-future-of-cooling',
          credibilityStatus: 'verified',
        },
      },
    );
    assert.equal(urlRes.status, 201);

    // Comments.
    const commentRes = await api(
      `/api/v1/workspaces/${workspaceId}/problems/${problemId}/comments`,
      {
        method: 'POST',
        token: member.token,
        body: { body: 'Cross-referenced load readings with the IEA report.' },
      },
    );
    assert.equal(commentRes.status, 201);

    // Viewer cannot post comments.
    const viewerComment = await api(
      `/api/v1/workspaces/${workspaceId}/problems/${problemId}/comments`,
      { method: 'POST', token: viewer.token, body: { body: 'Nope' } },
    );
    assert.equal(viewerComment.status, 403);
  });

  it('aggregates real dashboard summary, explore, knowledge center, and notifications', async () => {
    const summary = await api('/api/v1/dashboard/summary', { token: member.token });
    assert.equal(summary.status, 200);
    assert.equal(summary.json.data.metrics.activeWorkspaces, 1);
    assert.equal(summary.json.data.metrics.totalProblems, 1);
    assert.equal(summary.json.data.metrics.evidenceCount, 2);
    assert.equal(summary.json.data.metrics.commentCount, 1);
    assert.equal(summary.json.data.metrics.solutionReviewCount, 1);
    assert.ok(summary.json.data.recentActivity.length >= 4);

    // Outsider sees zero workspaces/problems/evidence.
    const outsiderSummary = await api('/api/v1/dashboard/summary', {
      token: outsider.token,
    });
    assert.equal(outsiderSummary.json.data.metrics.activeWorkspaces, 0);
    assert.equal(outsiderSummary.json.data.metrics.totalProblems, 0);

    const explore = await api('/api/v1/problems?search=cooling', { token: member.token });
    assert.equal(explore.status, 200);
    assert.equal(explore.json.data.problems.length, 1);

    const knowledge = await api('/api/v1/evidence?kind=file', { token: member.token });
    assert.equal(knowledge.status, 200);
    assert.equal(knowledge.json.data.evidence.length, 1);

    const notifications = await api('/api/v1/notifications', { token: owner.token });
    assert.equal(notifications.status, 200);
    assert.ok(notifications.json.data.activity.length >= 4);
  });
});
