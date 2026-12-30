import path from 'node:path';
import { loadEnvFile, repoRoot } from './load-env.mjs';

await loadEnvFile(path.join(repoRoot, '.env'));

const token = process.env.INTERNAL_SERVICE_TOKEN;
const backendUrl = (process.env.BACKEND_URL || 'http://127.0.0.1:4000').replace(
  /\/$/,
  '',
);
const aiUrl = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
const frontendUrl = (process.env.FRONTEND_URL || 'http://127.0.0.1:5173').replace(
  /\/$/,
  '',
);
const checks = [
  {
    name: 'backend liveness',
    url: `${backendUrl}/health`,
    expectStatus: 200,
  },
  {
    name: 'backend readiness',
    url: `${backendUrl}/ready`,
    expectStatus: 200,
    assertJson(body) {
      return body?.data?.status === 'ok';
    },
  },
  {
    name: 'backend api health',
    url: `${backendUrl}/api/v1/health`,
    expectStatus: 200,
    assertJson(body) {
      const checks = body?.data?.checks;
      return (
        body?.success === true &&
        checks?.mongodb?.status === 'up' &&
        checks?.redis?.status === 'up' &&
        checks?.queue?.status === 'up' &&
        checks?.aiService?.status === 'up'
      );
    },
  },
  {
    name: 'unknown api route',
    url: `${backendUrl}/api/v1/does-not-exist`,
    expectStatus: 404,
    assertJson(body) {
      return (
        body?.success === false &&
        body?.error?.code === 'NOT_FOUND' &&
        body?.error?.requestId
      );
    },
  },
  {
    name: 'ai liveness',
    url: `${aiUrl}/health`,
    expectStatus: 200,
  },
  {
    name: 'ai readiness',
    url: `${aiUrl}/ready`,
    expectStatus: 200,
    assertJson(body) {
      return body?.data?.checks?.checkpointStore?.resumable === true;
    },
  },
  {
    name: 'ai internal health',
    url: `${aiUrl}/internal/v1/health`,
    expectStatus: 200,
    headers: { 'X-Internal-Service-Token': token || '' },
    assertJson(body) {
      return body?.data?.libraries?.imports?.langgraph === true;
    },
  },
  {
    name: 'ai internal auth rejected',
    url: `${aiUrl}/internal/v1/health`,
    expectStatus: 401,
    assertJson(body) {
      return body?.success === false && body?.error?.code === 'UNAUTHORIZED';
    },
  },
  {
    name: 'socket.io',
    url: `${backendUrl}/socket.io/?EIO=4&transport=polling`,
    expectStatus: 200,
  },
  {
    name: 'frontend',
    url: frontendUrl,
    expectStatus: 200,
  },
];

let failed = 0;

for (const check of checks) {
  try {
    const response = await fetch(check.url, { headers: check.headers });
    const text = await response.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }

    const jsonOk = check.assertJson ? check.assertJson(body) : true;
    if (response.status !== check.expectStatus || !jsonOk) {
      failed += 1;
      console.error(`FAIL ${check.name} status=${response.status}`);
      console.error(text.slice(0, 400));
      continue;
    }

    console.log(`OK   ${check.name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${check.name} ${error.message}`);
  }
}

if (failed > 0) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}

console.log('All foundation checks passed');
