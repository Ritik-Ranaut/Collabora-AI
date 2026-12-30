import { ROLES } from '../constants/roles.js';
import { INVITATION_STATUS, WORKSPACE_STATUS } from '../constants/workspace.js';
import { sendData } from '../http/respond.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { Comment } from '../models/Comment.js';
import { Evidence } from '../models/Evidence.js';
import { Problem } from '../models/Problem.js';
import { Workspace } from '../models/Workspace.js';
import { WorkspaceInvitation } from '../models/WorkspaceInvitation.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import {
  getUnreadNotificationCount,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/notificationService.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function resolveAccessibleWorkspaceIds(user) {
  if (user.role === ROLES.PLATFORM_ADMIN) {
    const all = await Workspace.find({ status: WORKSPACE_STATUS.ACTIVE })
      .select('_id')
      .lean();
    return all.map((item) => item._id);
  }

  const memberships = await WorkspaceMember.find({ userId: user._id })
    .select('workspaceId')
    .lean();
  const ids = memberships.map((item) => item.workspaceId);
  const active = await Workspace.find({
    _id: { $in: ids },
    status: WORKSPACE_STATUS.ACTIVE,
  })
    .select('_id')
    .lean();
  return active.map((item) => item._id);
}

export async function getDashboardSummary(req, res, next) {
  try {
    const workspaceIds = await resolveAccessibleWorkspaceIds(req.user);

    const [
      workspaces,
      problemStats,
      priorityStats,
      recentProblems,
      recentActivity,
      evidenceTotal,
      commentTotal,
      pendingInvitations,
    ] = await Promise.all([
      Workspace.find({ _id: { $in: workspaceIds } })
        .sort({ updatedAt: -1 })
        .limit(6),
      Problem.aggregate([
        { $match: { workspaceId: { $in: workspaceIds } } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Problem.aggregate([
        { $match: { workspaceId: { $in: workspaceIds } } },
        { $group: { _id: '$priority', count: { $sum: 1 } } },
      ]),
      Problem.find({ workspaceId: { $in: workspaceIds } })
        .populate('createdBy', 'fullName email avatarUrl')
        .populate('workspaceId', 'name domain')
        .sort({ updatedAt: -1 })
        .limit(6),
      ActivityLog.find({ workspaceId: { $in: workspaceIds } })
        .populate('actorId', 'fullName email')
        .sort({ createdAt: -1 })
        .limit(12),
      Evidence.countDocuments({ workspaceId: { $in: workspaceIds } }),
      Comment.countDocuments({ workspaceId: { $in: workspaceIds } }),
      WorkspaceInvitation.find({
        email: req.user.email.toLowerCase(),
        status: INVITATION_STATUS.PENDING,
        expiresAt: { $gt: new Date() },
      })
        .populate('workspaceId', 'name domain')
        .sort({ createdAt: -1 }),
    ]);

    const memberships = await WorkspaceMember.find({
      userId: req.user._id,
      workspaceId: { $in: workspaceIds },
    }).lean();
    const roleMap = new Map(memberships.map((m) => [String(m.workspaceId), m.role]));

    const statusCounts = {
      draft: 0,
      open: 0,
      investigating: 0,
      solution_review: 0,
      resolved: 0,
      archived: 0,
    };
    let totalProblems = 0;
    for (const row of problemStats) {
      statusCounts[row._id] = row.count;
      totalProblems += row.count;
    }

    const priorityCounts = { low: 0, medium: 0, high: 0, critical: 0 };
    for (const row of priorityStats) {
      priorityCounts[row._id] = row.count;
    }

    const activeProblems =
      statusCounts.open + statusCounts.investigating + statusCounts.solution_review;

    sendData(res, {
      metrics: {
        activeWorkspaces: workspaceIds.length,
        totalProblems,
        activeProblems,
        resolvedProblems: statusCounts.resolved,
        solutionReviewCount: statusCounts.solution_review,
        evidenceCount: evidenceTotal,
        commentCount: commentTotal,
        pendingInvitations: pendingInvitations.length,
        // Honest Phase 4+ counters until workflow/task engines ship.
        pendingApprovals: 0,
        activeAiWorkflows: 0,
        assignedTasks: 0,
      },
      breakdowns: {
        problemsByStatus: Object.entries(statusCounts).map(([status, count]) => ({
          status,
          count,
        })),
        problemsByPriority: Object.entries(priorityCounts).map(([priority, count]) => ({
          priority,
          count,
        })),
      },
      recentWorkspaces: workspaces.map((ws) =>
        ws.toSafeJSON(roleMap.get(String(ws._id)) || 'admin'),
      ),
      recentProblems: recentProblems.map((p) => ({
        ...p.toSafeJSON(),
        workspaceId: String(p.workspaceId?._id || p.workspaceId),
        workspaceName: p.workspaceId?.name || '',
        workspaceDomain: p.workspaceId?.domain || 'other',
      })),
      recentActivity: recentActivity.map((entry) => entry.toSafeJSON()),
      pendingInvitations: pendingInvitations.map((invite) => ({
        ...invite.toSafeJSON(),
        workspaceName: invite.workspaceId?.name || 'Workspace',
        workspaceDomain: invite.workspaceId?.domain || 'other',
      })),
    });
  } catch (error) {
    next(error);
  }
}

export async function getAllAccessibleProblems(req, res, next) {
  try {
    const workspaceIds = await resolveAccessibleWorkspaceIds(req.user);
    const { search, status, priority, limit = 50 } = req.query;

    const filter = { workspaceId: { $in: workspaceIds } };
    if (status) filter.status = String(status);
    if (priority) filter.priority = String(priority);
    if (search) {
      const pattern = new RegExp(escapeRegex(String(search).slice(0, 100)), 'i');
      filter.$or = [
        { title: pattern },
        { summary: pattern },
        { category: pattern },
        { tags: pattern },
      ];
    }

    const items = await Problem.find(filter)
      .populate('createdBy', 'fullName email avatarUrl')
      .populate('workspaceId', 'name domain')
      .sort({ updatedAt: -1 })
      .limit(Math.min(Number(limit) || 50, 100));

    sendData(res, {
      problems: items.map((p) => ({
        ...p.toSafeJSON(),
        workspaceId: String(p.workspaceId?._id || p.workspaceId),
        workspaceName: p.workspaceId?.name || '',
        workspaceDomain: p.workspaceId?.domain || 'other',
      })),
    });
  } catch (error) {
    next(error);
  }
}

export async function getAllAccessibleEvidence(req, res, next) {
  try {
    const workspaceIds = await resolveAccessibleWorkspaceIds(req.user);
    const { search, kind, credibilityStatus, limit = 60 } = req.query;

    const filter = { workspaceId: { $in: workspaceIds } };
    if (kind) filter.kind = String(kind);
    if (credibilityStatus) filter.credibilityStatus = String(credibilityStatus);
    if (search) {
      const pattern = new RegExp(escapeRegex(String(search).slice(0, 100)), 'i');
      filter.$or = [{ title: pattern }, { description: pattern }, { tags: pattern }];
    }

    const items = await Evidence.find(filter)
      .populate('uploadedBy', 'fullName email')
      .populate('workspaceId', 'name domain')
      .populate('problemId', 'title')
      .sort({ createdAt: -1 })
      .limit(Math.min(Number(limit) || 60, 100));

    sendData(res, {
      evidence: items.map((item) => ({
        ...item.toSafeJSON(),
        workspaceId: String(item.workspaceId?._id || item.workspaceId),
        workspaceName: item.workspaceId?.name || '',
        problemId: String(item.problemId?._id || item.problemId),
        problemTitle: item.problemId?.title || '',
      })),
    });
  } catch (error) {
    next(error);
  }
}

export async function getMyNotifications(req, res, next) {
  try {
    const workspaceIds = await resolveAccessibleWorkspaceIds(req.user);
    const [invitations, activity, inbox] = await Promise.all([
      WorkspaceInvitation.find({
        email: req.user.email.toLowerCase(),
        status: INVITATION_STATUS.PENDING,
        expiresAt: { $gt: new Date() },
      })
        .populate('workspaceId', 'name domain')
        .sort({ createdAt: -1 }),
      ActivityLog.find({ workspaceId: { $in: workspaceIds } })
        .populate('actorId', 'fullName email')
        .populate('workspaceId', 'name')
        .sort({ createdAt: -1 })
        .limit(30),
      listUserNotifications(req.user._id, { limit: 40 }),
    ]);

    sendData(res, {
      invitations: invitations.map((invite) => ({
        ...invite.toSafeJSON(),
        workspaceName: invite.workspaceId?.name || 'Workspace',
        workspaceDomain: invite.workspaceId?.domain || 'other',
      })),
      notifications: inbox.notifications,
      unreadCount: inbox.unreadCount,
      activity: activity.map((entry) => ({
        ...entry.toSafeJSON(),
        workspaceId: String(entry.workspaceId?._id || entry.workspaceId),
        workspaceName: entry.workspaceId?.name || 'Workspace',
      })),
    });
  } catch (error) {
    next(error);
  }
}

export async function getUnreadCount(req, res, next) {
  try {
    const unreadCount = await getUnreadNotificationCount(req.user._id);
    sendData(res, { unreadCount });
  } catch (error) {
    next(error);
  }
}

export async function patchNotificationRead(req, res, next) {
  try {
    const notification = await markNotificationRead(
      req.user._id,
      req.validatedParams.notificationId,
    );
    if (!notification) {
      res.status(404).json({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: 'Notification not found',
          requestId: req.id,
          details: null,
        },
      });
      return;
    }
    const unreadCount = await getUnreadNotificationCount(req.user._id);
    sendData(res, { notification, unreadCount });
  } catch (error) {
    next(error);
  }
}

export async function postReadAllNotifications(req, res, next) {
  try {
    const markedCount = await markAllNotificationsRead(req.user._id);
    sendData(res, { markedCount, unreadCount: 0 });
  } catch (error) {
    next(error);
  }
}
