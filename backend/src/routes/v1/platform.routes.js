import { Router } from 'express';
import {
  getAllAccessibleEvidence,
  getAllAccessibleProblems,
  getDashboardSummary,
  getMyNotifications,
} from '../../controllers/dashboard.controller.js';
import { postAcceptInvitation } from '../../controllers/workspace.controller.js';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { acceptInvitationSchema } from '../../validators/workspace.validators.js';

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
