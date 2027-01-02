import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../http/appError.js';
import { INTERNAL_SERVICE_TOKEN_HEADER, REQUEST_ID_HEADER } from '../http/headers.js';
import { sanitize } from '../lib/sanitize.js';

const HEALTH_TIMEOUT_MS = 1500;
const DEFAULT_TIMEOUT_MS = 30000;
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

const chatPayloadSchema = z
  .object({
    prompt: z.string().min(1).max(32000).optional(),
    system_prompt: z.string().max(8000).optional(),
    messages: z
      .array(
        z.object({
          role: z.enum(['system', 'user', 'assistant']),
          content: z.string().min(1).max(32000),
        }),
      )
      .optional(),
    provider: z.enum(['gemini', 'ollama']).optional(),
    model: z.string().max(120).optional(),
    temperature: z.number().min(0).max(2).optional(),
    timeout_seconds: z.number().positive().max(180).optional(),
    max_retries: z.number().int().min(0).max(5).optional(),
    response_schema: z.record(z.any()).optional(),
    prompt_template: z
      .enum(['problem_framing', 'evidence_summary', 'structured_analysis'])
      .optional(),
    template_variables: z.record(z.string()).optional(),
  })
  .refine(
    (data) => Boolean(data.prompt || data.messages?.length || data.prompt_template),
    { message: 'Provide prompt, messages, or prompt_template' },
  );

const documentProcessSchema = z.object({
  workspace_id: z.string().min(1).max(120),
  problem_id: z.string().max(120).optional().nullable(),
  document_id: z.string().min(1).max(160),
  filename: z.string().min(1).max(255),
  content_base64: z.string().min(1),
  mime_type: z.string().max(120).optional().nullable(),
  title: z.string().max(200).optional().nullable(),
  source_url: z.string().max(1000).optional().nullable(),
  metadata: z.record(z.any()).optional(),
  chunk_size: z.number().int().min(100).max(4000).optional(),
  chunk_overlap: z.number().int().min(0).max(1000).optional(),
});

const knowledgeSearchSchema = z.object({
  workspace_id: z.string().min(1).max(120),
  query: z.string().min(1).max(4000),
  problem_id: z.string().max(120).optional().nullable(),
  document_ids: z.array(z.string()).optional().nullable(),
  top_k: z.number().int().min(1).max(25).optional(),
  min_score: z.number().min(0).max(1).optional(),
});

const ragQuerySchema = z.object({
  workspace_id: z.string().min(1).max(120),
  question: z.string().min(1).max(4000),
  problem_id: z.string().max(120).optional().nullable(),
  document_ids: z.array(z.string()).optional().nullable(),
  top_k: z.number().int().min(1).max(25).optional(),
  min_score: z.number().min(0).max(1).optional(),
  provider: z.enum(['gemini', 'ollama']).optional(),
  model: z.string().max(120).optional(),
  temperature: z.number().min(0).max(2).optional(),
});

const workflowRunSchema = z.object({
  thread_id: z.string().min(1).max(160).optional(),
  workspace_id: z.string().min(1).max(120),
  authorized_workspace_ids: z.array(z.string().min(1)).optional(),
  actor_id: z.string().max(120).optional().nullable(),
  workspace_name: z.string().max(200).optional().nullable(),
  problem_id: z.string().min(1).max(120),
  title: z.string().min(1).max(300),
  description: z.string().min(1).max(20000),
  domain: z.string().max(120).optional().nullable(),
  objectives: z.array(z.string()).optional(),
  constraints: z.array(z.string()).optional(),
  stakeholders: z.array(z.string()).optional(),
  document_ids: z.array(z.string()).optional(),
  raw_csv_data: z.string().max(200000).optional().nullable(),
  csv_filename: z.string().max(255).optional().nullable(),
  metadata: z.record(z.any()).optional(),
  max_research_iterations: z.number().int().min(0).max(3).optional(),
  max_revisions: z.number().int().min(0).max(2).optional(),
  provider: z.enum(['gemini', 'ollama']).optional(),
  model: z.string().max(120).optional(),
  max_retries: z.number().int().min(0).max(4).optional(),
  timeout_seconds: z.number().positive().max(180).optional(),
});

const workflowResumeSchema = z.object({
  decision: z.enum(['approved', 'rejected', 'revision_requested']),
  reviewer_id: z.string().max(120).optional().nullable(),
  comment: z.string().max(4000).optional().nullable(),
  selected_option_id: z.string().max(120).optional().nullable(),
});

function validateOrThrow(schema, payload) {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Invalid AI service request payload',
      result.error.issues.map((issue) => ({
        field: issue.path.join('.') || 'root',
        message: issue.message,
      })),
    );
  }
  return result.data;
}

function sanitizeDetails(details) {
  if (!details) return null;
  if (typeof details === 'string') return sanitize(details);
  if (Array.isArray(details)) {
    return details.map((item) =>
      typeof item === 'string'
        ? sanitize(item)
        : { ...item, msg: item?.msg ? sanitize(String(item.msg)) : item?.msg },
    );
  }
  return details;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function callAiService(
  route,
  {
    method = 'GET',
    body,
    requestId,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRetries = 0,
    baseUrl = env.aiServiceUrl,
    token = env.internalServiceToken,
  } = {},
) {
  if (!baseUrl || !String(baseUrl).trim() || !token || !String(token).trim()) {
    throw new AppError(
      503,
      'AI_SERVICE_UNCONFIGURED',
      'AI service URL or internal service token is not configured',
    );
  }

  const url = `${String(baseUrl).replace(/\/$/, '')}${route}`;
  let attempt = 0;

  while (attempt <= maxRetries) {
    try {
      const headers = {
        Accept: 'application/json',
        [INTERNAL_SERVICE_TOKEN_HEADER]: token,
        [REQUEST_ID_HEADER]: requestId || 'backend-ai-client',
      };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      const response = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });

      const payload = await response.json().catch(() => null);

      if (response.ok && payload?.success !== false) {
        return payload?.data ?? payload;
      }

      if (RETRYABLE_STATUSES.has(response.status) && attempt < maxRetries) {
        attempt += 1;
        await sleep(250 * 2 ** (attempt - 1));
        continue;
      }

      const errCode = payload?.error?.code || 'AI_SERVICE_ERROR';
      const errMessage = sanitize(
        payload?.error?.message || `AI service returned ${response.status}`,
      );
      throw new AppError(
        response.status >= 400 ? response.status : 502,
        errCode,
        errMessage,
        sanitizeDetails(payload?.error?.details),
      );
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      const isTimeout = error?.name === 'TimeoutError';
      if (attempt < maxRetries) {
        attempt += 1;
        await sleep(250 * 2 ** (attempt - 1));
        continue;
      }

      throw new AppError(
        isTimeout ? 504 : 503,
        isTimeout ? 'AI_SERVICE_TIMEOUT' : 'AI_SERVICE_UNAVAILABLE',
        sanitize(isTimeout ? 'AI service request timed out' : error.message),
      );
    }
  }

  throw new AppError(503, 'AI_SERVICE_UNAVAILABLE', 'AI service call failed');
}

export async function getAiServiceStatus(requestId) {
  const started = Date.now();

  try {
    const response = await fetch(`${env.aiServiceUrl}/internal/v1/health`, {
      headers: {
        Accept: 'application/json',
        [INTERNAL_SERVICE_TOKEN_HEADER]: env.internalServiceToken,
        [REQUEST_ID_HEADER]: requestId || 'backend-health',
      },
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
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

export async function getAiProviderStatus(requestId, clientOptions = {}) {
  return callAiService('/api/v1/llm/status', {
    method: 'GET',
    requestId,
    maxRetries: 1,
    timeoutMs: 5000,
    ...clientOptions,
  });
}

export async function chatWithAi(payload, requestId, clientOptions = {}) {
  const validated = validateOrThrow(chatPayloadSchema, payload);
  return callAiService('/api/v1/llm/chat', {
    method: 'POST',
    body: validated,
    requestId,
    maxRetries: 0, // LLM generation retries happen inside the AI service.
    timeoutMs: 45000,
    ...clientOptions,
  });
}

export async function processDocumentWithAi(payload, requestId, clientOptions = {}) {
  const validated = validateOrThrow(documentProcessSchema, payload);
  return callAiService('/api/v1/documents/process', {
    method: 'POST',
    body: validated,
    requestId,
    maxRetries: 1,
    timeoutMs: 60000,
    ...clientOptions,
  });
}

export async function deleteDocumentFromAi(
  documentId,
  workspaceId,
  requestId,
  clientOptions = {},
) {
  if (!documentId || !workspaceId) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'documentId and workspaceId are required',
    );
  }
  const params = new URLSearchParams({ workspace_id: workspaceId });
  return callAiService(
    `/api/v1/documents/${encodeURIComponent(documentId)}?${params.toString()}`,
    {
      method: 'DELETE',
      requestId,
      maxRetries: 1,
      timeoutMs: 10000,
      ...clientOptions,
    },
  );
}

export async function searchKnowledgeWithAi(payload, requestId, clientOptions = {}) {
  const validated = validateOrThrow(knowledgeSearchSchema, payload);
  return callAiService('/api/v1/knowledge/search', {
    method: 'POST',
    body: validated,
    requestId,
    maxRetries: 2, // Idempotent read.
    timeoutMs: 15000,
    ...clientOptions,
  });
}

export async function queryRagWithAi(payload, requestId, clientOptions = {}) {
  const validated = validateOrThrow(ragQuerySchema, payload);
  return callAiService('/api/v1/rag/query', {
    method: 'POST',
    body: validated,
    requestId,
    maxRetries: 0,
    timeoutMs: 60000,
    ...clientOptions,
  });
}

export async function startWorkflowWithAi(payload, requestId, clientOptions = {}) {
  const validated = validateOrThrow(workflowRunSchema, payload);
  return callAiService('/api/v1/workflows/run', {
    method: 'POST',
    body: validated,
    requestId,
    maxRetries: 0,
    timeoutMs: 120000,
    ...clientOptions,
  });
}

export async function resumeWorkflowWithAi(
  threadId,
  payload,
  requestId,
  clientOptions = {},
) {
  if (!threadId || !String(threadId).trim()) {
    throw new AppError(422, 'VALIDATION_ERROR', 'threadId is required');
  }
  const validated = validateOrThrow(workflowResumeSchema, payload);
  return callAiService(`/api/v1/workflows/${encodeURIComponent(threadId)}/resume`, {
    method: 'POST',
    body: validated,
    requestId,
    maxRetries: 0,
    timeoutMs: 90000,
    ...clientOptions,
  });
}

export async function getWorkflowStateFromAi(threadId, requestId, clientOptions = {}) {
  if (!threadId || !String(threadId).trim()) {
    throw new AppError(422, 'VALIDATION_ERROR', 'threadId is required');
  }
  return callAiService(`/api/v1/workflows/${encodeURIComponent(threadId)}`, {
    method: 'GET',
    requestId,
    maxRetries: 1,
    timeoutMs: 10000,
    ...clientOptions,
  });
}

export async function getWorkflowDiagramFromAi(requestId, clientOptions = {}) {
  return callAiService('/api/v1/workflows/graph/diagram', {
    method: 'GET',
    requestId,
    maxRetries: 1,
    timeoutMs: 5000,
    ...clientOptions,
  });
}

export async function getWorkflowTopologyFromAi(requestId, clientOptions = {}) {
  return callAiService('/api/v1/workflows/graph/topology', {
    method: 'GET',
    requestId,
    maxRetries: 1,
    timeoutMs: 5000,
    ...clientOptions,
  });
}

async function consumeNdjsonStream(
  route,
  {
    body,
    requestId,
    signal,
    onItem,
    baseUrl = env.aiServiceUrl,
    token = env.internalServiceToken,
  } = {},
) {
  if (!baseUrl || !String(baseUrl).trim() || !token || !String(token).trim()) {
    throw new AppError(
      503,
      'AI_SERVICE_UNCONFIGURED',
      'AI service URL or internal service token is not configured',
    );
  }

  const url = `${String(baseUrl).replace(/\/$/, '')}${route}`;
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/x-ndjson',
        'Content-Type': 'application/json',
        [INTERNAL_SERVICE_TOKEN_HEADER]: token,
        [REQUEST_ID_HEADER]: requestId || 'backend-workflow-stream',
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new AppError(499, 'WORKFLOW_ABORTED', 'Workflow stream cancelled');
    }
    throw new AppError(
      503,
      'AI_SERVICE_UNAVAILABLE',
      sanitize(error?.message || 'Could not reach AI workflow service'),
    );
  }

  if (!response.ok || !response.body) {
    const errPayload = await response.json().catch(() => null);
    throw new AppError(
      response.status >= 400 ? response.status : 502,
      errPayload?.error?.code || 'AI_SERVICE_ERROR',
      sanitize(
        errPayload?.error?.message || `AI service stream returned ${response.status}`,
      ),
      sanitizeDetails(errPayload?.error?.details),
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const parsed = JSON.parse(trimmed);
        if (onItem) {
          await onItem(parsed);
        }
      }
    }
    const tail = buffer.trim();
    if (tail) {
      const parsed = JSON.parse(tail);
      if (onItem) {
        await onItem(parsed);
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new AppError(499, 'WORKFLOW_ABORTED', 'Workflow stream cancelled');
    }
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function streamWorkflowWithAi(
  payload,
  { requestId, signal, onItem, ...clientOptions } = {},
) {
  const validated = validateOrThrow(workflowRunSchema, payload);
  return consumeNdjsonStream('/api/v1/workflows/stream', {
    body: validated,
    requestId,
    signal,
    onItem,
    ...clientOptions,
  });
}

export async function streamResumeWorkflowWithAi(
  threadId,
  payload,
  { requestId, signal, onItem, ...clientOptions } = {},
) {
  if (!threadId || !String(threadId).trim()) {
    throw new AppError(422, 'VALIDATION_ERROR', 'threadId is required');
  }
  const validated = validateOrThrow(workflowResumeSchema, payload);
  return consumeNdjsonStream(
    `/api/v1/workflows/${encodeURIComponent(threadId)}/resume/stream`,
    {
      body: validated,
      requestId,
      signal,
      onItem,
      ...clientOptions,
    },
  );
}
