import { spawn } from 'node:child_process';
import path from 'node:path';
import { repoRoot } from './load-env.mjs';

const python =
  process.platform === 'win32'
    ? path.join(repoRoot, 'ai-service', '.venv', 'Scripts', 'python.exe')
    : path.join(repoRoot, 'ai-service', '.venv', 'bin', 'python');

const child = spawn(python, ['-m', ...process.argv.slice(2)], {
  cwd: path.join(repoRoot, 'ai-service'),
  stdio: 'inherit',
  shell: false,
  windowsHide: true,
});

child.on('error', (error) => {
  console.error(error.message);
  process.exit(1);
});

child.on('exit', (code) => {
  process.exit(code ?? 1);
});
