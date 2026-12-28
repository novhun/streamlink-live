// Runs the project's own Python, on every platform: node scripts/python.mjs <arguments>
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const venvPython = join(root, '.venv', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));

export function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

export function runPython(args) {
  if (!existsSync(venvPython)) {
    console.error('The Python environment is missing. Run "npm run setup" first.');
    process.exit(1);
  }
  run(venvPython, args);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) runPython(process.argv.slice(2));
