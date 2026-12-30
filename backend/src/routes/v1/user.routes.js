import { Router } from 'express';
import { ROLES } from '../../constants/roles.js';
import {
  deleteMySession,
  deleteOtherSessions,
  getMyProfile,
  getMySessions,
  getUsers,
  patchMyPassword,
  patchMyPreferences,
  patchMyProfile,
  patchUserRole,
  patchUserStatus,
} from '../../controllers/user.controller.js';
import { authenticate, requireRoles } from '../../middleware/auth.js';
import { sensitiveAuthRateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import {
  changePasswordSchema,
  listUsersQuerySchema,
  sessionIdParamsSchema,
  updatePreferencesSchema,
  updateProfileSchema,
  updateUserRoleSchema,
  updateUserStatusSchema,
  userIdParamsSchema,
} from '../../validators/user.validators.js';

export const userRouter = Router();

userRouter.use(authenticate);

userRouter.get('/me', getMyProfile);
userRouter.patch('/me', validate({ body: updateProfileSchema }), patchMyProfile);
userRouter.patch(
  '/me/preferences',
  validate({ body: updatePreferencesSchema }),
  patchMyPreferences,
);
userRouter.patch(
  '/me/password',
  sensitiveAuthRateLimiter,
  validate({ body: changePasswordSchema }),
  patchMyPassword,
);
userRouter.get('/me/sessions', getMySessions);
userRouter.delete('/me/sessions', deleteOtherSessions);
userRouter.delete(
  '/me/sessions/:sessionId',
  validate({ params: sessionIdParamsSchema }),
  deleteMySession,
);

// Admin directory & management routes
userRouter.get(
  '/',
  requireRoles(ROLES.PLATFORM_ADMIN, ROLES.WORKSPACE_ADMIN),
  validate({ query: listUsersQuerySchema }),
  getUsers,
);
userRouter.patch(
  '/:userId/role',
  requireRoles(ROLES.PLATFORM_ADMIN),
  validate({ params: userIdParamsSchema, body: updateUserRoleSchema }),
  patchUserRole,
);
userRouter.patch(
  '/:userId/status',
  requireRoles(ROLES.PLATFORM_ADMIN),
  validate({ params: userIdParamsSchema, body: updateUserStatusSchema }),
  patchUserStatus,
);
