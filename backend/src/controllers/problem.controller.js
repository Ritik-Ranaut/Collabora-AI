import { sendData } from '../http/respond.js';
import {
  createProblem,
  deleteProblem,
  getProblemById,
  listProblems,
  updateProblem,
} from '../services/problemService.js';

export async function getProblems(req, res, next) {
  try {
    const result = await listProblems(req.workspace._id, req.validatedQuery);
    sendData(res, result);
  } catch (error) {
    next(error);
  }
}

export async function postProblem(req, res, next) {
  try {
    const problem = await createProblem(req.workspace, req.user, req.validatedBody);
    sendData(res, { problem }, 201);
  } catch (error) {
    next(error);
  }
}

export async function getProblem(req, res, next) {
  try {
    const problem = await getProblemById(
      req.workspace._id,
      req.validatedParams.problemId,
    );
    sendData(res, { problem: problem.toSafeJSON() });
  } catch (error) {
    next(error);
  }
}

export async function patchProblem(req, res, next) {
  try {
    const problem = await updateProblem(
      req.workspace,
      req.validatedParams.problemId,
      req.user,
      req.workspaceRole,
      req.validatedBody,
    );
    sendData(res, { problem });
  } catch (error) {
    next(error);
  }
}

export async function deleteProblemHandler(req, res, next) {
  try {
    const result = await deleteProblem(
      req.workspace,
      req.validatedParams.problemId,
      req.user,
      req.workspaceRole,
    );
    sendData(res, result);
  } catch (error) {
    next(error);
  }
}
