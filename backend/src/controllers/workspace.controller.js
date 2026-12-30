import { sendData } from '../http/respond.js';
import {
  acceptInvitation,
  archiveWorkspace,
  createInvitation,
  createWorkspace,
  listPendingInvitations,
  listWorkspaceActivity,
  listWorkspaceMembers,
  listWorkspacesForUser,
  removeWorkspaceMember,
  revokeInvitation,
  updateMemberRole,
  updateWorkspace,
} from '../services/workspaceService.js';

export async function getWorkspaces(req, res, next) {
  try {
    const workspaces = await listWorkspacesForUser(req.user, req.validatedQuery);
    sendData(res, { workspaces });
  } catch (error) {
    next(error);
  }
}

export async function postWorkspace(req, res, next) {
  try {
    const workspace = await createWorkspace(req.user, req.validatedBody);
    sendData(res, { workspace }, 201);
  } catch (error) {
    next(error);
  }
}

export async function getWorkspace(req, res) {
  sendData(res, { workspace: req.workspace.toSafeJSON(req.workspaceRole) });
}

export async function patchWorkspace(req, res, next) {
  try {
    const workspace = await updateWorkspace(
      req.workspace,
      req.user,
      req.validatedBody,
      req.workspaceRole,
    );
    sendData(res, { workspace });
  } catch (error) {
    next(error);
  }
}

export async function deleteWorkspace(req, res, next) {
  try {
    const workspace = await archiveWorkspace(req.workspace, req.user);
    sendData(res, { workspace });
  } catch (error) {
    next(error);
  }
}

export async function getMembers(req, res, next) {
  try {
    const members = await listWorkspaceMembers(req.workspace._id);
    sendData(res, { members });
  } catch (error) {
    next(error);
  }
}

export async function postInvitation(req, res, next) {
  try {
    const invitation = await createInvitation(
      req.workspace,
      req.user,
      req.workspaceRole,
      req.validatedBody,
    );
    sendData(res, { invitation }, 201);
  } catch (error) {
    next(error);
  }
}

export async function getInvitations(req, res, next) {
  try {
    const invitations = await listPendingInvitations(req.workspace._id);
    sendData(res, { invitations });
  } catch (error) {
    next(error);
  }
}

export async function deleteInvitation(req, res, next) {
  try {
    const invitation = await revokeInvitation(
      req.workspace._id,
      req.validatedParams.invitationId,
      req.user,
    );
    sendData(res, { invitation });
  } catch (error) {
    next(error);
  }
}

export async function postAcceptInvitation(req, res, next) {
  try {
    const workspace = await acceptInvitation(req.user, req.validatedBody.token);
    sendData(res, { workspace });
  } catch (error) {
    next(error);
  }
}

export async function patchMemberRole(req, res, next) {
  try {
    const member = await updateMemberRole(
      req.workspace,
      req.validatedParams.memberId,
      req.validatedBody.role,
      req.user,
    );
    sendData(res, { member });
  } catch (error) {
    next(error);
  }
}

export async function deleteMember(req, res, next) {
  try {
    const result = await removeWorkspaceMember(
      req.workspace,
      req.validatedParams.memberId,
      req.user,
      req.workspaceRole,
    );
    sendData(res, result);
  } catch (error) {
    next(error);
  }
}

export async function getActivity(req, res, next) {
  try {
    const result = await listWorkspaceActivity(req.workspace._id, req.validatedQuery);
    sendData(res, result);
  } catch (error) {
    next(error);
  }
}
