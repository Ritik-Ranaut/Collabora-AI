import { Router } from 'express';
import { WORKSPACE_ROLES } from '../../constants/workspace.js';
import {
  deleteCommentHandler,
  getComments,
  patchComment,
  postComment,
  postCommentReaction,
} from '../../controllers/comment.controller.js';
import {
  deleteEvidenceHandler,
  downloadEvidence,
  getEvidence,
  patchEvidence,
  postEvidence,
} from '../../controllers/evidence.controller.js';
import {
  deleteProblemHandler,
  getProblem,
  getProblems,
  patchProblem,
  postProblem,
} from '../../controllers/problem.controller.js';
import {
  deleteInvitation,
  deleteMember,
  deleteWorkspace,
  getActivity,
  getInvitations,
  getMembers,
  getWorkspace,
  getWorkspaces,
  patchMemberRole,
  patchWorkspace,
  postInvitation,
  postWorkspace,
} from '../../controllers/workspace.controller.js';
import { authenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import {
  loadWorkspaceMembership,
  requireWorkspaceRoles,
} from '../../middleware/workspaceAuth.js';
import { optionalEvidenceUpload } from '../../services/storageService.js';
import {
  commentParamsSchema,
  commentReactionSchema,
  createCommentSchema,
  createInvitationSchema,
  createProblemSchema,
  createWorkspaceSchema,
  docParamsSchema,
  evidenceParamsSchema,
  invitationParamsSchema,
  listActivityQuerySchema,
  listProblemsQuerySchema,
  listWorkspacesQuerySchema,
  memberParamsSchema,
  problemParamsSchema,
  updateEvidenceSchema,
  updateMemberRoleSchema,
  updateProblemSchema,
  updateWorkspaceSchema,
  workspaceIdParamsSchema,
} from '../../validators/workspace.validators.js';

import {
  getEvents,
  getTopology,
  getWorkflow,
  getWorkflows,
  postCancelWorkflow,
  postPauseWorkflow,
  postResumeWorkflow,
  postRetryWorkflow,
  postWorkflow,
} from '../../controllers/workflow.controller.js';
import {
  listWorkflowEventsQuerySchema,
  listWorkflowsQuerySchema,
  resumeWorkflowBodySchema,
  startWorkflowBodySchema,
  workflowParamsSchema,
} from '../../validators/workflow.validators.js';
import { sendData } from '../../http/respond.js';
import { getWorkspacePresence } from '../../realtime/presenceStore.js';
import { getDocSnapshotMeta } from '../../realtime/yjsManager.js';

export const workspaceRouter = Router();

workspaceRouter.use(authenticate);

workspaceRouter.get('/', validate({ query: listWorkspacesQuerySchema }), getWorkspaces);
workspaceRouter.post('/', validate({ body: createWorkspaceSchema }), postWorkspace);

workspaceRouter.get(
  '/:workspaceId',
  validate({ params: workspaceIdParamsSchema }),
  loadWorkspaceMembership,
  getWorkspace,
);
workspaceRouter.patch(
  '/:workspaceId',
  validate({ params: workspaceIdParamsSchema, body: updateWorkspaceSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN),
  patchWorkspace,
);
workspaceRouter.delete(
  '/:workspaceId',
  validate({ params: workspaceIdParamsSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN),
  deleteWorkspace,
);

// Members & Invitations
workspaceRouter.get(
  '/:workspaceId/members',
  validate({ params: workspaceIdParamsSchema }),
  loadWorkspaceMembership,
  getMembers,
);
workspaceRouter.patch(
  '/:workspaceId/members/:memberId/role',
  validate({ params: memberParamsSchema, body: updateMemberRoleSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN),
  patchMemberRole,
);
workspaceRouter.delete(
  '/:workspaceId/members/:memberId',
  validate({ params: memberParamsSchema }),
  loadWorkspaceMembership,
  deleteMember,
);
workspaceRouter.post(
  '/:workspaceId/invitations',
  validate({ params: workspaceIdParamsSchema, body: createInvitationSchema }),
  loadWorkspaceMembership,
  postInvitation,
);
workspaceRouter.get(
  '/:workspaceId/invitations',
  validate({ params: workspaceIdParamsSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN),
  getInvitations,
);
workspaceRouter.delete(
  '/:workspaceId/invitations/:invitationId',
  validate({ params: invitationParamsSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN),
  deleteInvitation,
);

// Activity feed
workspaceRouter.get(
  '/:workspaceId/activity',
  validate({ params: workspaceIdParamsSchema, query: listActivityQuerySchema }),
  loadWorkspaceMembership,
  getActivity,
);

// Problems
workspaceRouter.get(
  '/:workspaceId/problems',
  validate({ params: workspaceIdParamsSchema, query: listProblemsQuerySchema }),
  loadWorkspaceMembership,
  getProblems,
);
workspaceRouter.post(
  '/:workspaceId/problems',
  validate({ params: workspaceIdParamsSchema, body: createProblemSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  postProblem,
);
workspaceRouter.get(
  '/:workspaceId/problems/:problemId',
  validate({ params: problemParamsSchema }),
  loadWorkspaceMembership,
  getProblem,
);
workspaceRouter.patch(
  '/:workspaceId/problems/:problemId',
  validate({ params: problemParamsSchema, body: updateProblemSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  patchProblem,
);
workspaceRouter.delete(
  '/:workspaceId/problems/:problemId',
  validate({ params: problemParamsSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  deleteProblemHandler,
);

// Evidence (supports both JSON note/URL and multipart file upload)
workspaceRouter.get(
  '/:workspaceId/problems/:problemId/evidence',
  validate({ params: problemParamsSchema }),
  loadWorkspaceMembership,
  getEvidence,
);
workspaceRouter.post(
  '/:workspaceId/problems/:problemId/evidence',
  validate({ params: problemParamsSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  optionalEvidenceUpload,
  postEvidence,
);
workspaceRouter.get(
  '/:workspaceId/problems/:problemId/evidence/:evidenceId/download',
  validate({ params: evidenceParamsSchema }),
  loadWorkspaceMembership,
  downloadEvidence,
);
workspaceRouter.patch(
  '/:workspaceId/problems/:problemId/evidence/:evidenceId',
  validate({ params: evidenceParamsSchema, body: updateEvidenceSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  patchEvidence,
);
workspaceRouter.delete(
  '/:workspaceId/problems/:problemId/evidence/:evidenceId',
  validate({ params: evidenceParamsSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  deleteEvidenceHandler,
);

// Comments
workspaceRouter.get(
  '/:workspaceId/problems/:problemId/comments',
  validate({ params: problemParamsSchema }),
  loadWorkspaceMembership,
  getComments,
);
workspaceRouter.post(
  '/:workspaceId/problems/:problemId/comments',
  validate({ params: problemParamsSchema, body: createCommentSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  postComment,
);
workspaceRouter.patch(
  '/:workspaceId/problems/:problemId/comments/:commentId',
  validate({ params: commentParamsSchema, body: createCommentSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  patchComment,
);
workspaceRouter.delete(
  '/:workspaceId/problems/:problemId/comments/:commentId',
  validate({ params: commentParamsSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  deleteCommentHandler,
);
workspaceRouter.post(
  '/:workspaceId/problems/:problemId/comments/:commentId/reactions',
  validate({ params: commentParamsSchema, body: commentReactionSchema }),
  loadWorkspaceMembership,
  postCommentReaction,
);

// Workspace presence snapshot (Redis-backed online members)
workspaceRouter.get(
  '/:workspaceId/presence',
  validate({ params: workspaceIdParamsSchema }),
  loadWorkspaceMembership,
  async (req, res, next) => {
    try {
      const online = await getWorkspacePresence(req.workspace._id);
      sendData(res, { online });
    } catch (error) {
      next(error);
    }
  },
);

// Multi-agent AI Workflows (Control Room)
workspaceRouter.get(
  '/:workspaceId/workflows/topology',
  validate({ params: workspaceIdParamsSchema }),
  loadWorkspaceMembership,
  getTopology,
);
workspaceRouter.get(
  '/:workspaceId/workflows',
  validate({ params: workspaceIdParamsSchema, query: listWorkflowsQuerySchema }),
  loadWorkspaceMembership,
  getWorkflows,
);
workspaceRouter.post(
  '/:workspaceId/workflows',
  validate({ params: workspaceIdParamsSchema, body: startWorkflowBodySchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  postWorkflow,
);
workspaceRouter.get(
  '/:workspaceId/workflows/:workflowId',
  validate({ params: workflowParamsSchema }),
  loadWorkspaceMembership,
  getWorkflow,
);
workspaceRouter.get(
  '/:workspaceId/workflows/:workflowId/events',
  validate({ params: workflowParamsSchema, query: listWorkflowEventsQuerySchema }),
  loadWorkspaceMembership,
  getEvents,
);
workspaceRouter.post(
  '/:workspaceId/workflows/:workflowId/pause',
  validate({ params: workflowParamsSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  postPauseWorkflow,
);
workspaceRouter.post(
  '/:workspaceId/workflows/:workflowId/resume',
  validate({ params: workflowParamsSchema, body: resumeWorkflowBodySchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  postResumeWorkflow,
);
workspaceRouter.post(
  '/:workspaceId/workflows/:workflowId/cancel',
  validate({ params: workflowParamsSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  postCancelWorkflow,
);
workspaceRouter.post(
  '/:workspaceId/workflows/:workflowId/retry',
  validate({ params: workflowParamsSchema }),
  loadWorkspaceMembership,
  requireWorkspaceRoles(WORKSPACE_ROLES.ADMIN, WORKSPACE_ROLES.MEMBER),
  postRetryWorkflow,
);

// Durable Yjs collaborative document snapshot fallback
workspaceRouter.get(
  '/:workspaceId/problems/:problemId/docs/:docKey',
  validate({ params: docParamsSchema }),
  loadWorkspaceMembership,
  async (req, res, next) => {
    try {
      const doc = await getDocSnapshotMeta({
        workspaceId: req.workspace._id,
        problemId: req.validatedParams.problemId,
        docKey: req.validatedParams.docKey,
      });
      sendData(res, { doc });
    } catch (error) {
      next(error);
    }
  },
);
