import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { loadEnvFile, repoRoot } from './load-env.mjs';

await loadEnvFile();

const python =
  process.platform === 'win32'
    ? path.join(repoRoot, 'ai-service', '.venv', 'Scripts', 'python.exe')
    : path.join(repoRoot, 'ai-service', '.venv', 'bin', 'python');

try {
  await access(python);
} catch {
  console.error('AI virtualenv not found. Run npm run setup.');
  process.exit(1);
}

const port = process.env.AI_SERVICE_PORT || '8000';
const host = process.env.AI_SERVICE_HOST || '127.0.0.1';

const child = spawn(
  python,
  ['-m', 'uvicorn', 'app.main:app', '--reload', '--host', host, '--port', port],
  {
    cwd: path.join(repoRoot, 'ai-service'),
    stdio: 'inherit',
    shell: false,
    windowsHide: true,
  },
);

child.on('error', (error) => {
  console.error(error.message);
  process.exit(1);
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    child.kill(signal);
  });
}
