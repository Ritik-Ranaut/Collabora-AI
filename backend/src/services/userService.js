import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { ROLES, USER_STATUS } from '../constants/roles.js';
import { AppError } from '../http/appError.js';
import { sha256 } from '../lib/crypto.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { revokeAllUserSessions } from './authService.js';
import {
  getAccessTtlMs,
  getRefreshTtlMs,
  signAccessToken,
  signRefreshToken,
} from './tokenService.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function updateUserProfile(user, updates) {
  const allowedFields = [
    'fullName',
    'avatarUrl',
    'bio',
    'skills',
    'interests',
    'professionalRole',
  ];

  for (const field of allowedFields) {
    if (updates[field] !== undefined) {
      user[field] = updates[field];
    }
  }

  await user.save();
  return user.toSafeJSON();
}

export async function updateUserPreferences(user, updates) {
  const allowedFields = [
    'theme',
    'emailNotifications',
    'productUpdates',
    'timezone',
    'language',
  ];

  if (!user.preferences) {
    user.preferences = {};
  }

  for (const field of allowedFields) {
    if (updates[field] !== undefined) {
      user.preferences[field] = updates[field];
    }
  }

  user.markModified('preferences');
  await user.save();
  return user.toSafeJSON();
}

export async function changeUserPassword(userId, currentSessionId, payload) {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const valid = await bcrypt.compare(payload.currentPassword, user.passwordHash);
  if (!valid) {
    throw new AppError(400, 'INVALID_PASSWORD', 'Current password is incorrect');
  }

  user.passwordHash = await bcrypt.hash(payload.newPassword, env.bcryptRounds);
  user.passwordChangedAt = new Date();
  await user.save();

  const result = await Session.updateMany(
    {
      userId: user._id,
      _id: { $ne: currentSessionId },
      revokedAt: null,
    },
    { $set: { revokedAt: new Date(), revokedReason: 'password_change' } },
  );

  // Rotate the current session's tokens so this device stays signed in cleanly
  // while every prior access/refresh token is invalidated by passwordChangedAt.
  const refreshTtlMs = getRefreshTtlMs();
  const refreshToken = signRefreshToken({
    userId: user._id,
    sessionId: currentSessionId,
  });
  const currentSession = await Session.findOne({
    _id: currentSessionId,
    userId: user._id,
    revokedAt: null,
  }).select('+refreshTokenHash +previousTokenHash');

  if (currentSession) {
    currentSession.previousTokenHash = currentSession.refreshTokenHash;
    currentSession.refreshTokenHash = sha256(refreshToken);
    currentSession.lastUsedAt = new Date();
    currentSession.expiresAt = new Date(Date.now() + refreshTtlMs);
    await currentSession.save();
  }

  const accessToken = signAccessToken({
    userId: user._id,
    role: user.role,
    sessionId: currentSessionId,
  });

  return {
    revokedSessions: result.modifiedCount || 0,
    accessToken,
    refreshToken,
    refreshTtlMs,
    sessionId: String(currentSessionId),
    expiresIn: Math.floor(getAccessTtlMs() / 1000),
    user: user.toSafeJSON(),
  };
}

export async function listUserSessions(userId, currentSessionId) {
  const sessions = await Session.find({
    userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  }).sort({ lastUsedAt: -1 });

  return sessions.map((session) => session.toSafeJSON(currentSessionId));
}

export async function revokeSingleSession(userId, sessionId) {
  const session = await Session.findOneAndUpdate(
    { _id: sessionId, userId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'revoked_by_user' } },
    { new: true },
  );

  if (!session) {
    throw new AppError(404, 'NOT_FOUND', 'Active session not found');
  }

  return { revokedSessionId: String(session._id) };
}

export async function revokeOtherSessions(userId, currentSessionId) {
  const result = await Session.updateMany(
    {
      userId,
      _id: { $ne: currentSessionId },
      revokedAt: null,
    },
    { $set: { revokedAt: new Date(), revokedReason: 'revoked_by_user' } },
  );

  return { revokedSessions: result.modifiedCount || 0 };
}

export async function listUsers({ search, role, status, page = 1, limit = 20 }) {
  const filter = {};

  if (role) {
    filter.role = role;
  }

  if (status) {
    filter.status = status;
  }

  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [
      { fullName: pattern },
      { email: pattern },
      { professionalRole: pattern },
    ];
  }

  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);

  return {
    users: items.map((user) => user.toDirectoryJSON()),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function updateUserRole(actorId, targetUserId, nextRole) {
  if (String(actorId) === String(targetUserId) && nextRole !== ROLES.PLATFORM_ADMIN) {
    throw new AppError(
      400,
      'CANNOT_DEMOTE_SELF',
      'Platform admins cannot remove their own admin role',
    );
  }

  const target = await User.findById(targetUserId);
  if (!target) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  target.role = nextRole;
  await target.save();

  return target.toDirectoryJSON();
}

export async function updateUserStatus(actorId, targetUserId, nextStatus) {
  if (String(actorId) === String(targetUserId) && nextStatus === USER_STATUS.SUSPENDED) {
    throw new AppError(400, 'CANNOT_SUSPEND_SELF', 'You cannot suspend your own account');
  }

  const target = await User.findById(targetUserId);
  if (!target) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  target.status = nextStatus;
  await target.save();

  if (nextStatus === USER_STATUS.SUSPENDED) {
    await revokeAllUserSessions(target._id, 'account_suspended');
  }

  return target.toDirectoryJSON();
}
