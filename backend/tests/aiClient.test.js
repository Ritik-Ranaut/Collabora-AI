import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';

process.env.MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/collabora_client_test';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379/0';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:18000';
process.env.INTERNAL_SERVICE_TOKEN = 'test-internal-service-token-at-least-24-chars';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-key-must-be-at-least-32-chars-01';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-key-must-be-at-least-32-chars-02';

const {
  chatWithAi,
  deleteDocumentFromAi,
  getAiProviderStatus,
  getWorkflowDiagramFromAi,
  getWorkflowStateFromAi,
  processDocumentWithAi,
  queryRagWithAi,
  resumeWorkflowWithAi,
  searchKnowledgeWithAi,
  startWorkflowWithAi,
} = await import('../src/integrations/aiService.js');

let server;
let baseUrl;
let searchAttempts = 0;
let chatAttempts = 0;

describe('Node.js internal AI service client', () => {
  before(async () => {
    server = http.createServer(async (req, res) => {
      const token = req.headers['x-internal-service-token'];
      if (token !== process.env.INTERNAL_SERVICE_TOKEN) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Invalid token' },
          }),
        );
        return;
      }

      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;

      if (req.url === '/api/v1/llm/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: { providers: { gemini: {} } } }));
        return;
      }

      if (req.url === '/api/v1/llm/chat') {
        chatAttempts += 1;
        if (body.prompt === 'FAIL_503') {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: false,
              error: { code: 'PROVIDER_UNCONFIGURED', message: 'Missing key' },
            }),
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            data: { provider: 'gemini', model: 'gemini-2.0-flash', content: body.prompt },
          }),
        );
        return;
      }

      if (
        req.method === 'DELETE' &&
        req.url.startsWith('/api/v1/documents/doc%201?workspace_id=ws-1')
      ) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            data: { workspace_id: 'ws-1', document_id: 'doc 1', deleted_chunks: 3 },
          }),
        );
        return;
      }

      if (req.url === '/api/v1/documents/process') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            data: { document_id: body.document_id, stored: true, chunk_count: 2 },
          }),
        );
        return;
      }

      if (req.url === '/api/v1/knowledge/search') {
        searchAttempts += 1;
        if (searchAttempts === 1) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: false,
              error: { code: 'SERVICE_UNAVAILABLE', message: 'Temporary hiccup' },
            }),
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            data: { workspace_id: body.workspace_id, results: [] },
          }),
        );
        return;
      }

      if (req.url === '/api/v1/rag/query') {
        if (body.question === 'SLOW') {
          setTimeout(() => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: {} }));
          }, 500);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            data: { answer: 'Grounded answer [S1]', sufficient_evidence: true },
          }),
        );
        return;
      }

      if (req.url === '/api/v1/workflows/graph/diagram') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            data: { format: 'mermaid', diagram: 'graph TD; A-->B;' },
          }),
        );
        return;
      }

      if (req.url === '/api/v1/workflows/run') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            data: {
              thread_id: body.thread_id || 'wf-1',
              workflow_status: 'awaiting_approval',
              interrupted: true,
            },
          }),
        );
        return;
      }

      if (req.method === 'GET' && req.url === '/api/v1/workflows/wf-1') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            data: { thread_id: 'wf-1', workflow_status: 'awaiting_approval' },
          }),
        );
        return;
      }

      if (req.method === 'POST' && req.url === '/api/v1/workflows/wf-1/resume') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            data: { thread_id: 'wf-1', workflow_status: 'completed' },
          }),
        );
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: { code: 'NOT_FOUND' } }));
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('forwards auth headers and handles status, chat, doc process, and RAG', async () => {
    const status = await getAiProviderStatus('req-1', { baseUrl });
    assert.ok(status.providers.gemini);

    const chat = await chatWithAi({ prompt: 'Hello AI' }, 'req-2', { baseUrl });
    assert.equal(chat.content, 'Hello AI');

    const doc = await processDocumentWithAi(
      {
        workspace_id: 'ws-1',
        document_id: 'doc-1',
        filename: 'report.txt',
        content_base64: Buffer.from('hello').toString('base64'),
      },
      'req-3',
      { baseUrl },
    );
    assert.equal(doc.stored, true);

    const rag = await queryRagWithAi(
      { workspace_id: 'ws-1', question: 'Summarize findings' },
      'req-4',
      { baseUrl },
    );
    assert.equal(rag.sufficient_evidence, true);
  });

  it('retries safe idempotent searches on transient 503', async () => {
    searchAttempts = 0;
    const result = await searchKnowledgeWithAi(
      { workspace_id: 'ws-1', query: 'cooling load' },
      'req-retry',
      { baseUrl },
    );
    assert.equal(searchAttempts, 2);
    assert.equal(result.workspace_id, 'ws-1');
  });

  it('validates payloads, translates 401 cleanly, and enforces timeouts', async () => {
    await assert.rejects(
      () => chatWithAi({}, 'req-bad', { baseUrl }),
      (err) => err.statusCode === 422 && err.code === 'VALIDATION_ERROR',
    );

    await assert.rejects(
      () => getAiProviderStatus('req-unauth', { baseUrl, token: 'wrong-token' }),
      (err) => err.statusCode === 401 && err.code === 'UNAUTHORIZED',
    );

    await assert.rejects(
      () =>
        queryRagWithAi({ workspace_id: 'ws-1', question: 'SLOW' }, 'req-timeout', {
          baseUrl,
          timeoutMs: 60,
        }),
      (err) => err.statusCode === 504 && err.code === 'AI_SERVICE_TIMEOUT',
    );

    // Missing token/baseUrl fails fast without firing a request.
    await assert.rejects(
      () => getAiProviderStatus('req-noconf', { baseUrl, token: '   ' }),
      (err) => err.statusCode === 503 && err.code === 'AI_SERVICE_UNCONFIGURED',
    );

    // LLM chat must NOT double-retry on 503 (retries are owned by AI service).
    chatAttempts = 0;
    await assert.rejects(
      () => chatWithAi({ prompt: 'FAIL_503' }, 'req-no-retry', { baseUrl }),
      (err) => err.statusCode === 503 && err.code === 'PROVIDER_UNCONFIGURED',
    );
    assert.equal(chatAttempts, 1);

    // deleteDocumentFromAi URL-encodes document IDs and validates inputs.
    await assert.rejects(
      () => deleteDocumentFromAi('', 'ws-1', 'req-del-bad', { baseUrl }),
      (err) => err.statusCode === 422 && err.code === 'VALIDATION_ERROR',
    );
    const deleted = await deleteDocumentFromAi('doc 1', 'ws-1', 'req-del', { baseUrl });
    assert.equal(deleted.deleted_chunks, 3);

    // Multi-agent workflow client methods validate inputs and round-trip cleanly.
    const diagram = await getWorkflowDiagramFromAi('req-wf-diag', { baseUrl });
    assert.equal(diagram.format, 'mermaid');

    const started = await startWorkflowWithAi(
      {
        thread_id: 'wf-1',
        workspace_id: 'ws-1',
        problem_id: 'prob-1',
        title: 'Cooling load reduction',
        description: 'Peak cooling demand strains transit hubs.',
      },
      'req-wf-run',
      { baseUrl },
    );
    assert.equal(started.workflow_status, 'awaiting_approval');

    const snapshot = await getWorkflowStateFromAi('wf-1', 'req-wf-get', { baseUrl });
    assert.equal(snapshot.thread_id, 'wf-1');

    await assert.rejects(
      () =>
        resumeWorkflowWithAi('wf-1', { decision: 'invalid' }, 'req-wf-bad', { baseUrl }),
      (err) => err.statusCode === 422 && err.code === 'VALIDATION_ERROR',
    );
    const resumed = await resumeWorkflowWithAi(
      'wf-1',
      { decision: 'approved', reviewer_id: 'u-1' },
      'req-wf-resume',
      { baseUrl },
    );
    assert.equal(resumed.workflow_status, 'completed');
  });
});
