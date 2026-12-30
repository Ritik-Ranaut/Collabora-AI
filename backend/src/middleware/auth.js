import { USER_STATUS } from '../constants/roles.js';
import { AppError } from '../http/appError.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import { verifyAccessToken } from '../services/tokenService.js';

function extractBearerToken(req) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return null;
  }
  return token.trim();
}

export async function authenticate(req, _res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required');
    }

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

    if (!user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Account no longer exists');
    }

    if (user.status !== USER_STATUS.ACTIVE) {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended');
    }

    if (!session) {
      throw new AppError(
        401,
        'SESSION_REVOKED',
        'Session has expired or been revoked. Please sign in again.',
      );
    }

    if (
      user.passwordChangedAt &&
      payload.iat * 1000 < user.passwordChangedAt.getTime() - 1000
    ) {
      throw new AppError(
        401,
        'TOKEN_INVALIDATED',
        'Password was recently changed. Please sign in again.',
      );
    }

    req.user = user;
    req.sessionId = String(session._id);
    req.authPayload = payload;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          'You do not have permission to perform this action',
        ),
      );
      return;
    }

    next();
  };
}
