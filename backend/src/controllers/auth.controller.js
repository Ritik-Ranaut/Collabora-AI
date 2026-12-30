import { sendData } from '../http/respond.js';
import {
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
} from '../lib/cookies.js';
import { getClientIp } from '../lib/device.js';
import {
  loginUser,
  logoutSession,
  refreshSession,
  registerUser,
  requestPasswordReset,
  resendVerificationEmail,
  resetPassword,
  revokeAllUserSessions,
  verifyEmailAddress,
} from '../services/authService.js';
import { verifyAccessToken } from '../services/tokenService.js';

function sessionMeta(req) {
  return {
    userAgent: req.get('user-agent') || '',
    ipAddress: getClientIp(req),
  };
}

function respondWithSession(res, sessionResult, statusCode = 200) {
  setRefreshCookie(res, sessionResult.refreshToken, sessionResult.refreshTtlMs);
  sendData(
    res,
    {
      user: sessionResult.user,
      accessToken: sessionResult.accessToken,
      sessionId: sessionResult.sessionId,
      expiresIn: sessionResult.expiresIn,
    },
    statusCode,
  );
}

export async function register(req, res, next) {
  try {
    const result = await registerUser(req.validatedBody, sessionMeta(req));
    respondWithSession(res, result, 201);
  } catch (error) {
    next(error);
  }
}

export async function login(req, res, next) {
  try {
    const result = await loginUser(req.validatedBody, sessionMeta(req));
    respondWithSession(res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function refresh(req, res, next) {
  try {
    const cookieToken = readRefreshCookie(req);
    const result = await refreshSession(cookieToken, sessionMeta(req));
    respondWithSession(res, result, 200);
  } catch (error) {
    clearRefreshCookie(res);
    next(error);
  }
}

export async function logout(req, res, next) {
  try {
    const refreshToken = readRefreshCookie(req);
    let sessionId = null;

    const authHeader = req.get('authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      try {
        const payload = verifyAccessToken(authHeader.slice(7).trim());
        sessionId = payload.sid;
      } catch {
        sessionId = null;
      }
    }

    await logoutSession({ refreshToken, sessionId });
    clearRefreshCookie(res);
    sendData(res, { loggedOut: true });
  } catch (error) {
    next(error);
  }
}

export async function logoutAll(req, res, next) {
  try {
    const revokedSessions = await revokeAllUserSessions(req.user._id, 'logout_all');
    clearRefreshCookie(res);
    sendData(res, { loggedOut: true, revokedSessions });
  } catch (error) {
    next(error);
  }
}

export async function me(req, res) {
  sendData(res, {
    user: req.user.toSafeJSON(),
    sessionId: req.sessionId,
  });
}

export async function verifyEmail(req, res, next) {
  try {
    const user = await verifyEmailAddress(req.validatedBody.token);
    sendData(res, { verified: true, user });
  } catch (error) {
    next(error);
  }
}

export async function resendVerification(req, res, next) {
  try {
    const result = await resendVerificationEmail(req.user);
    sendData(res, {
      sent: !result.alreadyVerified,
      alreadyVerified: result.alreadyVerified,
      message: result.alreadyVerified
        ? 'Your email address is already verified.'
        : 'Verification link sent to your email address.',
    });
  } catch (error) {
    next(error);
  }
}

export async function forgotPassword(req, res, next) {
  try {
    await requestPasswordReset(req.validatedBody.email);
    sendData(res, {
      message:
        'If an account exists for that email, a password reset link has been sent.',
    });
  } catch (error) {
    next(error);
  }
}

export async function resetPasswordHandler(req, res, next) {
  try {
    await resetPassword(req.validatedBody);
    clearRefreshCookie(res);
    sendData(res, {
      message: 'Your password has been reset. Please sign in with your new password.',
    });
  } catch (error) {
    next(error);
  }
}
