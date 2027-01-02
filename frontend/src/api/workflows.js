import { apiRequest } from './client.js';

export async function fetchWorkflowTopology(workspaceId, signal) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/workflows/topology`,
    {
      signal,
    },
  );
  return data.topology;
}

export async function fetchWorkflows(workspaceId, { problemId, status } = {}, signal) {
  const params = new URLSearchParams();
  if (problemId) params.set('problemId', problemId);
  if (status) params.set('status', status);
  const qs = params.toString();
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/workflows${qs ? `?${qs}` : ''}`,
    { signal },
  );
  return data.workflows;
}

export async function fetchWorkflow(workspaceId, workflowId, signal) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/workflows/${workflowId}`,
    { signal },
  );
  return data.workflow;
}

export async function fetchWorkflowEvents(
  workspaceId,
  workflowId,
  { afterSeq = 0, limit = 300 } = {},
  signal,
) {
  const params = new URLSearchParams({
    afterSeq: String(afterSeq),
    limit: String(limit),
  });
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/workflows/${workflowId}/events?${params.toString()}`,
    { signal },
  );
  return data.events;
}

export async function startWorkflow(workspaceId, payload) {
  const { data } = await apiRequest(`/api/v1/workspaces/${workspaceId}/workflows`, {
    method: 'POST',
    body: payload,
  });
  return data.workflow;
}

export async function pauseWorkflow(workspaceId, workflowId) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/workflows/${workflowId}/pause`,
    { method: 'POST' },
  );
  return data.workflow;
}

export async function resumeWorkflow(workspaceId, workflowId, payload = {}) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/workflows/${workflowId}/resume`,
    {
      method: 'POST',
      body: payload,
    },
  );
  return data.workflow;
}

export async function cancelWorkflow(workspaceId, workflowId) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/workflows/${workflowId}/cancel`,
    { method: 'POST' },
  );
  return data.workflow;
}

export async function retryWorkflow(workspaceId, workflowId) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/workflows/${workflowId}/retry`,
    { method: 'POST' },
  );
  return data.workflow;
}
