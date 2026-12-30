import { sendData } from '../http/respond.js';
import {
  createComment,
  deleteComment,
  listComments,
  toggleCommentReaction,
  updateComment,
} from '../services/commentService.js';

export async function getComments(req, res, next) {
  try {
    const comments = await listComments(req.workspace._id, req.validatedParams.problemId);
    sendData(res, { comments });
  } catch (error) {
    next(error);
  }
}

export async function postComment(req, res, next) {
  try {
    const result = await createComment(
      req.workspace._id,
      req.validatedParams.problemId,
      req.user,
      req.validatedBody,
    );
    sendData(
      res,
      { comment: result.comment, duplicate: result.duplicate },
      result.duplicate ? 200 : 201,
    );
  } catch (error) {
    next(error);
  }
}

export async function postCommentReaction(req, res, next) {
  try {
    const comment = await toggleCommentReaction(
      req.workspace._id,
      req.validatedParams.problemId,
      req.validatedParams.commentId,
      req.user,
      req.validatedBody.emoji,
    );
    sendData(res, { comment });
  } catch (error) {
    next(error);
  }
}

export async function patchComment(req, res, next) {
  try {
    const comment = await updateComment(
      req.workspace._id,
      req.validatedParams.problemId,
      req.validatedParams.commentId,
      req.user,
      req.validatedBody.body,
    );
    sendData(res, { comment });
  } catch (error) {
    next(error);
  }
}

export async function deleteCommentHandler(req, res, next) {
  try {
    const result = await deleteComment(
      req.workspace._id,
      req.validatedParams.problemId,
      req.validatedParams.commentId,
      req.user,
      req.workspaceRole,
    );
    sendData(res, result);
  } catch (error) {
    next(error);
  }
}
