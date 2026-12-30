import { ROLES } from '../constants/roles.js';
import { WORKSPACE_ROLES } from '../constants/workspace.js';
import { AppError } from '../http/appError.js';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';

export async function loadWorkspaceMembership(req, _res, next) {
  try {
    const workspaceId = req.validatedParams?.workspaceId || req.params.workspaceId;
    const workspace = await Workspace.findById(workspaceId);

    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace not found');
    }

    const membership = await WorkspaceMember.findOne({
      workspaceId: workspace._id,
      userId: req.user._id,
    });

    const isPlatformAdmin = req.user.role === ROLES.PLATFORM_ADMIN;

    if (!membership && !isPlatformAdmin) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this workspace');
    }

    req.workspace = workspace;
    req.workspaceMember = membership;
    // Platform admins retain administrative access even without explicit membership.
    req.workspaceRole = membership?.role || WORKSPACE_ROLES.ADMIN;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireWorkspaceRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (req.user?.role === ROLES.PLATFORM_ADMIN) {
      next();
      return;
    }

    if (!req.workspaceRole || !allowedRoles.includes(req.workspaceRole)) {
      next(
        new AppError(403, 'FORBIDDEN', 'Your workspace role does not allow this action'),
      );
      return;
    }

    next();
  };
}
