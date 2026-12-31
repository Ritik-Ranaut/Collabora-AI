import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose from 'mongoose';
import { io as createClient } from 'socket.io-client';
import * as Y from 'yjs';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI ||
  'mongodb://collabora:change-me-local-only@127.0.0.1:27018/collabora_realtime_test?authSource=admin';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379/0';
process.env.AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';
process.env.INTERNAL_SERVICE_TOKEN =
  process.env.INTERNAL_SERVICE_TOKEN || 'test-internal-service-token-at-least-24-chars';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-key-must-be-at-least-32-chars-01';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-key-must-be-at-least-32-chars-02';
process.env.BCRYPT_ROUNDS = '4';
process.env.COOKIE_SECURE = 'false';
process.env.EMAIL_TRANSPORT = 'disabled';
process.env.SOCKET_REDIS_ADAPTER = 'false';
process.env.AUTH_RATE_LIMIT_MAX = '200';
process.env.SENSITIVE_RATE_LIMIT_MAX = '200';

const { createApp } = await import('../src/app.js');
const { closeRedis } = await import('../src/config/redis.js');
const { closeQueue } = await import('../src/jobs/queues.js');
const { CollaborativeDoc } = await import('../src/models/CollaborativeDoc.js');
const { Comment } = await import('../src/models/Comment.js');
const { Notification } = await import('../src/models/Notification.js');
const { attachRealtime, closeRealtime } = await import('../src/realtime/io.js');
const { flushAllDocs } = await import('../src/realtime/yjsManager.js');
const { setEmailSender } = await import('../src/services/emailService.js');

const sentEmails = [];
let server;
let ioServer;
let baseUrl;

function encodeBytes(bytes) {
  return Buffer.from(bytes).toString('base64');
}

function decodeBytes(b64) {
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

async function api(route, { method = 'GET', body, token } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function registerUser(fullName, email) {
  const res = await api('/api/v1/auth/register', {
    method: 'POST',
    body: { fullName, email, password: 'StrongPassword1' },
  });
  assert.equal(res.status, 201);
  return { user: res.json.data.user, token: res.json.data.accessToken };
}

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const client = createClient(baseUrl, {
      transports: ['websocket'],
      auth: token ? { token } : undefined,
      reconnection: false,
    });
    const timer = setTimeout(() => reject(new Error('Socket connect timeout')), 4000);
    client.on('connect', () => {
      clearTimeout(timer);
      resolve(client);
    });
    client.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (ack) => resolve(ack));
  });
}

function waitForEvent(socket, event, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for event "${event}"`)),
      timeoutMs,
    );
    const handler = (payload) => {
      if (predicate(payload)) {
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(payload);
      }
    };
    socket.on(event, handler);
  });
}

describe('COLLABORA AI real-time collaboration & Yjs CRDT', () => {
  let alice;
  let bob;
  let viewer;
  let outsider;
  let workspaceId;
  let otherWorkspaceId;
  let problemId;

  before(async () => {
    setEmailSender(async (payload) => {
      sentEmails.push(payload);
    });

    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    await mongoose.connection.db.dropDatabase();

    const app = createApp();
    server = http.createServer(app);
    ioServer = attachRealtime(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;

    alice = await registerUser('Alice Lead', 'alice@example.org');
    bob = await registerUser('Bob Member', 'bob@example.org');
    viewer = await registerUser('Vera Viewer', 'vera@example.org');
    outsider = await registerUser('Oscar Other', 'oscar@example.org');

    const ws1 = await api('/api/v1/workspaces', {
      method: 'POST',
      token: alice.token,
      body: { name: 'Alpha Workspace', domain: 'climate' },
    });
    workspaceId = ws1.json.data.workspace.id;

    const ws2 = await api('/api/v1/workspaces', {
      method: 'POST',
      token: outsider.token,
      body: { name: 'Other Workspace', domain: 'policy' },
    });
    otherWorkspaceId = ws2.json.data.workspace.id;

    for (const [target, role] of [
      [bob, 'member'],
      [viewer, 'viewer'],
    ]) {
      await api(`/api/v1/workspaces/${workspaceId}/invitations`, {
        method: 'POST',
        token: alice.token,
        body: { email: target.user.email, role },
      });
      const mail = sentEmails.find(
        (m) => m.to === target.user.email && m.subject.includes('Invitation'),
      );
      await api('/api/v1/invitations/accept', {
        method: 'POST',
        token: target.token,
        body: { token: mail.meta.token },
      });
    }

    const prob = await api(`/api/v1/workspaces/${workspaceId}/problems`, {
      method: 'POST',
      token: alice.token,
      body: { title: 'Realtime collaboration test problem' },
    });
    problemId = prob.json.data.problem.id;
  });

  after(async () => {
    await closeRealtime();
    if (ioServer) ioServer.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await closeQueue().catch(() => {});
    await closeRedis().catch(() => {});
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it('tracks presence, enforces workspace authorization, and broadcasts typing indicators', async () => {
    const anonSocket = await connectSocket(null);
    const anonAck = await emitAck(anonSocket, 'workspace:join', { workspaceId });
    assert.equal(anonAck.ok, false);
    assert.equal(anonAck.error, 'UNAUTHORIZED');
    anonSocket.disconnect();

    const sAlice = await connectSocket(alice.token);
    const sBob = await connectSocket(bob.token);
    const sOscar = await connectSocket(outsider.token);

    // Outsider cannot join Alpha workspace.
    const oscarDenied = await emitAck(sOscar, 'workspace:join', { workspaceId });
    assert.equal(oscarDenied.ok, false);
    assert.equal(oscarDenied.error, 'FORBIDDEN');

    const oscarOwn = await emitAck(sOscar, 'workspace:join', {
      workspaceId: otherWorkspaceId,
    });
    assert.equal(oscarOwn.ok, true);

    const presenceForAlice = waitForEvent(
      sAlice,
      'presence:update',
      (p) => p.online.length === 2,
    );

    const aliceJoin = await emitAck(sAlice, 'workspace:join', { workspaceId });
    const bobJoin = await emitAck(sBob, 'workspace:join', { workspaceId });
    assert.equal(aliceJoin.ok, true);
    assert.equal(bobJoin.ok, true);

    const presence = await presenceForAlice;
    assert.equal(presence.online.length, 2);

    // Typing indicator received by Alice, never by Oscar in another workspace.
    let oscarLeakedTyping = false;
    sOscar.on('typing:update', () => {
      oscarLeakedTyping = true;
    });

    const typingPromise = waitForEvent(
      sAlice,
      'typing:update',
      (p) => p.userId === bob.user.id && p.isTyping === true,
    );
    sBob.emit('typing:start', { workspaceId, problemId });
    await typingPromise;

    assert.equal(oscarLeakedTyping, false);

    // Disconnecting while typing must clear the stale typing indicator for teammates.
    const clearedTyping = waitForEvent(
      sAlice,
      'typing:update',
      (p) => p.userId === bob.user.id && p.isTyping === false,
    );
    sBob.disconnect();
    await clearedTyping;

    sAlice.disconnect();
    sOscar.disconnect();
  });

  it('delivers deduplicated real-time comments, replies, mentions, reactions & notifications', async () => {
    const sAlice = await connectSocket(alice.token);
    const sBob = await connectSocket(bob.token);
    const sViewer = await connectSocket(viewer.token);

    await emitAck(sAlice, 'workspace:join', { workspaceId });
    await emitAck(sBob, 'workspace:join', { workspaceId });
    await emitAck(sViewer, 'workspace:join', { workspaceId });

    // Viewer cannot send comments.
    const viewerDenied = await emitAck(sViewer, 'comment:send', {
      workspaceId,
      problemId,
      body: 'Viewer cannot write',
      clientEventId: 'evt-viewer-denied',
    });
    assert.equal(viewerDenied.ok, false);
    assert.equal(viewerDenied.error, 'FORBIDDEN');

    const bobCommentPromise = waitForEvent(
      sBob,
      'comment:created',
      (p) => p.action === 'created',
    );
    const bobMentionNotif = waitForEvent(
      sBob,
      'notification:created',
      (n) => n.type === 'mention',
    );

    const send1 = await emitAck(sAlice, 'comment:send', {
      workspaceId,
      problemId,
      body: `Hey @${bob.user.fullName}, please verify this finding.`,
      mentions: [bob.user.id],
      clientEventId: 'evt-alice-msg-1',
    });
    assert.equal(send1.ok, true);
    assert.equal(send1.duplicate, false);

    // Duplicate retry with identical clientEventId must NOT create a second DB record.
    const sendDup = await emitAck(sAlice, 'comment:send', {
      workspaceId,
      problemId,
      body: `Hey @${bob.user.fullName}, please verify this finding.`,
      mentions: [bob.user.id],
      clientEventId: 'evt-alice-msg-1',
    });
    assert.equal(sendDup.ok, true);
    assert.equal(sendDup.duplicate, true);
    assert.equal(sendDup.comment.id, send1.comment.id);
    assert.equal(await Comment.countDocuments({ problemId }), 1);

    await bobCommentPromise;
    const mentionNotification = await bobMentionNotif;
    assert.equal(mentionNotification.isRead, false);

    // Reply + reaction.
    const replyAck = await emitAck(sBob, 'comment:send', {
      workspaceId,
      problemId,
      parentId: send1.comment.id,
      body: 'Verified against the baseline readings!',
      clientEventId: 'evt-bob-reply-1',
    });
    assert.equal(replyAck.ok, true);
    assert.equal(replyAck.comment.parentId, send1.comment.id);

    const reactAck = await emitAck(sBob, 'comment:react', {
      workspaceId,
      problemId,
      commentId: send1.comment.id,
      emoji: '👍',
    });
    assert.equal(reactAck.ok, true);
    assert.equal(reactAck.comment.reactions[0].count, 1);

    // Mark notification read via REST API.
    const readRes = await api(`/api/v1/notifications/${mentionNotification.id}/read`, {
      method: 'PATCH',
      token: bob.token,
    });
    assert.equal(readRes.status, 200);
    assert.equal(readRes.json.data.notification.isRead, true);
    assert.ok((await Notification.countDocuments({ userId: bob.user.id })) >= 1);

    sAlice.disconnect();
    sBob.disconnect();
    sViewer.disconnect();
  });

  it('merges concurrent Yjs CRDT edits, catches up on reconnect, and persists to MongoDB', async () => {
    const sAlice = await connectSocket(alice.token);
    let sBob = await connectSocket(bob.token);
    const sViewer = await connectSocket(viewer.token);

    const docAlice = new Y.Doc();
    const docBob = new Y.Doc();

    const aliceJoin = await emitAck(sAlice, 'yjs:join', {
      workspaceId,
      problemId,
      docKey: 'notes',
      stateVector: encodeBytes(Y.encodeStateVector(docAlice)),
    });
    const bobJoin = await emitAck(sBob, 'yjs:join', {
      workspaceId,
      problemId,
      docKey: 'notes',
      stateVector: encodeBytes(Y.encodeStateVector(docBob)),
    });
    await emitAck(sViewer, 'yjs:join', {
      workspaceId,
      problemId,
      docKey: 'notes',
      stateVector: encodeBytes(Y.encodeStateVector(new Y.Doc())),
    });
    assert.equal(aliceJoin.ok, true);
    assert.equal(bobJoin.ok, true);

    // Viewer cannot mutate Yjs doc.
    const viewerDoc = new Y.Doc();
    viewerDoc.getText('content').insert(0, 'unauthorized');
    const viewerUpdateAck = await emitAck(sViewer, 'yjs:update', {
      workspaceId,
      problemId,
      docKey: 'notes',
      update: encodeBytes(Y.encodeStateAsUpdate(viewerDoc)),
      eventId: 'yjs-viewer-nope',
    });
    assert.equal(viewerUpdateAck.ok, false);
    assert.equal(viewerUpdateAck.error, 'FORBIDDEN');

    // Alice writes initial line; Bob receives live update.
    const bobGetsUpdate = waitForEvent(sBob, 'yjs:update');
    let aliceUpdate;
    docAlice.once('update', (u) => {
      aliceUpdate = u;
    });
    docAlice.getText('content').insert(0, 'Line 1: ');

    const upAck = await emitAck(sAlice, 'yjs:update', {
      workspaceId,
      problemId,
      docKey: 'notes',
      update: encodeBytes(aliceUpdate),
      eventId: 'yjs-evt-1',
    });
    assert.equal(upAck.ok, true);

    // Duplicate eventId ignored cleanly.
    const dupAck = await emitAck(sAlice, 'yjs:update', {
      workspaceId,
      problemId,
      docKey: 'notes',
      update: encodeBytes(aliceUpdate),
      eventId: 'yjs-evt-1',
    });
    assert.equal(dupAck.ok, true);
    assert.equal(dupAck.duplicate, true);

    const bobUpdatePayload = await bobGetsUpdate;
    Y.applyUpdate(docBob, decodeBytes(bobUpdatePayload.update));
    assert.equal(docBob.getText('content').toString(), 'Line 1: ');

    // Bob disconnects; BOTH Alice and Bob make offline edits concurrently.
    sBob.disconnect();

    let aliceOfflineEdit;
    docAlice.once('update', (u) => {
      aliceOfflineEdit = u;
    });
    docAlice.getText('content').insert(8, 'Verified by Alice. ');
    await emitAck(sAlice, 'yjs:update', {
      workspaceId,
      problemId,
      docKey: 'notes',
      update: encodeBytes(aliceOfflineEdit),
      eventId: 'yjs-evt-2',
    });

    // Bob also edits locally while offline.
    docBob.getText('content').insert(8, '[Bob offline note] ');

    // Bob reconnects and performs bidirectional state-vector sync.
    const aliceGetsBobOffline = waitForEvent(sAlice, 'yjs:update');
    sBob = await connectSocket(bob.token);
    const resync = await emitAck(sBob, 'yjs:join', {
      workspaceId,
      problemId,
      docKey: 'notes',
      stateVector: encodeBytes(Y.encodeStateVector(docBob)),
    });
    assert.equal(resync.ok, true);
    Y.applyUpdate(docBob, decodeBytes(resync.update));

    const serverVector = decodeBytes(resync.stateVector);
    const missingOnServer = Y.encodeStateAsUpdate(docBob, serverVector);
    assert.ok(missingOnServer.length > 2);
    const pushAck = await emitAck(sBob, 'yjs:update', {
      workspaceId,
      problemId,
      docKey: 'notes',
      update: encodeBytes(missingOnServer),
      eventId: 'yjs-evt-bob-reconnect',
    });
    assert.equal(pushAck.ok, true);

    const bobToAlice = await aliceGetsBobOffline;
    Y.applyUpdate(docAlice, decodeBytes(bobToAlice.update));

    assert.equal(
      docBob.getText('content').toString(),
      docAlice.getText('content').toString(),
    );
    assert.ok(docAlice.getText('content').toString().includes('Verified by Alice.'));
    assert.ok(docAlice.getText('content').toString().includes('[Bob offline note]'));

    // Flush and confirm durable persistence in MongoDB CollaborativeDoc.
    await flushAllDocs();
    const persisted = await CollaborativeDoc.findOne({
      workspaceId,
      problemId,
      docKey: 'notes',
    });
    assert.ok(persisted);
    const restoredDoc = new Y.Doc();
    Y.applyUpdate(restoredDoc, new Uint8Array(persisted.state));
    assert.equal(
      restoredDoc.getText('content').toString(),
      docAlice.getText('content').toString(),
    );

    sAlice.disconnect();
    sBob.disconnect();
    sViewer.disconnect();
  });
});
