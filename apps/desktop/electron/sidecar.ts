import { app } from 'electron';
import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { BackendEndpoint } from './shared';

const START_TIMEOUT_MS = 60_000;
const MAX_RESTARTS = 3;
const isWindows = process.platform === 'win32';

function firstExisting(paths: string[]): string | null {
  return paths.find((path) => existsSync(path)) ?? null;
}

function ffmpegPath(): string | null {
  const bundled = join(process.resourcesPath, 'bin', isWindows ? 'ffmpeg.exe' : 'ffmpeg');
  if (app.isPackaged) return firstExisting([bundled]);
  try {
    return createRequire(import.meta.url)('ffmpeg-static') as string | null;
  } catch {
    return null;
  }
}

function backendCommand(): { command: string; args: string[]; cwd?: string } {
  if (app.isPackaged) {
    const name = isWindows ? 'streamlink-backend.exe' : 'streamlink-backend';
    return { command: join(process.resourcesPath, 'backend', name), args: [] };
  }
  const root = join(app.getAppPath(), '..', '..');
  const python = firstExisting([
    join(root, '.venv', 'bin', 'python'),
    join(root, '.venv', 'Scripts', 'python.exe'),
  ]);
  if (!python) throw new Error('The Python environment is missing. Run "npm run setup" in the project folder first.');
  const cwd = join(root, 'apps', 'backend');
  return { command: python, args: ['-u', join(cwd, 'main.py')], cwd };
}

/** Runs the FastAPI backend, and starts it again if it crashes. */
export class Sidecar {
  private child: ChildProcess | null = null;
  private endpoint: Promise<BackendEndpoint> | null = null;
  private restarts = 0;
  private stopping = false;

  constructor(
    private readonly onRestart: (endpoint: BackendEndpoint) => void,
    private readonly onFatal: (message: string) => void,
  ) {}

  start(): Promise<BackendEndpoint> {
    this.endpoint ??= this.launch();
    return this.endpoint;
  }

  private launch(): Promise<BackendEndpoint> {
    return new Promise((resolve, reject) => {
      const token = randomBytes(32).toString('base64url');
      const { command, args, cwd } = backendCommand();
      const ffmpeg = ffmpegPath();
      const child = spawn(command, args, {
        cwd,
        env: {
          ...process.env,
          STREAMLINK_TOKEN: token,
          STREAMLINK_PARENT_WATCH: '1',
          PYTHONUTF8: '1',
          ...(ffmpeg && existsSync(ffmpeg) ? { STREAMLINK_FFMPEG: ffmpeg } : {}),
        },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      this.child = child;
      let ready = false;
      const recent: string[] = [];
      const timer = setTimeout(() => {
        reject(new Error('The media backend took too long to start.'));
        child.kill();
      }, START_TIMEOUT_MS);

      createInterface({ input: child.stdout }).on('line', (line) => {
        if (!line.startsWith('STREAMLINK_READY ')) return;
        const { controlPort } = JSON.parse(line.slice('STREAMLINK_READY '.length)) as { controlPort: number };
        ready = true;
        clearTimeout(timer);
        resolve({ url: `http://127.0.0.1:${controlPort}`, token });
      });
      createInterface({ input: child.stderr }).on('line', (line) => {
        console.log(`[backend] ${line}`);
        recent.push(line);
        if (recent.length > 12) recent.shift();
      });
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(new Error(`The media backend could not start: ${error.message}`));
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        this.child = null;
        if (!ready) {
          reject(new Error(`The media backend stopped while starting (code ${code}).\n\n${recent.join('\n')}`));
        } else if (!this.stopping) {
          this.recover(code);
        }
      });
    });
  }

  private recover(code: number | null): void {
    this.restarts += 1;
    if (this.restarts > MAX_RESTARTS) {
      this.onFatal(`The media backend keeps stopping (code ${code}). Restart StreamLink Live.`);
      return;
    }
    this.endpoint = this.launch();
    this.endpoint.then(this.onRestart, (error: Error) => this.onFatal(error.message));
  }

  /** Lets the backend finish open recordings before it exits. */
  async stop(): Promise<void> {
    this.stopping = true;
    const child = this.child;
    if (!child) return;
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    try {
      const { url, token } = await this.start();
      await fetch(`${url}/api/shutdown`, {
        method: 'POST',
        headers: { 'X-StreamLink-Token': token },
        signal: AbortSignal.timeout(35_000),
      });
    } catch {
      child.kill();
    }
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 6_000));
    await Promise.race([exited, timeout]);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
}
