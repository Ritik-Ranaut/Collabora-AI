import { createAdapter } from '@socket.io/redis-adapter';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { redis } from '../config/redis.js';
import { ROLES, USER_STATUS } from '../constants/roles.js';
import { WORKSPACE_ROLES } from '../constants/workspace.js';
import { logger } from '../lib/logger.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { WorkflowEvent } from '../models/WorkflowEvent.js';
import { WorkflowRun } from '../models/WorkflowRun.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { createComment, toggleCommentReaction } from '../services/commentService.js';
import {
  recordEventReceipt,
  registerNotificationEmitter,
} from '../services/notificationService.js';
import { verifyAccessToken } from '../services/tokenService.js';
import {
  commentReactSocketSchema,
  commentSendSocketSchema,
  problemFocusSchema,
  typingSchema,
  workflowJoinSchema,
  workflowLeaveSchema,
  workflowReplaySchema,
  workspaceJoinSchema,
  yjsAwarenessSchema,
  yjsJoinSchema,
  yjsLeaveSchema,
  yjsUpdateSchema,
} from './events.js';
import {
  getWorkspacePresence,
  removeSocketPresence,
  setSocketPresence,
  updateSocketPresence,
} from './presenceStore.js';
import { applyClientUpdate, flushAllDocs, syncDocForClient } from './yjsManager.js';

let ioInstance = null;
let pubClient = null;
let subClient = null;

function workspaceRoom(workspaceId) {
  return `workspace:${workspaceId}`;
}

function userRoom(userId) {
  return `user:${userId}`;
}

function docRoom(workspaceId, problemId, docKey) {
  return `yjs:${workspaceId}:${problemId || 'workspace'}:${docKey}`;
}

function workflowRoom(workflowId) {
  return `workflow:${workflowId}`;
}

function formatReplayEvent(doc) {
  return {
    eventId: doc.eventId,
    seq: doc.seq,
    workspaceId: String(doc.workspaceId),
    problemId: String(doc.problemId),
    workflowId: String(doc.workflowId),
    agentId: doc.agentId || null,
    eventType: doc.eventType,
    timestamp: doc.timestamp
      ? new Date(doc.timestamp).toISOString()
      : new Date().toISOString(),
    payload: doc.payload || {},
  };
}

async function resolveWorkspaceRole(user, workspaceId) {
  if (!user) return null;
  if (user.role === ROLES.PLATFORM_ADMIN) return WORKSPACE_ROLES.ADMIN;
  const member = await WorkspaceMember.findOne({
    workspaceId,
    userId: user._id,
  })
    .select('role')
    .lean();
  return member?.role || null;
}

async function broadcastPresence(workspaceId) {
  if (!ioInstance) return;
  const online = await getWorkspacePresence(workspaceId);
  ioInstance.to(workspaceRoom(workspaceId)).emit('presence:update', {
    workspaceId: String(workspaceId),
    online,
    time: new Date().toISOString(),
  });
}

function parsePayload(schema, raw) {
  // Accept legacy bare workspaceId string for backwards compatibility on workspace:join.
  const normalized =
    typeof raw === 'string' && schema === workspaceJoinSchema
      ? { workspaceId: raw }
      : raw;
  const parsed = schema.safeParse(normalized);
  return parsed.success ? parsed.data : null;
}

export function attachRealtime(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.clientOrigins,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    maxHttpBufferSize: 1e6,
  });

  if (env.realtime.redisAdapter) {
    try {
      pubClient = redis.duplicate();
      subClient = redis.duplicate();
      pubClient.on('error', (error) => {
        logger.warn('Socket Redis pub error', { message: error.message });
      });
      subClient.on('error', (error) => {
        logger.warn('Socket Redis sub error', { message: error.message });
      });
      io.adapter(createAdapter(pubClient, subClient));
      logger.info('Socket.IO Redis adapter configured');
    } catch (error) {
      logger.warn('Socket.IO Redis adapter unavailable; using local adapter', {
        message: error.message,
      });
    }
  }

  registerNotificationEmitter((targetUserId, notification) => {
    io.to(userRoom(targetUserId)).emit('notification:created', notification);
  });

  // Strict JWT authentication for collaborative events; anonymous probes stay read-limited.
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) {
      socket.data.user = null;
      next();
      return;
    }

    try {
      const payload = verifyAccessToken(token);
      const [user, session] = await Promise.all([
        User.findById(payload.sub),
        Session.findOne({
          _id: payload.sid,
          userId: payload.sub,
          revokedAt: null,
          expiresAt: { $gt: new Date() },
        }),
      ]);

      if (!user || !session || user.status !== USER_STATUS.ACTIVE) {
        socket.data.user = null;
        next();
        return;
      }

      socket.data.user = user;
      socket.data.sessionId = String(session._id);
      socket.data.workspaces = new Set();
      socket.data.docs = new Set();
      socket.data.typingByWorkspace = new Map();
      next();
    } catch {
      socket.data.user = null;
      next();
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    if (user) {
      socket.join(userRoom(user._id));
    }

    logger.info('realtime connected', {
      socketId: socket.id,
      authenticated: Boolean(user),
    });

    socket.emit('realtime:ready', {
      durableState: 'api',
      authenticated: Boolean(user),
    });

    socket.on('workspace:join', async (raw, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      const data = parsePayload(workspaceJoinSchema, raw);
      if (!user || !data) {
        ack({ ok: false, error: 'UNAUTHORIZED' });
        return;
      }

      try {
        const workspaceRole = await resolveWorkspaceRole(user, data.workspaceId);
        if (!workspaceRole) {
          ack({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        await socket.join(workspaceRoom(data.workspaceId));
        socket.data.workspaces.add(data.workspaceId);
        await setSocketPresence(data.workspaceId, socket.id, {
          userId: user._id,
          fullName: user.fullName,
          email: user.email,
          avatarUrl: user.avatarUrl || '',
          workspaceRole,
        });

        const online = await getWorkspacePresence(data.workspaceId);
        await broadcastPresence(data.workspaceId);
        ack({ ok: true, workspaceId: data.workspaceId, workspaceRole, online });
      } catch (error) {
        logger.error('workspace:join failed', { message: error.message });
        ack({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('workspace:leave', async (raw) => {
      const data = parsePayload(workspaceJoinSchema, raw);
      if (!user || !data) return;
      const typingProblemId = socket.data.typingByWorkspace?.get(data.workspaceId);
      if (typingProblemId) {
        socket.to(workspaceRoom(data.workspaceId)).emit('typing:update', {
          workspaceId: data.workspaceId,
          problemId: typingProblemId,
          userId: String(user._id),
          fullName: user.fullName,
          isTyping: false,
        });
        socket.data.typingByWorkspace.delete(data.workspaceId);
      }
      await socket.leave(workspaceRoom(data.workspaceId));
      socket.data.workspaces?.delete(data.workspaceId);
      await removeSocketPresence(data.workspaceId, socket.id);
      await broadcastPresence(data.workspaceId);
    });

    socket.on('problem:focus', async (raw) => {
      const data = parsePayload(problemFocusSchema, raw);
      if (!user || !data || !socket.data.workspaces?.has(data.workspaceId)) return;
      await updateSocketPresence(data.workspaceId, socket.id, {
        problemId: data.problemId,
      });
      await broadcastPresence(data.workspaceId);
    });

    socket.on('problem:blur', async (raw) => {
      const data = parsePayload(problemFocusSchema, raw);
      if (!user || !data || !socket.data.workspaces?.has(data.workspaceId)) return;
      const typingProblemId = socket.data.typingByWorkspace?.get(data.workspaceId);
      if (typingProblemId) {
        socket.to(workspaceRoom(data.workspaceId)).emit('typing:update', {
          workspaceId: data.workspaceId,
          problemId: typingProblemId,
          userId: String(user._id),
          fullName: user.fullName,
          isTyping: false,
        });
        socket.data.typingByWorkspace.delete(data.workspaceId);
      }
      await updateSocketPresence(data.workspaceId, socket.id, {
        problemId: null,
        typingInProblemId: null,
      });
      await broadcastPresence(data.workspaceId);
    });

    socket.on('typing:start', async (raw) => {
      const data = parsePayload(typingSchema, raw);
      if (!user || !data || !socket.data.workspaces?.has(data.workspaceId)) return;
      socket.data.typingByWorkspace?.set(data.workspaceId, data.problemId);
      await updateSocketPresence(data.workspaceId, socket.id, {
        typingInProblemId: data.problemId,
      });
      socket.to(workspaceRoom(data.workspaceId)).emit('typing:update', {
        workspaceId: data.workspaceId,
        problemId: data.problemId,
        userId: String(user._id),
        fullName: user.fullName,
        isTyping: true,
      });
    });

    socket.on('typing:stop', async (raw) => {
      const data = parsePayload(typingSchema, raw);
      if (!user || !data || !socket.data.workspaces?.has(data.workspaceId)) return;
      socket.data.typingByWorkspace?.delete(data.workspaceId);
      await updateSocketPresence(data.workspaceId, socket.id, {
        typingInProblemId: null,
      });
      socket.to(workspaceRoom(data.workspaceId)).emit('typing:update', {
        workspaceId: data.workspaceId,
        problemId: data.problemId,
        userId: String(user._id),
        fullName: user.fullName,
        isTyping: false,
      });
    });

    socket.on('presence:ping', async () => {
      if (!user || !socket.data.workspaces) return;
      for (const workspaceId of socket.data.workspaces) {
        await updateSocketPresence(workspaceId, socket.id, {});
      }
    });

    // Real-time discussion commands (durable MongoDB write + idempotency)
    socket.on('comment:send', async (raw, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      const data = parsePayload(commentSendSocketSchema, raw);
      if (!user || !data) {
        ack({ ok: false, error: 'VALIDATION_ERROR' });
        return;
      }

      try {
        const workspaceRole = await resolveWorkspaceRole(user, data.workspaceId);
        if (!workspaceRole || workspaceRole === WORKSPACE_ROLES.VIEWER) {
          ack({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        const result = await createComment(data.workspaceId, data.problemId, user, {
          body: data.body,
          parentId: data.parentId || null,
          mentions: data.mentions || [],
          clientEventId: data.clientEventId,
        });

        socket.data.typingByWorkspace?.delete(data.workspaceId);
        await updateSocketPresence(data.workspaceId, socket.id, {
          typingInProblemId: null,
        });
        socket.to(workspaceRoom(data.workspaceId)).emit('typing:update', {
          workspaceId: data.workspaceId,
          problemId: data.problemId,
          userId: String(user._id),
          fullName: user.fullName,
          isTyping: false,
        });

        ack({ ok: true, comment: result.comment, duplicate: result.duplicate });
      } catch (error) {
        ack({ ok: false, error: error.code || 'INTERNAL_ERROR', message: error.message });
      }
    });

    socket.on('comment:react', async (raw, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      const data = parsePayload(commentReactSocketSchema, raw);
      if (!user || !data) {
        ack({ ok: false, error: 'VALIDATION_ERROR' });
        return;
      }

      try {
        const workspaceRole = await resolveWorkspaceRole(user, data.workspaceId);
        if (!workspaceRole) {
          ack({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        const comment = await toggleCommentReaction(
          data.workspaceId,
          data.problemId,
          data.commentId,
          user,
          data.emoji,
        );
        ack({ ok: true, comment });
      } catch (error) {
        ack({ ok: false, error: error.code || 'INTERNAL_ERROR', message: error.message });
      }
    });

    // Yjs collaborative document transport & awareness
    socket.on('yjs:join', async (raw, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      const data = parsePayload(yjsJoinSchema, raw);
      if (!user || !data) {
        ack({ ok: false, error: 'VALIDATION_ERROR' });
        return;
      }

      try {
        const workspaceRole = await resolveWorkspaceRole(user, data.workspaceId);
        if (!workspaceRole) {
          ack({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        const room = docRoom(data.workspaceId, data.problemId, data.docKey);
        await socket.join(room);
        socket.data.docs.add(room);

        const sync = await syncDocForClient({
          workspaceId: data.workspaceId,
          problemId: data.problemId,
          docKey: data.docKey,
          clientStateVectorBase64: data.stateVector,
        });

        ack({ ok: true, ...sync, workspaceRole });
      } catch (error) {
        logger.error('yjs:join failed', { message: error.message });
        ack({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('yjs:leave', async (raw) => {
      const data = parsePayload(yjsLeaveSchema, raw);
      if (!user || !data) return;
      const room = docRoom(data.workspaceId, data.problemId, data.docKey);
      await socket.leave(room);
      socket.data.docs?.delete(room);
      socket.to(room).emit('yjs:awareness', {
        docKey: data.docKey,
        problemId: data.problemId,
        userId: String(user._id),
        socketId: socket.id,
        removed: true,
      });
    });

    socket.on('yjs:update', async (raw, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      const data = parsePayload(yjsUpdateSchema, raw);
      if (!user || !data) {
        ack({ ok: false, error: 'VALIDATION_ERROR' });
        return;
      }

      try {
        const workspaceRole = await resolveWorkspaceRole(user, data.workspaceId);
        if (!workspaceRole || workspaceRole === WORKSPACE_ROLES.VIEWER) {
          ack({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        if (data.eventId) {
          const isNew = await recordEventReceipt({
            eventId: `yjs:${data.eventId}`,
            userId: user._id,
            eventType: 'yjs:update',
          });
          if (!isNew) {
            ack({ ok: true, duplicate: true });
            return;
          }
        }

        const result = await applyClientUpdate({
          workspaceId: data.workspaceId,
          problemId: data.problemId,
          docKey: data.docKey,
          updateBase64: data.update,
          userId: user._id,
        });

        const room = docRoom(data.workspaceId, data.problemId, data.docKey);
        socket.to(room).emit('yjs:update', {
          workspaceId: data.workspaceId,
          problemId: data.problemId,
          docKey: data.docKey,
          update: data.update,
          senderId: String(user._id),
          senderName: user.fullName,
        });

        ack({ ok: true, version: result.version });
      } catch (error) {
        logger.error('yjs:update failed', { message: error.message });
        ack({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('yjs:awareness', async (raw) => {
      const data = parsePayload(yjsAwarenessSchema, raw);
      if (!user || !data) return;
      const room = docRoom(data.workspaceId, data.problemId, data.docKey);
      if (!socket.data.docs?.has(room)) return;

      socket.to(room).emit('yjs:awareness', {
        workspaceId: data.workspaceId,
        problemId: data.problemId,
        docKey: data.docKey,
        socketId: socket.id,
        userId: String(user._id),
        fullName: user.fullName,
        state: data.state,
        removed: false,
      });
    });

    // Multi-agent workflow monitoring rooms & cursor-based event replay
    socket.on('workflow:join', async (raw, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      const data = parsePayload(workflowJoinSchema, raw);
      if (!user || !data) {
        ack({ ok: false, error: 'VALIDATION_ERROR' });
        return;
      }

      try {
        const workspaceRole = await resolveWorkspaceRole(user, data.workspaceId);
        if (!workspaceRole) {
          ack({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        const wf = await WorkflowRun.findOne({
          _id: data.workflowId,
          workspaceId: data.workspaceId,
        })
          .select('status progress currentNode lastSeq')
          .lean();

        if (!wf) {
          ack({ ok: false, error: 'NOT_FOUND' });
          return;
        }

        await socket.join(workflowRoom(data.workflowId));

        let replayedEvents = [];
        if (typeof data.afterSeq === 'number') {
          const docs = await WorkflowEvent.find({
            workflowId: data.workflowId,
            workspaceId: data.workspaceId,
            seq: { $gt: data.afterSeq },
          })
            .sort({ seq: 1 })
            .limit(500)
            .lean();
          replayedEvents = docs.map(formatReplayEvent);
        }

        ack({
          ok: true,
          workflowId: data.workflowId,
          status: wf.status,
          progress: wf.progress,
          currentNode: wf.currentNode,
          lastSeq: wf.lastSeq,
          events: replayedEvents,
        });
      } catch (error) {
        logger.error('workflow:join failed', { message: error.message });
        ack({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('workflow:leave', async (raw) => {
      const data = parsePayload(workflowLeaveSchema, raw);
      if (!user || !data) return;
      await socket.leave(workflowRoom(data.workflowId));
    });

    socket.on('workflow:replay', async (raw, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      const data = parsePayload(workflowReplaySchema, raw);
      if (!user || !data) {
        ack({ ok: false, error: 'VALIDATION_ERROR' });
        return;
      }

      try {
        const workspaceRole = await resolveWorkspaceRole(user, data.workspaceId);
        if (!workspaceRole) {
          ack({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        const docs = await WorkflowEvent.find({
          workflowId: data.workflowId,
          workspaceId: data.workspaceId,
          seq: { $gt: data.afterSeq },
        })
          .sort({ seq: 1 })
          .limit(500)
          .lean();
        ack({ ok: true, events: docs.map(formatReplayEvent) });
      } catch (error) {
        logger.error('workflow:replay failed', { message: error.message });
        ack({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('disconnect', async () => {
      if (user && socket.data.workspaces) {
        for (const workspaceId of socket.data.workspaces) {
          const typingProblemId = socket.data.typingByWorkspace?.get(workspaceId);
          if (typingProblemId) {
            socket.to(workspaceRoom(workspaceId)).emit('typing:update', {
              workspaceId,
              problemId: typingProblemId,
              userId: String(user._id),
              fullName: user.fullName,
              isTyping: false,
            });
          }
          await removeSocketPresence(workspaceId, socket.id);
          await broadcastPresence(workspaceId);
        }
        socket.data.typingByWorkspace?.clear();
      }
      if (user && socket.data.docs) {
        for (const room of socket.data.docs) {
          socket.to(room).emit('yjs:awareness', {
            userId: String(user._id),
            socketId: socket.id,
            removed: true,
          });
        }
      }
      logger.info('realtime disconnected', { socketId: socket.id });
    });
  });

  ioInstance = io;
  return io;
}

export async function closeRealtime() {
  await flushAllDocs();
  if (pubClient && pubClient.status !== 'end') {
    await pubClient.quit().catch(() => {});
  }
  if (subClient && subClient.status !== 'end') {
    await subClient.quit().catch(() => {});
  }
}

/**
 * Emits a lightweight cache-invalidation or event hint after MongoDB commits.
 * Clients always keep MongoDB via /api/v1 as the authoritative source of truth.
 */
export function emitWorkspaceHint(workspaceId, eventName, payload = {}) {
  if (!ioInstance || !workspaceId) {
    return;
  }

  ioInstance.to(workspaceRoom(workspaceId)).emit(eventName, {
    ...payload,
    workspaceId: String(workspaceId),
    time: new Date().toISOString(),
  });
}

export function emitSolutionUpdate(workspaceId, payload = {}) {
  emitWorkspaceHint(workspaceId, 'solution:updated', payload);
}

export function emitApprovalEvent(workspaceId, payload = {}) {
  emitWorkspaceHint(workspaceId, 'approval:updated', payload);
}

export function emitTaskEvent(workspaceId, payload = {}) {
  emitWorkspaceHint(workspaceId, 'task:updated', payload);
}

export function emitAgentEvent(workspaceId, payload = {}) {
  emitWorkspaceHint(workspaceId, 'agent:event', payload);
}

export function emitWorkflowEvent(workspaceId, workflowId, event) {
  if (!ioInstance || !workspaceId || !workflowId || !event) {
    return;
  }
  ioInstance.to(workflowRoom(workflowId)).emit('workflow:event', event);
  ioInstance.to(workspaceRoom(workspaceId)).emit('agent:event', event);
}

export function emitWorkflowUpdated(workspaceId, workflowId, summary = {}) {
  if (!ioInstance || !workspaceId || !workflowId) {
    return;
  }
  const payload = {
    ...summary,
    workspaceId: String(workspaceId),
    workflowId: String(workflowId),
    time: new Date().toISOString(),
  };
  ioInstance.to(workflowRoom(workflowId)).emit('workflow:updated', payload);
  ioInstance.to(workspaceRoom(workspaceId)).emit('workflow:updated', payload);
}
