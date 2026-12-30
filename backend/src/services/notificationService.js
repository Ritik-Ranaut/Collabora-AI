import { logger } from '../lib/logger.js';
import { Notification } from '../models/Notification.js';
import { SocketEventReceipt } from '../models/SocketEventReceipt.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';

let notifierHook = null;

/** Registered by io.js to avoid circular imports. */
export function registerNotificationEmitter(fn) {
  notifierHook = fn;
}

export async function recordEventReceipt({
  eventId,
  userId,
  eventType,
  ttlMs = 3600000,
}) {
  if (!eventId) {
    return true;
  }

  try {
    await SocketEventReceipt.create({
      eventId: String(eventId).slice(0, 160),
      userId,
      eventType,
      expiresAt: new Date(Date.now() + ttlMs),
    });
    return true;
  } catch (error) {
    if (error?.code === 11000) {
      return false; // Duplicate event — already processed.
    }
    throw error;
  }
}

export async function createNotification({
  userId,
  workspaceId,
  problemId = null,
  actorId = null,
  type,
  title,
  body = '',
  link = '',
  dedupeKey = undefined,
}) {
  if (!userId || (actorId && String(userId) === String(actorId))) {
    return null;
  }

  try {
    const record = await Notification.create({
      userId,
      workspaceId,
      problemId,
      actorId,
      type,
      title: String(title).slice(0, 160),
      body: String(body).slice(0, 400),
      link: String(link).slice(0, 300),
      dedupeKey,
    });

    await record.populate('actorId', 'fullName email');
    await record.populate('workspaceId', 'name');
    const safe = record.toSafeJSON();
    notifierHook?.(String(userId), safe);
    return safe;
  } catch (error) {
    if (error?.code === 11000) {
      return null;
    }
    logger.error('Failed to create notification', { message: error.message, type });
    return null;
  }
}

export async function notifyWorkspaceMembers({
  workspaceId,
  problemId = null,
  actorId,
  type,
  title,
  body = '',
  link = '',
  excludeUserIds = [],
  eventId = null,
}) {
  const members = await WorkspaceMember.find({ workspaceId }).select('userId').lean();
  const excluded = new Set(
    [actorId, ...excludeUserIds].filter(Boolean).map((id) => String(id)),
  );

  const targets = members.map((m) => String(m.userId)).filter((id) => !excluded.has(id));

  await Promise.all(
    targets.map((userId) =>
      createNotification({
        userId,
        workspaceId,
        problemId,
        actorId,
        type,
        title,
        body,
        link,
        dedupeKey: eventId ? `${type}:${eventId}:${userId}` : undefined,
      }),
    ),
  );
}

export async function listUserNotifications(userId, { limit = 40 } = {}) {
  const [items, unreadCount] = await Promise.all([
    Notification.find({ userId })
      .populate('actorId', 'fullName email')
      .populate('workspaceId', 'name')
      .sort({ createdAt: -1 })
      .limit(limit),
    Notification.countDocuments({ userId, readAt: null }),
  ]);

  return {
    notifications: items.map((item) => item.toSafeJSON()),
    unreadCount,
  };
}

export async function getUnreadNotificationCount(userId) {
  return Notification.countDocuments({ userId, readAt: null });
}

export async function markNotificationRead(userId, notificationId) {
  const item = await Notification.findOneAndUpdate(
    { _id: notificationId, userId, readAt: null },
    { $set: { readAt: new Date() } },
    { new: true },
  )
    .populate('actorId', 'fullName email')
    .populate('workspaceId', 'name');

  if (!item) {
    const existing = await Notification.findOne({ _id: notificationId, userId })
      .populate('actorId', 'fullName email')
      .populate('workspaceId', 'name');
    return existing ? existing.toSafeJSON() : null;
  }

  return item.toSafeJSON();
}

export async function markAllNotificationsRead(userId) {
  const result = await Notification.updateMany(
    { userId, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return result.modifiedCount || 0;
}
