import { ROLES } from '../constants/roles.js';
import { WORKSPACE_ROLES } from '../constants/workspace.js';
import { AppError } from '../http/appError.js';
import { Comment } from '../models/Comment.js';
import { Problem } from '../models/Problem.js';
import { emitWorkspaceHint } from '../realtime/io.js';
import { recordActivity } from './activityService.js';

export async function listComments(workspaceId, problemId) {
  const problem = await Problem.findOne({ _id: problemId, workspaceId }).lean();
  if (!problem) {
    throw new AppError(404, 'NOT_FOUND', 'Problem not found');
  }

  const comments = await Comment.find({ workspaceId, problemId })
    .populate('authorId', 'fullName email avatarUrl professionalRole')
    .sort({ createdAt: 1 });

  return comments.map((item) => item.toSafeJSON());
}

export async function createComment(workspaceId, problemId, user, body) {
  const problem = await Problem.findOne({ _id: problemId, workspaceId });
  if (!problem) {
    throw new AppError(404, 'NOT_FOUND', 'Problem not found');
  }

  const comment = await Comment.create({
    workspaceId,
    problemId,
    authorId: user._id,
    body,
  });

  problem.commentCount = await Comment.countDocuments({ problemId });
  await problem.save();

  await comment.populate('authorId', 'fullName email avatarUrl professionalRole');

  emitWorkspaceHint(workspaceId, 'comment:created', {
    problemId: String(problemId),
    commentId: String(comment._id),
  });
  await recordActivity({
    workspaceId,
    problemId,
    actorId: user._id,
    action: 'comment.created',
    summary: `${user.fullName} commented on "${problem.title}"`,
  });

  return comment.toSafeJSON();
}

export async function updateComment(workspaceId, problemId, commentId, user, body) {
  const comment = await Comment.findOne({
    _id: commentId,
    workspaceId,
    problemId,
  }).populate('authorId', 'fullName email avatarUrl professionalRole');

  if (!comment) {
    throw new AppError(404, 'NOT_FOUND', 'Comment not found');
  }

  if (String(comment.authorId?._id || comment.authorId) !== String(user._id)) {
    throw new AppError(403, 'FORBIDDEN', 'You can only edit your own comments');
  }

  comment.body = body;
  comment.editedAt = new Date();
  await comment.save();

  emitWorkspaceHint(workspaceId, 'comment:created', {
    problemId: String(problemId),
    commentId: String(comment._id),
    action: 'updated',
  });

  return comment.toSafeJSON();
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
