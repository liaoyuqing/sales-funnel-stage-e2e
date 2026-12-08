import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const isWindows = process.platform === 'win32';
const python =
  process.env.PYTHON_BIN ??
  (isWindows
    ? path.join(root, 'backend', '.venv', 'Scripts', 'python.exe')
    : path.join(root, 'backend', '.venv', 'bin', 'python'));

const result = spawnSync(python, ['-m', 'pytest', '-q'], {
  cwd: path.join(root, 'backend'),
  stdio: 'inherit',
  env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
});

process.exit(result.status ?? 1);
