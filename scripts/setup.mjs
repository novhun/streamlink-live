// First-time setup: npm run setup
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { root, run, venvPython } from './python.mjs';

const MINIMUM = [3, 10];
const isWindows = process.platform === 'win32';

function findPython() {
  const candidates = isWindows
    ? [['python'], ['python3'], ['py', '-3']]
    : [['python3'], ['python3.13'], ['python3.12'], ['python3.11'], ['python3.10'], ['/opt/homebrew/bin/python3'], ['/usr/local/bin/python3']];
  for (const [command, ...prefix] of candidates) {
    const probe = spawnSync(command, [...prefix, '-c', 'import sys; print(*sys.version_info[:2])'], { encoding: 'utf8' });
    if (probe.status !== 0) continue;
    const [major, minor] = probe.stdout.trim().split(' ').map(Number);
    if (major === MINIMUM[0] && minor >= MINIMUM[1]) return [command, prefix];
  }
  return null;
}

console.log('\n1/3  Installing the desktop packages');
// npm is a script on Windows, so it needs a shell there.
run('npm', ['install'], { shell: isWindows });

console.log('\n2/3  Downloading Electron');
const electronInstall = join(root, 'node_modules', 'electron', 'install.js');
if (existsSync(electronInstall)) {
  run(process.execPath, [electronInstall]);
} else {
  run('npx', ['--no-install', 'install-electron'], { shell: isWindows });
}

console.log('\n3/3  Creating the Python environment');
if (!existsSync(venvPython)) {
  const python = findPython();
  if (!python) {
    console.error(`Python ${MINIMUM.join('.')} or later is needed. Install it from https://www.python.org/downloads/ and run "npm run setup" again.`);
    process.exit(1);
  }
  const [command, prefix] = python;
  run(command, [...prefix, '-m', 'venv', join(root, '.venv')]);
}
const quiet = process.env.CI ? [] : ['--quiet'];
run(venvPython, ['-m', 'pip', 'install', ...quiet, '--upgrade', 'pip']);
run(venvPython, ['-m', 'pip', 'install', ...quiet, '-r', join('apps', 'backend', 'requirements-dev.txt')]);

console.log('\nReady. Start the app with: npm run dev\n');
