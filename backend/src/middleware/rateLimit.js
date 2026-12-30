import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { sendError } from '../http/respond.js';

function createLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => {
      sendError(res, 429, 'RATE_LIMITED', message, req.id);
    },
  });
}

export const authRateLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.authMax,
  message: 'Too many authentication attempts. Please try again later.',
});

export const sensitiveAuthRateLimiter = createLimiter({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.sensitiveMax,
  message: 'Too many requests for this sensitive action. Please try again later.',
});
