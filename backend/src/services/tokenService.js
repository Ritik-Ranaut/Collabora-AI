import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../http/appError.js';
import { parseDurationMs } from '../lib/crypto.js';

const DEFAULT_ACCESS_MS = 15 * 60 * 1000;
const DEFAULT_REFRESH_MS = 14 * 24 * 60 * 60 * 1000;

export function getAccessTtlMs() {
  return parseDurationMs(env.jwt.accessExpiresIn, DEFAULT_ACCESS_MS);
}

export function getRefreshTtlMs() {
  return parseDurationMs(env.jwt.refreshExpiresIn, DEFAULT_REFRESH_MS);
}

export function signAccessToken({ userId, role, sessionId }) {
  return jwt.sign(
    {
      sub: String(userId),
      role,
      sid: String(sessionId),
      typ: 'access',
    },
    env.jwt.accessSecret,
    {
      algorithm: 'HS256',
      expiresIn: env.jwt.accessExpiresIn,
      issuer: 'collabora-ai',
      audience: 'collabora-api',
      jwtid: randomUUID(),
    },
  );
}

export function signRefreshToken({ userId, sessionId }) {
  return jwt.sign(
    {
      sub: String(userId),
      sid: String(sessionId),
      typ: 'refresh',
    },
    env.jwt.refreshSecret,
    {
      algorithm: 'HS256',
      expiresIn: env.jwt.refreshExpiresIn,
      issuer: 'collabora-ai',
      audience: 'collabora-auth',
      jwtid: randomUUID(),
    },
  );
}

export function verifyAccessToken(token) {
  try {
    const payload = jwt.verify(token, env.jwt.accessSecret, {
      algorithms: ['HS256'],
      issuer: 'collabora-ai',
      audience: 'collabora-api',
    });

    if (payload.typ !== 'access' || !payload.sub || !payload.sid) {
      throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid');
    }

    return payload;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (error.name === 'TokenExpiredError') {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Access token has expired');
    }
    throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid');
  }
}

export function verifyRefreshToken(token) {
  try {
    const payload = jwt.verify(token, env.jwt.refreshSecret, {
      algorithms: ['HS256'],
      issuer: 'collabora-ai',
      audience: 'collabora-auth',
    });

    if (payload.typ !== 'refresh' || !payload.sub || !payload.sid) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid');
    }

    return payload;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (error.name === 'TokenExpiredError') {
      throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token has expired');
    }
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid');
  }
}
