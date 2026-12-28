// Builds the FastAPI backend into one folder that needs no Python, for a packaged build.
import { cpSync, rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { root, runPython } from './python.mjs';

const backend = join(root, 'apps', 'backend');
const output = join(root, 'apps', 'desktop', 'resources');
rmSync(join(output, 'backend'), { recursive: true, force: true });
runPython([
  '-m', 'PyInstaller', join(backend, 'main.py'),
  '--name', 'streamlink-backend',
  '--noconfirm', '--clean', '--log-level', 'WARN',
  '--add-data', `${join(backend, 'static')}${delimiter}static`,
  '--collect-submodules', 'uvicorn',
  '--collect-all', 'pyvirtualcam',
  '--distpath', join(root, 'build', 'dist'),
  '--workpath', join(root, 'build', 'work'),
  '--specpath', join(root, 'build'),
]);
cpSync(join(root, 'build', 'dist', 'streamlink-backend'), join(output, 'backend'), { recursive: true, verbatimSymlinks: true });
console.log('Backend built in apps/desktop/resources/backend');
