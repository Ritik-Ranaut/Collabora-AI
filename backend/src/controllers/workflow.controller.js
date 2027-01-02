import { sendData } from '../http/respond.js';
import {
  cancelWorkflowRun,
  fetchWorkflowTopology,
  getWorkflowEvents,
  getWorkflowRun,
  listWorkflowRuns,
  pauseWorkflowRun,
  resumeWorkflowRun,
  retryWorkflowRun,
  startWorkflowRun,
} from '../services/workflowService.js';

export async function getTopology(req, res, next) {
  try {
    const topology = await fetchWorkflowTopology(req.requestId);
    sendData(res, { topology });
  } catch (error) {
    next(error);
  }
}

export async function getWorkflows(req, res, next) {
  try {
    const workflows = await listWorkflowRuns(req.workspace._id, req.validatedQuery || {});
    sendData(res, { workflows });
  } catch (error) {
    next(error);
  }
}

export async function postWorkflow(req, res, next) {
  try {
    const { problemId, ...input } = req.validatedBody;
    const workflow = await startWorkflowRun(
      req.workspace._id,
      problemId,
      req.user,
      input,
      {
        requestId: req.requestId,
      },
    );
    sendData(res, { workflow }, 202);
  } catch (error) {
    next(error);
  }
}

export async function getWorkflow(req, res, next) {
  try {
    const workflow = await getWorkflowRun(
      req.workspace._id,
      req.validatedParams.workflowId,
    );
    sendData(res, { workflow });
  } catch (error) {
    next(error);
  }
}

export async function getEvents(req, res, next) {
  try {
    const events = await getWorkflowEvents(
      req.workspace._id,
      req.validatedParams.workflowId,
      req.validatedQuery || {},
    );
    sendData(res, { events });
  } catch (error) {
    next(error);
  }
}

export async function postPauseWorkflow(req, res, next) {
  try {
    const workflow = await pauseWorkflowRun(
      req.workspace._id,
      req.validatedParams.workflowId,
      req.user,
      req.workspaceRole,
    );
    sendData(res, { workflow });
  } catch (error) {
    next(error);
  }
}

export async function postResumeWorkflow(req, res, next) {
  try {
    const workflow = await resumeWorkflowRun(
      req.workspace._id,
      req.validatedParams.workflowId,
      req.user,
      req.workspaceRole,
      req.validatedBody || {},
      { requestId: req.requestId },
    );
    sendData(res, { workflow });
  } catch (error) {
    next(error);
  }
}

export async function postCancelWorkflow(req, res, next) {
  try {
    const workflow = await cancelWorkflowRun(
      req.workspace._id,
      req.validatedParams.workflowId,
      req.user,
      req.workspaceRole,
    );
    sendData(res, { workflow });
  } catch (error) {
    next(error);
  }
}

export async function postRetryWorkflow(req, res, next) {
  try {
    const workflow = await retryWorkflowRun(
      req.workspace._id,
      req.validatedParams.workflowId,
      req.user,
      req.workspaceRole,
      { requestId: req.requestId },
    );
    sendData(res, { workflow }, 202);
  } catch (error) {
    next(error);
  }
}
