import { useAuthStore } from '../stores/authStore.js';
import { apiRequest, ApiError, refreshAccessToken } from './client.js';

const apiBase = import.meta.env.VITE_API_BASE_URL || '';

// Dashboard & cross-workspace endpoints
export async function fetchDashboardSummary(signal) {
  const { data } = await apiRequest('/api/v1/dashboard/summary', { signal });
  return data;
}

export async function fetchExploreProblems({ search, status, priority } = {}, signal) {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  if (priority) params.set('priority', priority);
  const qs = params.toString();
  const { data } = await apiRequest(`/api/v1/problems${qs ? `?${qs}` : ''}`, { signal });
  return data.problems;
}

export async function fetchKnowledgeEvidence(
  { search, kind, credibilityStatus } = {},
  signal,
) {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (kind) params.set('kind', kind);
  if (credibilityStatus) params.set('credibilityStatus', credibilityStatus);
  const qs = params.toString();
  const { data } = await apiRequest(`/api/v1/evidence${qs ? `?${qs}` : ''}`, { signal });
  return data.evidence;
}

export async function fetchNotifications(signal) {
  const { data } = await apiRequest('/api/v1/notifications', { signal });
  return data;
}

export async function markNotificationRead(notificationId) {
  const { data } = await apiRequest(`/api/v1/notifications/${notificationId}/read`, {
    method: 'PATCH',
  });
  return data;
}

export async function markAllNotificationsRead() {
  const { data } = await apiRequest('/api/v1/notifications/read-all', {
    method: 'POST',
  });
  return data;
}

export async function fetchWorkspacePresence(workspaceId, signal) {
  const { data } = await apiRequest(`/api/v1/workspaces/${workspaceId}/presence`, {
    signal,
  });
  return data.online;
}

// Workspaces
export async function fetchWorkspaces(
  { scope = 'mine', status = 'active', domain, search } = {},
  signal,
) {
  const params = new URLSearchParams();
  params.set('scope', scope);
  params.set('status', status);
  if (domain) params.set('domain', domain);
  if (search) params.set('search', search);
  const { data } = await apiRequest(`/api/v1/workspaces?${params.toString()}`, {
    signal,
  });
  return data.workspaces;
}

export async function createWorkspace(payload) {
  const { data } = await apiRequest('/api/v1/workspaces', {
    method: 'POST',
    body: payload,
  });
  return data.workspace;
}

export async function fetchWorkspace(workspaceId, signal) {
  const { data } = await apiRequest(`/api/v1/workspaces/${workspaceId}`, { signal });
  return data.workspace;
}

export async function updateWorkspace(workspaceId, payload) {
  const { data } = await apiRequest(`/api/v1/workspaces/${workspaceId}`, {
    method: 'PATCH',
    body: payload,
  });
  return data.workspace;
}

export async function archiveWorkspace(workspaceId) {
  const { data } = await apiRequest(`/api/v1/workspaces/${workspaceId}`, {
    method: 'DELETE',
  });
  return data.workspace;
}

// Members & Invitations
export async function fetchWorkspaceMembers(workspaceId, signal) {
  const { data } = await apiRequest(`/api/v1/workspaces/${workspaceId}/members`, {
    signal,
  });
  return data.members;
}

export async function fetchWorkspaceInvitations(workspaceId, signal) {
  const { data } = await apiRequest(`/api/v1/workspaces/${workspaceId}/invitations`, {
    signal,
  });
  return data.invitations;
}

export async function inviteWorkspaceMember(workspaceId, payload) {
  const { data } = await apiRequest(`/api/v1/workspaces/${workspaceId}/invitations`, {
    method: 'POST',
    body: payload,
  });
  return data.invitation;
}

export async function revokeWorkspaceInvitation(workspaceId, invitationId) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/invitations/${invitationId}`,
    { method: 'DELETE' },
  );
  return data.invitation;
}

export async function acceptWorkspaceInvitation(token) {
  const { data } = await apiRequest('/api/v1/invitations/accept', {
    method: 'POST',
    body: { token },
  });
  return data.workspace;
}

export async function updateWorkspaceMemberRole(workspaceId, memberId, role) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/members/${memberId}/role`,
    {
      method: 'PATCH',
      body: { role },
    },
  );
  return data.member;
}

export async function removeWorkspaceMember(workspaceId, memberId) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/members/${memberId}`,
    { method: 'DELETE' },
  );
  return data;
}

export async function fetchWorkspaceActivity(
  workspaceId,
  { page = 1, limit = 30 } = {},
  signal,
) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/activity?page=${page}&limit=${limit}`,
    { signal },
  );
  return data;
}

// Problems
export async function fetchWorkspaceProblems(
  workspaceId,
  { search, status, priority, page = 1, limit = 30 } = {},
  signal,
) {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('limit', String(limit));
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  if (priority) params.set('priority', priority);
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems?${params.toString()}`,
    { signal },
  );
  return data;
}

export async function createProblem(workspaceId, payload) {
  const { data } = await apiRequest(`/api/v1/workspaces/${workspaceId}/problems`, {
    method: 'POST',
    body: payload,
  });
  return data.problem;
}

export async function fetchProblem(workspaceId, problemId, signal) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}`,
    { signal },
  );
  return data.problem;
}

export async function updateProblem(workspaceId, problemId, payload) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
  return data.problem;
}

export async function deleteProblem(workspaceId, problemId) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}`,
    { method: 'DELETE' },
  );
  return data;
}

// Evidence
export async function fetchEvidence(workspaceId, problemId, signal) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence`,
    { signal },
  );
  return data.evidence;
}

export async function createEvidenceJson(workspaceId, problemId, payload) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence`,
    {
      method: 'POST',
      body: payload,
    },
  );
  return data.evidence;
}

export async function uploadEvidenceFile(
  workspaceId,
  problemId,
  formData,
  retried = false,
) {
  const token = useAuthStore.getState().accessToken;
  const response = await fetch(
    `${apiBase}/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence`,
    {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
      credentials: 'include',
    },
  );

  if (response.status === 401 && !retried) {
    await refreshAccessToken();
    return uploadEvidenceFile(workspaceId, problemId, formData, true);
  }

  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) {
    throw new ApiError(
      response.status,
      body?.error?.code || 'UPLOAD_FAILED',
      body?.error?.message || 'File upload failed.',
      body?.error?.details || null,
    );
  }
  return body.data.evidence;
}

export async function downloadEvidenceFile(workspaceId, problemId, evidenceId, filename) {
  const token = useAuthStore.getState().accessToken;
  const response = await fetch(
    `${apiBase}/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence/${evidenceId}/download`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include',
    },
  );

  if (!response.ok) {
    throw new ApiError(response.status, 'DOWNLOAD_FAILED', 'Unable to download file.');
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename || 'evidence';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export async function updateEvidence(workspaceId, problemId, evidenceId, payload) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence/${evidenceId}`,
    {
      method: 'PATCH',
      body: payload,
    },
  );
  return data.evidence;
}

export async function deleteEvidence(workspaceId, problemId, evidenceId) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}/evidence/${evidenceId}`,
    { method: 'DELETE' },
  );
  return data;
}

// Comments
export async function fetchComments(workspaceId, problemId, signal) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}/comments`,
    { signal },
  );
  return data.comments;
}

export async function createComment(workspaceId, problemId, payload) {
  const body =
    typeof payload === 'string'
      ? { body: payload, clientEventId: crypto.randomUUID() }
      : {
          ...payload,
          clientEventId: payload.clientEventId || crypto.randomUUID(),
        };

  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}/comments`,
    {
      method: 'POST',
      body,
    },
  );
  return data.comment;
}

export async function toggleCommentReaction(workspaceId, problemId, commentId, emoji) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}/comments/${commentId}/reactions`,
    {
      method: 'POST',
      body: { emoji },
    },
  );
  return data.comment;
}

export async function updateComment(workspaceId, problemId, commentId, body) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}/comments/${commentId}`,
    {
      method: 'PATCH',
      body: { body },
    },
  );
  return data.comment;
}

export async function deleteComment(workspaceId, problemId, commentId) {
  const { data } = await apiRequest(
    `/api/v1/workspaces/${workspaceId}/problems/${problemId}/comments/${commentId}`,
    { method: 'DELETE' },
  );
  return data;
}
