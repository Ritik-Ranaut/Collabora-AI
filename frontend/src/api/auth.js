import { apiRequest } from './client.js';

export async function registerAccount(payload) {
  const { data } = await apiRequest('/api/v1/auth/register', {
    method: 'POST',
    body: payload,
    auth: false,
    retryOnAuthError: false,
  });
  return data;
}

export async function loginAccount(payload) {
  const { data } = await apiRequest('/api/v1/auth/login', {
    method: 'POST',
    body: payload,
    auth: false,
    retryOnAuthError: false,
  });
  return data;
}

export async function logoutAccount() {
  const { data } = await apiRequest('/api/v1/auth/logout', {
    method: 'POST',
    retryOnAuthError: false,
  });
  return data;
}

export async function logoutAllDevices() {
  const { data } = await apiRequest('/api/v1/auth/logout-all', {
    method: 'POST',
  });
  return data;
}

export async function fetchCurrentAuth() {
  const { data } = await apiRequest('/api/v1/auth/me');
  return data;
}

export async function requestPasswordReset(email) {
  const { data } = await apiRequest('/api/v1/auth/forgot-password', {
    method: 'POST',
    body: { email },
    auth: false,
    retryOnAuthError: false,
  });
  return data;
}

export async function resetPassword(payload) {
  const { data } = await apiRequest('/api/v1/auth/reset-password', {
    method: 'POST',
    body: payload,
    auth: false,
    retryOnAuthError: false,
  });
  return data;
}

export async function verifyEmail(token) {
  const { data } = await apiRequest('/api/v1/auth/verify-email', {
    method: 'POST',
    body: { token },
    auth: false,
    retryOnAuthError: false,
  });
  return data;
}

export async function resendVerification() {
  const { data } = await apiRequest('/api/v1/auth/resend-verification', {
    method: 'POST',
  });
  return data;
}
