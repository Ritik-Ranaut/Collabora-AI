import { useAuthStore } from '../stores/authStore.js';

const apiBase = import.meta.env.VITE_API_BASE_URL || '';

export class ApiError extends Error {
  constructor(status, code, message, details = null, requestId = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

let inflightRefresh = null;

async function parseResponse(response) {
  const body = await response.json().catch(() => null);
  const requestId = response.headers.get('X-Request-Id');

  if (!response.ok || !body?.success) {
    throw new ApiError(
      response.status,
      body?.error?.code || 'REQUEST_FAILED',
      body?.error?.message || `Request failed (${response.status}).`,
      body?.error?.details || null,
      body?.error?.requestId || requestId,
    );
  }

  return { data: body.data, requestId };
}

export async function refreshAccessToken() {
  if (inflightRefresh) {
    return inflightRefresh;
  }

  inflightRefresh = (async () => {
    try {
      const response = await fetch(`${apiBase}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      const { data } = await parseResponse(response);
      useAuthStore.getState().setSession({
        user: data.user,
        accessToken: data.accessToken,
        sessionId: data.sessionId,
      });
      return data;
    } catch (error) {
      useAuthStore.getState().clearSession();
      throw error;
    } finally {
      inflightRefresh = null;
    }
  })();

  return inflightRefresh;
}

const REFRESHABLE_CODES = new Set(['TOKEN_EXPIRED', 'UNAUTHORIZED', 'INVALID_TOKEN']);

export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body,
    signal,
    auth = true,
    retryOnAuthError = true,
    headers: extraHeaders = {},
  } = options;

  const headers = {
    Accept: 'application/json',
    ...extraHeaders,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (auth) {
    const token = useAuthStore.getState().accessToken;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'include',
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw error;
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach the API server.');
  }

  try {
    return await parseResponse(response);
  } catch (error) {
    if (
      auth &&
      retryOnAuthError &&
      error instanceof ApiError &&
      error.status === 401 &&
      REFRESHABLE_CODES.has(error.code)
    ) {
      try {
        await refreshAccessToken();
      } catch {
        throw error;
      }

      return apiRequest(path, {
        ...options,
        retryOnAuthError: false,
      });
    }
    throw error;
  }
}

export async function getSystemHealth(signal) {
  const { data, requestId } = await apiRequest('/api/v1/health', {
    auth: false,
    retryOnAuthError: false,
    signal,
  });

  return {
    health: data,
    requestId,
  };
}
