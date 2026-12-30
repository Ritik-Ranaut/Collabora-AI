import { env } from '../config/env.js';

export function setRefreshCookie(res, token, maxAgeMs) {
  res.cookie(env.cookie.refreshName, token, {
    httpOnly: true,
    secure: env.cookie.secure,
    sameSite: env.cookie.sameSite,
    path: env.cookie.path,
    maxAge: maxAgeMs,
  });
}

export function clearRefreshCookie(res) {
  res.clearCookie(env.cookie.refreshName, {
    httpOnly: true,
    secure: env.cookie.secure,
    sameSite: env.cookie.sameSite,
    path: env.cookie.path,
  });
}

export function readRefreshCookie(req) {
  const value = req.cookies?.[env.cookie.refreshName];
  return typeof value === 'string' && value.length > 0 ? value : null;
}
