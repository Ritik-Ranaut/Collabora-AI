import { randomBytes } from 'node:crypto';
import { ROLES } from '../constants/roles.js';
import {
  INVITATION_STATUS,
  WORKSPACE_ROLES,
  WORKSPACE_STATUS,
} from '../constants/workspace.js';
import { AppError } from '../http/appError.js';
import { randomOpaqueToken, sha256 } from '../lib/crypto.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { User } from '../models/User.js';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceInvitation } from '../models/WorkspaceInvitation.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { emitWorkspaceHint } from '../realtime/io.js';
import { recordActivity } from './activityService.js';
import { sendWorkspaceInvitationEmail } from './emailService.js';

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function slugifyName(name) {
  const base = String(name || 'workspace')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const suffix = randomBytes(3).toString('hex');
  return `${base || 'workspace'}-${suffix}`;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listWorkspacesForUser(user, { scope, status, domain, search }) {
  const isPlatformAdmin = user.role === ROLES.PLATFORM_ADMIN;
  const memberships = await WorkspaceMember.find({ userId: user._id }).lean();
  const roleByWorkspaceId = new Map(
    memberships.map((item) => [String(item.workspaceId), item.role]),
  );

  const filter = { status };
  if (domain) {
    filter.domain = domain;
  }
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: pattern }, { description: pattern }];
  }

  if (!(isPlatformAdmin && scope === 'all')) {
    filter._id = { $in: memberships.map((item) => item.workspaceId) };
  }

  const workspaces = await Workspace.find(filter).sort({ updatedAt: -1 });
  return workspaces.map((workspace) =>
    workspace.toSafeJSON(
      roleByWorkspaceId.get(String(workspace._id)) ||
        (isPlatformAdmin ? WORKSPACE_ROLES.ADMIN : null),
    ),
  );
}

export async function createWorkspace(user, input) {
  const workspace = await Workspace.create({
    name: input.name,
    slug: slugifyName(input.name),
    description: input.description || '',
    domain: input.domain || 'other',
    visibility: input.visibility || 'invite_only',
    ownerId: user._id,
    status: WORKSPACE_STATUS.ACTIVE,
    memberCount: 1,
    problemCount: 0,
  });

  await WorkspaceMember.create({
    workspaceId: workspace._id,
    userId: user._id,
    role: WORKSPACE_ROLES.ADMIN,
    invitedBy: user._id,
  });

  await recordActivity({
    workspaceId: workspace._id,
    actorId: user._id,
    action: 'workspace.created',
    summary: `${user.fullName} created workspace "${workspace.name}"`,
  });

  return workspace.toSafeJSON(WORKSPACE_ROLES.ADMIN);
}

export async function updateWorkspace(workspace, actor, updates, myRole) {
  const fields = ['name', 'description', 'domain', 'visibility'];
  for (const field of fields) {
    if (updates[field] !== undefined) {
      workspace[field] = updates[field];
    }
  }

  if (updates.settings) {
    workspace.settings = {
      allowMemberInvites:
        updates.settings.allowMemberInvites ?? workspace.settings?.allowMemberInvites,
      defaultMemberRole:
        updates.settings.defaultMemberRole ?? workspace.settings?.defaultMemberRole,
    };
    workspace.markModified('settings');
  }

  await workspace.save();

  emitWorkspaceHint(workspace._id, 'workspace:updated', {
    workspaceId: String(workspace._id),
  });
  await recordActivity({
    workspaceId: workspace._id,
    actorId: actor._id,
    action: 'workspace.updated',
    summary: `${actor.fullName} updated workspace settings`,
  });

  return workspace.toSafeJSON(myRole);
}

export async function archiveWorkspace(workspace, actor) {
  workspace.status = WORKSPACE_STATUS.ARCHIVED;
  await workspace.save();

  emitWorkspaceHint(workspace._id, 'workspace:updated', {
    workspaceId: String(workspace._id),
    status: workspace.status,
  });
  await recordActivity({
    workspaceId: workspace._id,
    actorId: actor._id,
    action: 'workspace.archived',
    summary: `${actor.fullName} archived workspace "${workspace.name}"`,
  });

  return workspace.toSafeJSON(WORKSPACE_ROLES.ADMIN);
}

export async function listWorkspaceMembers(workspaceId) {
  const members = await WorkspaceMember.find({ workspaceId })
    .populate('userId', 'fullName email avatarUrl professionalRole status')
    .sort({ joinedAt: 1 });

  return members.map((member) => member.toSafeJSON());
}

export async function createInvitation(workspace, actor, actorWorkspaceRole, input) {
  const isAdmin =
    actor.role === ROLES.PLATFORM_ADMIN || actorWorkspaceRole === WORKSPACE_ROLES.ADMIN;
  const memberInviteAllowed =
    workspace.settings?.allowMemberInvites &&
    actorWorkspaceRole === WORKSPACE_ROLES.MEMBER;

  if (!isAdmin && !memberInviteAllowed) {
    throw new AppError(403, 'FORBIDDEN', 'Only workspace admins can invite members');
  }

  // Non-admins can only invite at the workspace default role, never as admin.
  const role = isAdmin ? input.role : workspace.settings?.defaultMemberRole || 'member';

  const existingUser = await User.findOne({ email: input.email }).lean();
  if (existingUser) {
    const existingMember = await WorkspaceMember.findOne({
      workspaceId: workspace._id,
      userId: existingUser._id,
    }).lean();
    if (existingMember) {
      throw new AppError(
        409,
        'ALREADY_MEMBER',
        'This user is already a member of the workspace',
      );
    }
  }

  await WorkspaceInvitation.updateMany(
    {
      workspaceId: workspace._id,
      email: input.email,
      status: INVITATION_STATUS.PENDING,
    },
    { $set: { status: INVITATION_STATUS.REVOKED } },
  );

  const rawToken = randomOpaqueToken(32);
  const invitation = await WorkspaceInvitation.create({
    workspaceId: workspace._id,
    email: input.email,
    role,
    invitedBy: actor._id,
    tokenHash: sha256(rawToken),
    status: INVITATION_STATUS.PENDING,
    expiresAt: new Date(Date.now() + INVITE_TTL_MS),
  });

  await sendWorkspaceInvitationEmail({
    to: input.email,
    workspaceName: workspace.name,
    inviterName: actor.fullName,
    role,
    token: rawToken,
  });

  emitWorkspaceHint(workspace._id, 'workspace:updated', { reason: 'invitation_created' });
  await recordActivity({
    workspaceId: workspace._id,
    actorId: actor._id,
    action: 'member.invited',
    summary: `${actor.fullName} invited ${input.email} as ${role}`,
    metadata: { email: input.email, role },
  });

  return invitation.toSafeJSON();
}

export async function listPendingInvitations(workspaceId) {
  const invitations = await WorkspaceInvitation.find({
    workspaceId,
    status: INVITATION_STATUS.PENDING,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });

  return invitations.map((invite) => invite.toSafeJSON());
}

export async function revokeInvitation(workspaceId, invitationId, actor) {
  const invitation = await WorkspaceInvitation.findOneAndUpdate(
    {
      _id: invitationId,
      workspaceId,
      status: INVITATION_STATUS.PENDING,
    },
    { $set: { status: INVITATION_STATUS.REVOKED } },
    { new: true },
  );

  if (!invitation) {
    throw new AppError(404, 'NOT_FOUND', 'Pending invitation not found');
  }

  emitWorkspaceHint(workspaceId, 'workspace:updated', { reason: 'invitation_revoked' });
  await recordActivity({
    workspaceId,
    actorId: actor._id,
    action: 'invitation.revoked',
    summary: `${actor.fullName} revoked invitation for ${invitation.email}`,
  });

  return invitation.toSafeJSON();
}

export async function acceptInvitation(user, rawToken) {
  const tokenHash = sha256(rawToken);
  const invitation = await WorkspaceInvitation.findOne({
    tokenHash,
    status: INVITATION_STATUS.PENDING,
    expiresAt: { $gt: new Date() },
  });

  if (!invitation) {
    throw new AppError(400, 'INVALID_TOKEN', 'Invitation is invalid or has expired');
  }

  if (invitation.email.toLowerCase() !== user.email.toLowerCase()) {
    throw new AppError(
      403,
      'EMAIL_MISMATCH',
      'Sign in with the invited email address to accept this invitation',
    );
  }

  const workspace = await Workspace.findById(invitation.workspaceId);
  if (!workspace || workspace.status !== WORKSPACE_STATUS.ACTIVE) {
    throw new AppError(404, 'NOT_FOUND', 'Workspace is no longer available');
  }

  const existing = await WorkspaceMember.findOne({
    workspaceId: workspace._id,
    userId: user._id,
  });

  if (!existing) {
    await WorkspaceMember.create({
      workspaceId: workspace._id,
      userId: user._id,
      role: invitation.role,
      invitedBy: invitation.invitedBy,
    });
    const count = await WorkspaceMember.countDocuments({ workspaceId: workspace._id });
    workspace.memberCount = count;
    await workspace.save();
  }

  invitation.status = INVITATION_STATUS.ACCEPTED;
  invitation.acceptedBy = user._id;
  await invitation.save();

  emitWorkspaceHint(workspace._id, 'workspace:updated', { reason: 'member_joined' });
  await recordActivity({
    workspaceId: workspace._id,
    actorId: user._id,
    action: 'member.joined',
    summary: `${user.fullName} joined "${workspace.name}"`,
  });

  return workspace.toSafeJSON(existing?.role || invitation.role);
}

export async function updateMemberRole(workspace, memberId, nextRole, actor) {
  const member = await WorkspaceMember.findOne({
    _id: memberId,
    workspaceId: workspace._id,
  }).populate('userId', 'fullName email avatarUrl professionalRole status');

  if (!member) {
    throw new AppError(404, 'NOT_FOUND', 'Workspace member not found');
  }

  if (member.role === WORKSPACE_ROLES.ADMIN && nextRole !== WORKSPACE_ROLES.ADMIN) {
    const adminCount = await WorkspaceMember.countDocuments({
      workspaceId: workspace._id,
      role: WORKSPACE_ROLES.ADMIN,
    });
    if (adminCount <= 1) {
      throw new AppError(
        400,
        'LAST_ADMIN',
        'A workspace must keep at least one workspace admin',
      );
    }
  }

  member.role = nextRole;
  await member.save();

  emitWorkspaceHint(workspace._id, 'workspace:updated', {
    reason: 'member_role_updated',
  });
  await recordActivity({
    workspaceId: workspace._id,
    actorId: actor._id,
    action: 'member.role_updated',
    summary: `${actor.fullName} set ${member.userId?.fullName || 'member'}'s role to ${nextRole}`,
  });

  return member.toSafeJSON();
}

export async function removeWorkspaceMember(
  workspace,
  memberId,
  actor,
  actorWorkspaceRole,
) {
  const member = await WorkspaceMember.findOne({
    _id: memberId,
    workspaceId: workspace._id,
  }).populate('userId', 'fullName email');

  if (!member) {
    throw new AppError(404, 'NOT_FOUND', 'Workspace member not found');
  }

  const isSelf = String(member.userId?._id || member.userId) === String(actor._id);
  const isAdmin =
    actor.role === ROLES.PLATFORM_ADMIN || actorWorkspaceRole === WORKSPACE_ROLES.ADMIN;

  if (!isSelf && !isAdmin) {
    throw new AppError(403, 'FORBIDDEN', 'Only workspace admins can remove members');
  }

  if (member.role === WORKSPACE_ROLES.ADMIN) {
    const adminCount = await WorkspaceMember.countDocuments({
      workspaceId: workspace._id,
      role: WORKSPACE_ROLES.ADMIN,
    });
    if (adminCount <= 1) {
      throw new AppError(
        400,
        'LAST_ADMIN',
        'Cannot remove the last admin from this workspace',
      );
    }
  }

  await member.deleteOne();
  workspace.memberCount = await WorkspaceMember.countDocuments({
    workspaceId: workspace._id,
  });
  await workspace.save();

  emitWorkspaceHint(workspace._id, 'workspace:updated', { reason: 'member_removed' });
  await recordActivity({
    workspaceId: workspace._id,
    actorId: actor._id,
    action: isSelf ? 'member.left' : 'member.removed',
    summary: isSelf
      ? `${actor.fullName} left the workspace`
      : `${actor.fullName} removed ${member.userId?.fullName || 'member'} from the workspace`,
  });

  return { removedMemberId: String(memberId) };
}

export async function listWorkspaceActivity(workspaceId, { page = 1, limit = 30 }) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    ActivityLog.find({ workspaceId })
      .populate('actorId', 'fullName email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    ActivityLog.countDocuments({ workspaceId }),
  ]);

  return {
    activity: items.map((entry) => entry.toSafeJSON()),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}
