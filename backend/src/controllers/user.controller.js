import { sendData } from '../http/respond.js';
import { setRefreshCookie } from '../lib/cookies.js';
import {
  changeUserPassword,
  listUserSessions,
  listUsers,
  revokeOtherSessions,
  revokeSingleSession,
  updateUserPreferences,
  updateUserProfile,
  updateUserRole,
  updateUserStatus,
} from '../services/userService.js';

export async function getMyProfile(req, res) {
  sendData(res, {
    user: req.user.toSafeJSON(),
    sessionId: req.sessionId,
  });
}

export async function patchMyProfile(req, res, next) {
  try {
    const user = await updateUserProfile(req.user, req.validatedBody);
    sendData(res, { user });
  } catch (error) {
    next(error);
  }
}

export async function patchMyPreferences(req, res, next) {
  try {
    const user = await updateUserPreferences(req.user, req.validatedBody);
    sendData(res, { user });
  } catch (error) {
    next(error);
  }
}

export async function patchMyPassword(req, res, next) {
  try {
    const result = await changeUserPassword(
      req.user._id,
      req.sessionId,
      req.validatedBody,
    );
    setRefreshCookie(res, result.refreshToken, result.refreshTtlMs);
    sendData(res, {
      message: 'Password updated successfully.',
      revokedSessions: result.revokedSessions,
      accessToken: result.accessToken,
      sessionId: result.sessionId,
      expiresIn: result.expiresIn,
      user: result.user,
    });
  } catch (error) {
    next(error);
  }
}

export async function getMySessions(req, res, next) {
  try {
    const sessions = await listUserSessions(req.user._id, req.sessionId);
    sendData(res, { sessions });
  } catch (error) {
    next(error);
  }
}

export async function deleteMySession(req, res, next) {
  try {
    const result = await revokeSingleSession(req.user._id, req.validatedParams.sessionId);
    sendData(res, result);
  } catch (error) {
    next(error);
  }
}

export async function deleteOtherSessions(req, res, next) {
  try {
    const result = await revokeOtherSessions(req.user._id, req.sessionId);
    sendData(res, result);
  } catch (error) {
    next(error);
  }
}

export async function getUsers(req, res, next) {
  try {
    const result = await listUsers(req.validatedQuery);
    sendData(res, result);
  } catch (error) {
    next(error);
  }
}

export async function patchUserRole(req, res, next) {
  try {
    const user = await updateUserRole(
      req.user._id,
      req.validatedParams.userId,
      req.validatedBody.role,
    );
    sendData(res, { user });
  } catch (error) {
    next(error);
  }
}

export async function patchUserStatus(req, res, next) {
  try {
    const user = await updateUserStatus(
      req.user._id,
      req.validatedParams.userId,
      req.validatedBody.status,
    );
    sendData(res, { user });
  } catch (error) {
    next(error);
  }
}
