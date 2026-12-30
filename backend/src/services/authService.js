import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { ROLES, TOKEN_PURPOSES, USER_STATUS } from '../constants/roles.js';
import { AppError } from '../http/appError.js';
import { hashesEqual, randomOpaqueToken, sha256 } from '../lib/crypto.js';
import { describeUserAgent } from '../lib/device.js';
import { AuthToken } from '../models/AuthToken.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { sendPasswordResetEmail, sendVerificationEmail } from './emailService.js';
import {
  getAccessTtlMs,
  getRefreshTtlMs,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from './tokenService.js';

const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

// Precomputed dummy hash keeps unknown-email login timing closer to valid-email checks.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  randomOpaqueToken(24),
  Math.min(env.bcryptRounds, 10),
);

async function issueOneTimeToken(userId, purpose, ttlMs) {
  await AuthToken.updateMany(
    { userId, purpose, usedAt: null },
    { $set: { usedAt: new Date() } },
  );

  const rawToken = randomOpaqueToken(32);
  await AuthToken.create({
    userId,
    purpose,
    tokenHash: sha256(rawToken),
    expiresAt: new Date(Date.now() + ttlMs),
  });

  return rawToken;
}

async function consumeOneTimeToken(rawToken, purpose) {
  const tokenHash = sha256(rawToken);
  const record = await AuthToken.findOneAndUpdate(
    {
      tokenHash,
      purpose,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { usedAt: new Date() } },
    { new: true },
  );

  if (!record) {
    throw new AppError(400, 'INVALID_TOKEN', 'Token is invalid or has expired');
  }

  return record;
}

async function createSessionForUser(user, metadata = {}) {
  const refreshTtlMs = getRefreshTtlMs();
  const expiresAt = new Date(Date.now() + refreshTtlMs);
  const userAgent = String(metadata.userAgent || '').slice(0, 300);
  const ipAddress = String(metadata.ipAddress || '').slice(0, 64);

  const session = new Session({
    userId: user._id,
    refreshTokenHash: 'pending',
    userAgent,
    deviceLabel: describeUserAgent(userAgent),
    ipAddress,
    lastUsedAt: new Date(),
    expiresAt,
  });

  const refreshToken = signRefreshToken({ userId: user._id, sessionId: session._id });
  session.refreshTokenHash = sha256(refreshToken);
  await session.save();

  const accessToken = signAccessToken({
    userId: user._id,
    role: user.role,
    sessionId: session._id,
  });

  return {
    user: user.toSafeJSON(),
    accessToken,
    refreshToken,
    refreshTtlMs,
    sessionId: String(session._id),
    expiresIn: Math.floor(getAccessTtlMs() / 1000),
  };
}

export async function registerUser({ fullName, email, password }, metadata = {}) {
  const existing = await User.findOne({ email }).lean();
  if (existing) {
    throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(password, env.bcryptRounds);
  let user;

  try {
    user = await User.create({
      fullName,
      email,
      passwordHash,
      // Public registration always creates a Workspace Member; roles are assigned by admins.
      role: ROLES.WORKSPACE_MEMBER,
      status: USER_STATUS.ACTIVE,
      lastLoginAt: new Date(),
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw error;
  }

  const verifyToken = await issueOneTimeToken(
    user._id,
    TOKEN_PURPOSES.EMAIL_VERIFICATION,
    EMAIL_VERIFY_TTL_MS,
  );
  await sendVerificationEmail({
    to: user.email,
    fullName: user.fullName,
    token: verifyToken,
  });

  return createSessionForUser(user, metadata);
}

export async function loginUser({ email, password }, metadata = {}) {
  const user = await User.findOne({ email }).select('+passwordHash');

  const passwordToCheck = user ? user.passwordHash : DUMMY_PASSWORD_HASH;
  const passwordValid = await bcrypt.compare(password, passwordToCheck);

  if (!user || !passwordValid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (user.status !== USER_STATUS.ACTIVE) {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended');
  }

  user.lastLoginAt = new Date();
  await user.save();

  return createSessionForUser(user, metadata);
}

export async function refreshSession(refreshToken, metadata = {}) {
  if (!refreshToken) {
    throw new AppError(401, 'REFRESH_TOKEN_MISSING', 'Refresh token is required');
  }

  const payload = verifyRefreshToken(refreshToken);
  const presentedHash = sha256(refreshToken);

  const session = await Session.findById(payload.sid).select(
    '+refreshTokenHash +previousTokenHash',
  );

  if (!session || String(session.userId) !== String(payload.sub)) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Session is invalid');
  }

  if (session.revokedAt) {
    throw new AppError(401, 'SESSION_REVOKED', 'Session has been revoked');
  }

  if (session.expiresAt.getTime() <= Date.now()) {
    throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Session has expired');
  }

  const matchesCurrent = hashesEqual(session.refreshTokenHash, presentedHash);
  if (!matchesCurrent) {
    const matchesPrevious =
      session.previousTokenHash && hashesEqual(session.previousTokenHash, presentedHash);

    if (matchesPrevious) {
      session.revokedAt = new Date();
      session.revokedReason = 'token_reuse_detected';
      await session.save();
      throw new AppError(
        401,
        'TOKEN_REUSE_DETECTED',
        'Refresh token reuse detected. Session has been revoked.',
      );
    }

    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid');
  }

  const user = await User.findById(session.userId);
  if (!user) {
    session.revokedAt = new Date();
    session.revokedReason = 'user_deleted';
    await session.save();
    throw new AppError(401, 'UNAUTHORIZED', 'Account no longer exists');
  }

  if (user.status !== USER_STATUS.ACTIVE) {
    session.revokedAt = new Date();
    session.revokedReason = 'account_suspended';
    await session.save();
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended');
  }

  // Rotate refresh token on every successful refresh.
  const newRefreshToken = signRefreshToken({ userId: user._id, sessionId: session._id });
  const refreshTtlMs = getRefreshTtlMs();
  const userAgent = String(metadata.userAgent || session.userAgent || '').slice(0, 300);

  session.previousTokenHash = session.refreshTokenHash;
  session.refreshTokenHash = sha256(newRefreshToken);
  session.lastUsedAt = new Date();
  session.expiresAt = new Date(Date.now() + refreshTtlMs);
  session.userAgent = userAgent;
  session.deviceLabel = describeUserAgent(userAgent);
  if (metadata.ipAddress) {
    session.ipAddress = String(metadata.ipAddress).slice(0, 64);
  }
  await session.save();

  const accessToken = signAccessToken({
    userId: user._id,
    role: user.role,
    sessionId: session._id,
  });

  return {
    user: user.toSafeJSON(),
    accessToken,
    refreshToken: newRefreshToken,
    refreshTtlMs,
    sessionId: String(session._id),
    expiresIn: Math.floor(getAccessTtlMs() / 1000),
  };
}

export async function logoutSession({ refreshToken, sessionId }) {
  let targetSessionId = sessionId || null;

  if (!targetSessionId && refreshToken) {
    try {
      const payload = verifyRefreshToken(refreshToken);
      targetSessionId = payload.sid;
    } catch {
      targetSessionId = null;
    }
  }

  if (!targetSessionId) {
    return;
  }

  await Session.updateOne(
    { _id: targetSessionId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
  );
}

export async function revokeAllUserSessions(userId, reason = 'logout_all') {
  const result = await Session.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
  return result.modifiedCount || 0;
}

export async function verifyEmailAddress(rawToken) {
  const tokenRecord = await consumeOneTimeToken(
    rawToken,
    TOKEN_PURPOSES.EMAIL_VERIFICATION,
  );
  const user = await User.findById(tokenRecord.userId);
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'Account not found');
  }

  if (!user.isEmailVerified) {
    user.isEmailVerified = true;
    user.emailVerifiedAt = new Date();
    await user.save();
  }

  return user.toSafeJSON();
}

export async function resendVerificationEmail(user) {
  if (user.isEmailVerified) {
    return { alreadyVerified: true };
  }

  const rawToken = await issueOneTimeToken(
    user._id,
    TOKEN_PURPOSES.EMAIL_VERIFICATION,
    EMAIL_VERIFY_TTL_MS,
  );
  await sendVerificationEmail({
    to: user.email,
    fullName: user.fullName,
    token: rawToken,
  });

  return { alreadyVerified: false };
}

export async function requestPasswordReset(email) {
  const user = await User.findOne({ email });
  if (!user || user.status !== USER_STATUS.ACTIVE) {
    // Always succeed silently to prevent email enumeration.
    return;
  }

  const rawToken = await issueOneTimeToken(
    user._id,
    TOKEN_PURPOSES.PASSWORD_RESET,
    PASSWORD_RESET_TTL_MS,
  );
  await sendPasswordResetEmail({
    to: user.email,
    fullName: user.fullName,
    token: rawToken,
  });
}

export async function resetPassword({ token, password }) {
  const tokenRecord = await consumeOneTimeToken(token, TOKEN_PURPOSES.PASSWORD_RESET);
  const user = await User.findById(tokenRecord.userId).select('+passwordHash');

  if (!user || user.status !== USER_STATUS.ACTIVE) {
    throw new AppError(400, 'INVALID_TOKEN', 'Token is invalid or has expired');
  }

  user.passwordHash = await bcrypt.hash(password, env.bcryptRounds);
  user.passwordChangedAt = new Date();
  await user.save();

  await revokeAllUserSessions(user._id, 'password_reset');
}
