import { Router } from 'express';
import {
  forgotPassword,
  login,
  logout,
  logoutAll,
  me,
  refresh,
  register,
  resendVerification,
  resetPasswordHandler,
  verifyEmail,
} from '../../controllers/auth.controller.js';
import { authenticate } from '../../middleware/auth.js';
import { authRateLimiter, sensitiveAuthRateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '../../validators/auth.validators.js';

export const authRouter = Router();

authRouter.post(
  '/register',
  sensitiveAuthRateLimiter,
  validate({ body: registerSchema }),
  register,
);
authRouter.post('/login', authRateLimiter, validate({ body: loginSchema }), login);
authRouter.post('/refresh', authRateLimiter, refresh);
authRouter.post('/logout', logout);
authRouter.post('/logout-all', authenticate, logoutAll);
authRouter.get('/me', authenticate, me);
authRouter.post(
  '/verify-email',
  authRateLimiter,
  validate({ body: verifyEmailSchema }),
  verifyEmail,
);
authRouter.post(
  '/resend-verification',
  sensitiveAuthRateLimiter,
  authenticate,
  resendVerification,
);
authRouter.post(
  '/forgot-password',
  sensitiveAuthRateLimiter,
  validate({ body: forgotPasswordSchema }),
  forgotPassword,
);
authRouter.post(
  '/reset-password',
  sensitiveAuthRateLimiter,
  validate({ body: resetPasswordSchema }),
  resetPasswordHandler,
);
