import { redis } from '../config/redis.js';
import { logger } from '../lib/logger.js';

const PRESENCE_TTL_SEC = 180;
const KEY_PREFIX = 'collabora:presence:ws:';

// Fallback local tracking for tests / when Redis is temporarily disconnected.
const localSocketsByWorkspace = new Map();

function redisKey(workspaceId) {
  return `${KEY_PREFIX}${workspaceId}`;
}

function canUseRedis() {
  return redis && redis.status === 'ready';
}

function summarizeRecords(records) {
  const byUser = new Map();

  for (const record of records) {
    if (!record || !record.userId) continue;
    const existing = byUser.get(record.userId);
    if (!existing) {
      byUser.set(record.userId, {
        userId: record.userId,
        fullName: record.fullName,
        email: record.email,
        avatarUrl: record.avatarUrl || '',
        workspaceRole: record.workspaceRole || 'member',
        problemId: record.problemId || null,
        typingInProblemId: record.typingInProblemId || null,
        connections: 1,
        lastSeenAt: record.updatedAt,
      });
    } else {
      existing.connections += 1;
      if (record.problemId) existing.problemId = record.problemId;
      if (record.typingInProblemId) {
        existing.typingInProblemId = record.typingInProblemId;
      }
      if (record.updatedAt > existing.lastSeenAt) {
        existing.lastSeenAt = record.updatedAt;
      }
    }
  }

  return Array.from(byUser.values());
}

export async function setSocketPresence(workspaceId, socketId, data) {
  const wsId = String(workspaceId);
  const record = {
    socketId,
    userId: String(data.userId),
    fullName: data.fullName,
    email: data.email,
    avatarUrl: data.avatarUrl || '',
    workspaceRole: data.workspaceRole || 'member',
    problemId: data.problemId ? String(data.problemId) : null,
    typingInProblemId: data.typingInProblemId ? String(data.typingInProblemId) : null,
    updatedAt: new Date().toISOString(),
  };

  if (canUseRedis()) {
    try {
      const key = redisKey(wsId);
      await redis.hset(key, socketId, JSON.stringify(record));
      await redis.expire(key, PRESENCE_TTL_SEC);
      return record;
    } catch (error) {
      logger.warn('Redis presence write failed; using local map', {
        message: error.message,
      });
    }
  }

  if (!localSocketsByWorkspace.has(wsId)) {
    localSocketsByWorkspace.set(wsId, new Map());
  }
  localSocketsByWorkspace.get(wsId).set(socketId, record);
  return record;
}

export async function updateSocketPresence(workspaceId, socketId, patch) {
  const wsId = String(workspaceId);

  if (canUseRedis()) {
    try {
      const key = redisKey(wsId);
      const raw = await redis.hget(key, socketId);
      if (raw) {
        const current = JSON.parse(raw);
        const next = {
          ...current,
          ...patch,
          updatedAt: new Date().toISOString(),
        };
        await redis.hset(key, socketId, JSON.stringify(next));
        await redis.expire(key, PRESENCE_TTL_SEC);
        return next;
      }
    } catch (error) {
      logger.warn('Redis presence update failed', { message: error.message });
    }
  }

  const wsMap = localSocketsByWorkspace.get(wsId);
  const existing = wsMap?.get(socketId);
  if (!existing) return null;
  const next = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  wsMap.set(socketId, next);
  return next;
}

export async function removeSocketPresence(workspaceId, socketId) {
  const wsId = String(workspaceId);

  if (canUseRedis()) {
    try {
      await redis.hdel(redisKey(wsId), socketId);
    } catch (error) {
      logger.warn('Redis presence remove failed', { message: error.message });
    }
  }

  const wsMap = localSocketsByWorkspace.get(wsId);
  if (wsMap) {
    wsMap.delete(socketId);
    if (wsMap.size === 0) {
      localSocketsByWorkspace.delete(wsId);
    }
  }
}

export async function getWorkspacePresence(workspaceId) {
  const wsId = String(workspaceId);

  if (canUseRedis()) {
    try {
      const raw = await redis.hgetall(redisKey(wsId));
      const now = Date.now();
      const staleIds = [];
      const records = [];

      for (const [socketId, payload] of Object.entries(raw || {})) {
        try {
          const parsed = JSON.parse(payload);
          const ageSec = (now - new Date(parsed.updatedAt).getTime()) / 1000;
          if (ageSec > PRESENCE_TTL_SEC) {
            staleIds.push(socketId);
          } else {
            records.push(parsed);
          }
        } catch {
          staleIds.push(socketId);
        }
      }

      if (staleIds.length > 0) {
        await redis.hdel(redisKey(wsId), ...staleIds);
      }

      return summarizeRecords(records);
    } catch (error) {
      logger.warn('Redis presence read failed; using local map', {
        message: error.message,
      });
    }
  }

  const wsMap = localSocketsByWorkspace.get(wsId);
  return wsMap ? summarizeRecords(Array.from(wsMap.values())) : [];
}
