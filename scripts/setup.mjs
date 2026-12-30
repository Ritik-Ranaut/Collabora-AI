import { spawn } from 'node:child_process';
import { copyFile, access } from 'node:fs/promises';
import path from 'node:path';
import { repoRoot } from './load-env.mjs';

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const pythonCommand = process.platform === 'win32' ? 'python.exe' : 'python';

function run(command, args, cwd = repoRoot) {
  const isCmdScript = process.platform === 'win32' && /\.cmd$/i.test(command);

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: 'inherit',
      shell: isCmdScript,
      windowsHide: true,
    });

    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`${command} ${args.join(' ')} exited with ${code}`));
    });
  });
}

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

const envPath = path.join(repoRoot, '.env');
if (!(await exists(envPath))) {
  await copyFile(path.join(repoRoot, '.env.example'), envPath);
  console.log('Created .env from .env.example');
}

console.log('Installing root tooling');
await run(npmCommand, ['install']);

console.log('Installing frontend');
await run(npmCommand, ['install'], path.join(repoRoot, 'frontend'));

console.log('Installing backend');
await run(npmCommand, ['install'], path.join(repoRoot, 'backend'));

const venvDir = path.join(repoRoot, 'ai-service', '.venv');
const venvPython =
  process.platform === 'win32'
    ? path.join(venvDir, 'Scripts', 'python.exe')
    : path.join(venvDir, 'bin', 'python');

if (!(await exists(venvPython))) {
  console.log('Creating AI service virtualenv');
  await run(pythonCommand, ['-m', 'venv', venvDir]);
}

console.log('Installing AI service');
await run(venvPython, ['-m', 'pip', 'install', '--upgrade', 'pip']);
await run(
  venvPython,
  ['-m', 'pip', 'install', '-r', 'requirements.txt', '-r', 'requirements-dev.txt'],
  path.join(repoRoot, 'ai-service'),
);

console.log('Setup complete');
