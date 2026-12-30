import { ROLES } from '../constants/roles.js';
import { WORKSPACE_ROLES } from '../constants/workspace.js';
import { AppError } from '../http/appError.js';
import { Comment } from '../models/Comment.js';
import { Problem } from '../models/Problem.js';
import { WorkspaceMember } from '../models/WorkspaceMember.js';
import { emitWorkspaceHint } from '../realtime/io.js';
import { recordActivity } from './activityService.js';
import { createNotification, notifyWorkspaceMembers } from './notificationService.js';

function populateComment(query) {
  return query
    .populate('authorId', 'fullName email avatarUrl professionalRole')
    .populate('mentions', 'fullName email');
}

export async function listComments(workspaceId, problemId) {
  const problem = await Problem.findOne({ _id: problemId, workspaceId }).lean();
  if (!problem) {
    throw new AppError(404, 'NOT_FOUND', 'Problem not found');
  }

  const comments = await populateComment(
    Comment.find({ workspaceId, problemId }).sort({ createdAt: 1 }),
  );
  return comments.map((item) => item.toSafeJSON());
}

export async function createComment(workspaceId, problemId, user, input) {
  const payload = typeof input === 'string' ? { body: input } : input || {};
  const problem = await Problem.findOne({ _id: problemId, workspaceId });
  if (!problem) {
    throw new AppError(404, 'NOT_FOUND', 'Problem not found');
  }

  // Idempotency check so retries/reconnects never duplicate messages.
  if (payload.clientEventId) {
    const existing = await populateComment(
      Comment.findOne({
        problemId,
        authorId: user._id,
        clientEventId: payload.clientEventId,
      }),
    );
    if (existing) {
      return { comment: existing.toSafeJSON(), duplicate: true };
    }
  }

  let parentComment = null;
  if (payload.parentId) {
    parentComment = await Comment.findOne({
      _id: payload.parentId,
      workspaceId,
      problemId,
    }).lean();
    if (!parentComment) {
      throw new AppError(404, 'NOT_FOUND', 'Parent comment not found');
    }
  }

  // Only allow mentioning actual members of this workspace.
  let validMentionIds = [];
  if (Array.isArray(payload.mentions) && payload.mentions.length > 0) {
    const members = await WorkspaceMember.find({
      workspaceId,
      userId: { $in: payload.mentions },
    })
      .select('userId')
      .lean();
    validMentionIds = members.map((m) => m.userId);
  }

  let comment;
  try {
    comment = await Comment.create({
      workspaceId,
      problemId,
      parentId: payload.parentId || null,
      authorId: user._id,
      body: payload.body,
      mentions: validMentionIds,
      clientEventId: payload.clientEventId || undefined,
    });
  } catch (error) {
    if (error?.code === 11000 && payload.clientEventId) {
      const existing = await populateComment(
        Comment.findOne({
          problemId,
          authorId: user._id,
          clientEventId: payload.clientEventId,
        }),
      );
      if (existing) {
        return { comment: existing.toSafeJSON(), duplicate: true };
      }
    }
    throw error;
  }

  problem.commentCount = await Comment.countDocuments({ problemId });
  await problem.save();

  await comment.populate('authorId', 'fullName email avatarUrl professionalRole');
  await comment.populate('mentions', 'fullName email');
  const safeComment = comment.toSafeJSON();

  emitWorkspaceHint(workspaceId, 'comment:created', {
    problemId: String(problemId),
    commentId: safeComment.id,
    comment: safeComment,
    action: 'created',
  });

  const link = `/workspaces/${workspaceId}/problems/${problemId}`;

  // Persistent notifications: mentions -> reply target -> remaining members.
  const notifiedIds = [];
  for (const mentionId of validMentionIds) {
    const idStr = String(mentionId);
    notifiedIds.push(idStr);
    await createNotification({
      userId: mentionId,
      workspaceId,
      problemId,
      actorId: user._id,
      type: 'mention',
      title: `${user.fullName} mentioned you`,
      body: `${problem.title}: "${String(payload.body).slice(0, 120)}"`,
      link,
      dedupeKey: `mention:${safeComment.id}:${idStr}`,
    });
  }

  if (parentComment && !notifiedIds.includes(String(parentComment.authorId))) {
    notifiedIds.push(String(parentComment.authorId));
    await createNotification({
      userId: parentComment.authorId,
      workspaceId,
      problemId,
      actorId: user._id,
      type: 'reply',
      title: `${user.fullName} replied to your comment`,
      body: `${problem.title}: "${String(payload.body).slice(0, 120)}"`,
      link,
      dedupeKey: `reply:${safeComment.id}:${parentComment.authorId}`,
    });
  }

  await notifyWorkspaceMembers({
    workspaceId,
    problemId,
    actorId: user._id,
    type: 'comment',
    title: `${user.fullName} commented on "${problem.title}"`,
    body: String(payload.body).slice(0, 140),
    link,
    excludeUserIds: notifiedIds,
    eventId: safeComment.id,
  });

  await recordActivity({
    workspaceId,
    problemId,
    actorId: user._id,
    action: parentComment ? 'comment.replied' : 'comment.created',
    summary: parentComment
      ? `${user.fullName} replied on "${problem.title}"`
      : `${user.fullName} commented on "${problem.title}"`,
  });

  return { comment: safeComment, duplicate: false };
}

export async function toggleCommentReaction(
  workspaceId,
  problemId,
  commentId,
  user,
  emoji,
) {
  const comment = await Comment.findOne({ _id: commentId, workspaceId, problemId });
  if (!comment) {
    throw new AppError(404, 'NOT_FOUND', 'Comment not found');
  }

  const uid = String(user._id);
  const existing = comment.reactions.find((item) => item.emoji === emoji);

  if (!existing) {
    comment.reactions.push({ emoji, userIds: [user._id] });
  } else {
    const idx = existing.userIds.findIndex((id) => String(id) === uid);
    if (idx >= 0) {
      existing.userIds.splice(idx, 1);
    } else {
      existing.userIds.push(user._id);
    }
    comment.reactions = comment.reactions.filter((item) => item.userIds.length > 0);
  }

  comment.markModified('reactions');
  await comment.save();
  await comment.populate('authorId', 'fullName email avatarUrl professionalRole');
  await comment.populate('mentions', 'fullName email');

  const safeComment = comment.toSafeJSON();
  emitWorkspaceHint(workspaceId, 'comment:created', {
    problemId: String(problemId),
    commentId: safeComment.id,
    comment: safeComment,
    action: 'reacted',
  });

  return safeComment;
}

export async function updateComment(workspaceId, problemId, commentId, user, body) {
  const comment = await populateComment(
    Comment.findOne({ _id: commentId, workspaceId, problemId }),
  );

  if (!comment) {
    throw new AppError(404, 'NOT_FOUND', 'Comment not found');
  }

  if (String(comment.authorId?._id || comment.authorId) !== String(user._id)) {
    throw new AppError(403, 'FORBIDDEN', 'You can only edit your own comments');
  }

  comment.body = body;
  comment.editedAt = new Date();
  await comment.save();

  const safeComment = comment.toSafeJSON();
  emitWorkspaceHint(workspaceId, 'comment:created', {
    problemId: String(problemId),
    commentId: safeComment.id,
    comment: safeComment,
    action: 'updated',
  });

  return safeComment;
}

export async function deleteComment(
  workspaceId,
  problemId,
  commentId,
  user,
  workspaceRole,
) {
  const comment = await Comment.findOne({ _id: commentId, workspaceId, problemId });
  if (!comment) {
    throw new AppError(404, 'NOT_FOUND', 'Comment not found');
  }

  const isOwner = String(comment.authorId) === String(user._id);
  const isAdmin =
    user.role === ROLES.PLATFORM_ADMIN || workspaceRole === WORKSPACE_ROLES.ADMIN;

  if (!isOwner && !isAdmin) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the author or a workspace admin can delete this comment',
    );
  }

  // Cascade delete direct replies to keep thread integrity clean.
  await Comment.deleteMany({ parentId: comment._id, workspaceId, problemId });
  await comment.deleteOne();

  await Problem.updateOne(
    { _id: problemId, workspaceId },
    { $set: { commentCount: await Comment.countDocuments({ problemId }) } },
  );

  emitWorkspaceHint(workspaceId, 'comment:created', {
    problemId: String(problemId),
    commentId: String(commentId),
    action: 'deleted',
  });

  return { deletedCommentId: String(commentId) };
}
