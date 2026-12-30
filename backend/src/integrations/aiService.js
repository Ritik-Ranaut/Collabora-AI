import { env } from '../config/env.js';
import { INTERNAL_SERVICE_TOKEN_HEADER, REQUEST_ID_HEADER } from '../http/headers.js';
import { sanitize } from '../lib/sanitize.js';

const healthTimeoutMs = 1500;

export async function getAiServiceStatus(requestId) {
  const started = Date.now();

  try {
    const response = await fetch(`${env.aiServiceUrl}/internal/v1/health`, {
      headers: {
        Accept: 'application/json',
        [INTERNAL_SERVICE_TOKEN_HEADER]: env.internalServiceToken,
        [REQUEST_ID_HEADER]: requestId || 'backend-health',
      },
      signal: AbortSignal.timeout(healthTimeoutMs),
    });

    const latencyMs = Date.now() - started;

    if (response.status === 401) {
      return { status: 'down', latencyMs, message: 'Internal authentication failed' };
    }

    if (!response.ok) {
      return {
        status: 'down',
        latencyMs,
        message: `AI service returned ${response.status}`,
      };
    }

    const body = await response.json();
    const checkpoint = body?.data?.checks?.checkpointStore?.status;
    return {
      status: body?.data?.status === 'ok' && checkpoint === 'up' ? 'up' : 'degraded',
      latencyMs,
    };
  } catch (error) {
    return {
      status: 'down',
      message: sanitize(
        error.name === 'TimeoutError' ? 'AI service timed out' : error.message,
      ),
    };
  }
}
