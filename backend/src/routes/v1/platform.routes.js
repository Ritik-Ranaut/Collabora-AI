import { Router } from 'express';
import {
  getAllAccessibleEvidence,
  getAllAccessibleProblems,
  getDashboardSummary,
  getMyNotifications,
  getUnreadCount,
  patchNotificationRead,
  postReadAllNotifications,
} from '../../controllers/dashboard.controller.js';
import { postAcceptInvitation } from '../../controllers/workspace.controller.js';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import {
  acceptInvitationSchema,
  notificationIdParamsSchema,
} from '../../validators/workspace.validators.js';

export const platformRouter = Router();

platformRouter.post(
  '/invitations/accept',
  authenticate,
  validate({ body: acceptInvitationSchema }),
  postAcceptInvitation,
);
platformRouter.get('/dashboard/summary', authenticate, getDashboardSummary);
platformRouter.get('/problems', authenticate, getAllAccessibleProblems);
platformRouter.get('/evidence', authenticate, getAllAccessibleEvidence);
platformRouter.get('/notifications', authenticate, getMyNotifications);
platformRouter.get('/notifications/unread-count', authenticate, getUnreadCount);
platformRouter.patch(
  '/notifications/:notificationId/read',
  authenticate,
  validate({ params: notificationIdParamsSchema }),
  patchNotificationRead,
);
platformRouter.post('/notifications/read-all', authenticate, postReadAllNotifications);
