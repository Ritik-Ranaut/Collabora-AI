import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { ROLES, USER_STATUS } from '../constants/roles.js';
import { logger } from '../lib/logger.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { verifyAccessToken } from '../services/tokenService.js';

let ioInstance = null;

function workspaceRoom(workspaceId) {
  return `workspace:${workspaceId}`;
}

export function attachRealtime(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.clientOrigins,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  // Authenticate workspace hint subscribers while still allowing anonymous foundation probes.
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

      if (user && session && user.status === USER_STATUS.ACTIVE) {
        socket.data.user = user;
        socket.data.sessionId = String(session._id);
      } else {
        socket.data.user = null;
      }
      next();
    } catch {
      socket.data.user = null;
      next();
    }
  });

  io.on('connection', (socket) => {
    logger.info('realtime connected', {
      socketId: socket.id,
      authenticated: Boolean(socket.data.user),
    });

    socket.emit('realtime:ready', {
      durableState: 'api',
      authenticated: Boolean(socket.data.user),
    });

    socket.on('workspace:join', async (workspaceId, callback) => {
      const ack = typeof callback === 'function' ? callback : () => {};
      if (!socket.data.user || !/^[a-fA-F0-9]{24}$/.test(String(workspaceId || ''))) {
        ack({ ok: false, error: 'UNAUTHORIZED' });
        return;
      }

      try {
        const isPlatformAdmin = socket.data.user.role === ROLES.PLATFORM_ADMIN;
        const member = isPlatformAdmin
          ? true
          : await WorkspaceMember.exists({
              workspaceId,
              userId: socket.data.user._id,
            });

        if (!member) {
          ack({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        await socket.join(workspaceRoom(workspaceId));
        ack({ ok: true, workspaceId: String(workspaceId) });
      } catch {
        ack({ ok: false, error: 'INTERNAL_ERROR' });
      }
    });

    socket.on('workspace:leave', async (workspaceId) => {
      if (/^[a-fA-F0-9]{24}$/.test(String(workspaceId || ''))) {
        await socket.leave(workspaceRoom(workspaceId));
      }
    });

    socket.on('disconnect', () => {
      logger.info('realtime disconnected', { socketId: socket.id });
    });
  });

  ioInstance = io;
  return io;
}

/**
 * Emits a lightweight cache-invalidation hint after MongoDB commits.
 * Clients must always re-fetch durable state from /api/v1.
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
