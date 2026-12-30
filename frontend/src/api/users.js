import { apiRequest } from './client.js';

export async function fetchMyProfile(signal) {
  const { data } = await apiRequest('/api/v1/users/me', { signal });
  return data;
}

export async function updateMyProfile(payload) {
  const { data } = await apiRequest('/api/v1/users/me', {
    method: 'PATCH',
    body: payload,
  });
  return data;
}

export async function updateMyPreferences(payload) {
  const { data } = await apiRequest('/api/v1/users/me/preferences', {
    method: 'PATCH',
    body: payload,
  });
  return data;
}

export async function changeMyPassword(payload) {
  const { data } = await apiRequest('/api/v1/users/me/password', {
    method: 'PATCH',
    body: payload,
  });
  return data;
}

export async function fetchMySessions(signal) {
  const { data } = await apiRequest('/api/v1/users/me/sessions', { signal });
  return data.sessions;
}

export async function revokeSession(sessionId) {
  const { data } = await apiRequest(`/api/v1/users/me/sessions/${sessionId}`, {
    method: 'DELETE',
  });
  return data;
}

export async function revokeOtherSessions() {
  const { data } = await apiRequest('/api/v1/users/me/sessions', {
    method: 'DELETE',
  });
  return data;
}

export async function fetchUsersDirectory({
  search,
  role,
  status,
  page = 1,
  limit = 20,
}) {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('limit', String(limit));
  if (search) params.set('search', search);
  if (role) params.set('role', role);
  if (status) params.set('status', status);

  const { data } = await apiRequest(`/api/v1/users?${params.toString()}`);
  return data;
}

export async function updateUserRole(userId, role) {
  const { data } = await apiRequest(`/api/v1/users/${userId}/role`, {
    method: 'PATCH',
    body: { role },
  });
  return data;
}

export async function updateUserStatus(userId, status) {
  const { data } = await apiRequest(`/api/v1/users/${userId}/status`, {
    method: 'PATCH',
    body: { status },
  });
  return data;
}
