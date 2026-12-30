const apiBase = import.meta.env.VITE_API_BASE_URL || '';

export async function getSystemHealth(signal) {
  let response;

  try {
    response = await fetch(`${apiBase}/api/v1/health`, {
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (error) {
    if (error.name === 'AbortError') {
      throw error;
    }
    throw new Error('The API is unreachable.');
  }

  const body = await response.json().catch(() => null);

  if (!response.ok || !body?.success) {
    throw new Error(body?.error?.message || `Health check failed (${response.status}).`);
  }

  return {
    health: body.data,
    requestId: response.headers.get('X-Request-Id'),
  };
}
