import { app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, nativeTheme, net, protocol, session, shell, systemPreferences } from 'electron';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BrowserSources } from './browserSources';
import { buildNativeMenu } from './menu';
import type { CaptureKind, CaptureTarget, MediaAccess, MenuCommand, NativeMenuState, PrivacyPane, ReleaseAsset, ReleaseEntry, UpdateCheckResult } from './shared';
import { Sidecar } from './sidecar';

const GITHUB_REPO = 'novhun/streamlink-live';
const REPO_URL = `https://github.com/${GITHUB_REPO}`;

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

function pickRecommendedAsset(assets: ReleaseAsset[]): ReleaseAsset | null {
  if (process.platform === 'darwin') return assets.find((a) => a.name.toLowerCase().endsWith('.dmg')) ?? null;
  if (process.platform === 'win32') return assets.find((a) => a.name.toLowerCase().endsWith('.exe')) ?? null;
  return assets[0] ?? null;
}

async function checkGitHubUpdates(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  try {
    const response = await net.fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=30`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `StreamLink-Live/${currentVersion}`,
      },
    });
    if (!response.ok) {
      return {
        currentVersion,
        latestVersion: null,
        updateAvailable: false,
        repoUrl: REPO_URL,
        releases: [],
        error: response.status === 404 ? 'No GitHub releases published yet.' : `GitHub API returned ${response.status}.`,
      };
    }
    const raw = (await response.json()) as Array<{
      tag_name?: string;
      name?: string;
      published_at?: string;
      body?: string;
      html_url?: string;
      draft?: boolean;
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
    }>;
    const releases: ReleaseEntry[] = raw
      .filter((item) => !item.draft && item.tag_name)
      .map((item) => {
        const tag = item.tag_name!;
        const version = tag.replace(/^v/i, '');
        const assets: ReleaseAsset[] = (item.assets ?? [])
          .filter((a) => a.name && a.browser_download_url && !a.name.endsWith('.blockmap'))
          .map((a) => ({ name: a.name!, url: a.browser_download_url!, size: a.size ?? 0 }));
        return {
          version,
          tag,
          name: item.name || `StreamLink Live ${tag}`,
          date: (item.published_at ?? '').slice(0, 10),
          notes: item.body ?? '',
          htmlUrl: item.html_url ?? `${REPO_URL}/releases/tag/${tag}`,
          assets,
          recommendedAsset: pickRecommendedAsset(assets),
        };
      });
    const latest = releases[0] ?? null;
    const updateAvailable = Boolean(latest && compareSemver(latest.version, currentVersion) > 0);
    return {
      currentVersion,
      latestVersion: latest?.version ?? null,
      updateAvailable,
      repoUrl: REPO_URL,
      releases,
      error: null,
    };
  } catch (error) {
    return {
      currentVersion,
      latestVersion: null,
      updateAvailable: false,
      repoUrl: REPO_URL,
      releases: [],
      error: (error as Error).message || 'Could not reach GitHub.',
    };
  }
}

const APP_ORIGIN = 'app://streamlink';
const here = fileURLToPath(new URL('.', import.meta.url));
const rendererDir = join(here, '..', 'renderer');
const appIcon = join(here, '..', '..', 'resources', 'icon.png');
const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];
const isMac = process.platform === 'darwin';

const CONTENT_POLICY = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream: http://127.0.0.1:*",
  "worker-src 'self' blob:",
  'connect-src http://127.0.0.1:* ws://127.0.0.1:*',
  "object-src 'none'",
  "frame-src 'none'",
].join('; ');

// The phone and this app are on the same network, so real addresses can be used. Hidden
// `.local` names fail on networks that block multicast.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns,CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

let studio: BrowserWindow | null = null;
let live = false;
let quitState: 'running' | 'preparing' | 'ready' = 'running';

const studioContents = () => (studio && !studio.isDestroyed() ? studio.webContents : null);
const sidecar = new Sidecar(
  (endpoint) => studioContents()?.send('backend-restart', endpoint),
  (message) => dialog.showErrorBox('StreamLink Live', message),
);
let browserSources: BrowserSources;

function serveRenderer(): void {
  protocol.handle('app', async (request) => {
    const { pathname } = new URL(request.url);
    const file = normalize(join(rendererDir, decodeURIComponent(pathname === '/' ? '/index.html' : pathname)));
    if (!file.startsWith(normalize(rendererDir) + sep) || !existsSync(file)) {
      return new Response('Not found', { status: 404 });
    }
    const response = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(response.headers);
    headers.set('Content-Security-Policy', CONTENT_POLICY);
    return new Response(response.body, { status: response.status, headers });
  });
}

function configurePermissions(): void {
  const allowed = new Set(['media', 'display-capture', 'fullscreen', 'clipboard-sanitized-write', 'speaker-selection']);
  const trusted = (url: string) => url.startsWith(APP_ORIGIN) || (devUrl !== undefined && url.startsWith(new URL(devUrl).origin));
  const studioSession = session.defaultSession;
  studioSession.setPermissionRequestHandler((contents, permission, callback) => {
    callback(allowed.has(permission) && trusted(contents.getURL()));
  });
  studioSession.setPermissionCheckHandler((_contents, permission, origin) => allowed.has(permission) && trusted(origin));
  // Only the loopback audio path uses getDisplayMedia. Screens and windows are opened by id.
  studioSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).then(
      ([screen]) => (screen ? callback({ video: screen, audio: 'loopback' }) : callback({})),
      () => callback({}),
    );
  });
}

function createWindow(): void {
  studio = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    backgroundColor: '#0f131a',
    show: false,
    title: 'StreamLink Live',
    ...(existsSync(appIcon) ? { icon: appIcon } : {}),
    titleBarStyle: 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 14, y: 12 } }
      : { titleBarOverlay: { color: '#0f131a', symbolColor: '#cbd5e1', height: 36 } }),
    webPreferences: {
      preload: join(here, '..', 'preload', 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // The programme keeps rendering while the window is hidden or minimized.
      backgroundThrottling: false,
    },
  });
  studio.once('ready-to-show', () => studio?.show());
  studio.on('close', (event) => {
    if (quitState === 'ready') return;
    event.preventDefault();
    void requestQuit();
  });
  studio.on('closed', () => (studio = null));
  studio.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (frameName === 'streamlink-multiview') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1200,
          height: 760,
          minWidth: 520,
          minHeight: 340,
          title: 'Multiview — StreamLink Live',
          backgroundColor: '#0f131a',
          autoHideMenuBar: true,
          ...(existsSync(appIcon) ? { icon: appIcon } : {}),
        },
      };
    }
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  studio.webContents.on('will-navigate', (event) => event.preventDefault());
  void studio.loadURL(devUrl ?? `${APP_ORIGIN}/index.html`);
}

/** Confirms if something is live, saves, finishes recordings, then quits. */
async function requestQuit(): Promise<void> {
  if (quitState !== 'running') return;
  quitState = 'preparing';
  if (live && studio) {
    const { response } = await dialog.showMessageBox(studio, {
      type: 'warning',
      message: 'You are live or recording.',
      detail: 'If you quit, the stream ends and the recording is saved.',
      buttons: ['Stop and quit', 'Keep going'],
      defaultId: 1,
      cancelId: 1,
    });
    if (response === 1) {
      quitState = 'running';
      return;
    }
  }
  const contents = studioContents();
  if (contents) {
    const done = new Promise<void>((resolve) => ipcMain.once('ready-to-quit', () => resolve()));
    contents.send('prepare-quit');
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 40_000))]);
  }
  browserSources.closeAll();
  await sidecar.stop();
  quitState = 'ready';
  app.quit();
}

function registerIpc(): void {
  const handle = <Args extends unknown[], Result>(channel: string, handler: (...args: Args) => Result) => {
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== studioContents()) throw new Error('Not allowed');
      return handler(...(args as Args));
    });
  };

  handle('backend', () => sidecar.start());
  handle('capture-targets', async (kind: CaptureKind, withThumbnails: boolean): Promise<CaptureTarget[]> => {
    const thumbnailSize = withThumbnails ? { width: 320, height: 180 } : { width: 0, height: 0 };
    const targets = await desktopCapturer.getSources({ types: [kind], thumbnailSize });
    const own = studio?.getMediaSourceId();
    return targets
      .filter((target) => target.id !== own)
      .map((target) => ({
        id: target.id,
        name: target.name,
        displayId: target.display_id,
        thumbnail: withThumbnails && !target.thumbnail.isEmpty() ? target.thumbnail.toDataURL() : '',
      }));
  });
  handle('request-access', (kind: 'camera' | 'microphone') =>
    isMac ? systemPreferences.askForMediaAccess(kind) : true,
  );
  handle('screen-access', (): MediaAccess => (isMac ? systemPreferences.getMediaAccessStatus('screen') : 'granted'));
  handle('open-privacy', async (pane: PrivacyPane) => {
    const mac = { camera: 'Privacy_Camera', microphone: 'Privacy_Microphone', screen: 'Privacy_ScreenCapture' }[pane];
    if (!mac) return;
    if (isMac) await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${mac}`);
    else if (process.platform === 'win32') {
      await shell.openExternal(pane === 'microphone' ? 'ms-settings:privacy-microphone' : 'ms-settings:privacy-webcam');
    }
  });
  handle('run-loopback', async () => {
    // getDisplayMedia needs a user gesture, and saved settings restore without one.
    await studioContents()?.executeJavaScript('window.startLoopback()', true);
  });
  handle('choose-folder', async (current: string) => {
    if (!studio) return null;
    const result = await dialog.showOpenDialog(studio, {
      defaultPath: current || undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });
  handle('save-profile-file', async (defaultName: string, content: string) => {
    if (!studio) return null;
    const result = await dialog.showSaveDialog(studio, {
      title: 'Export StreamLink Live Profile',
      defaultPath: defaultName,
      filters: [{ name: 'StreamLink Profile', extensions: ['streamlink.json', 'json'] }],
    });
    if (result.canceled || !result.filePath) return null;
    writeFileSync(result.filePath, content, 'utf8');
    return result.filePath;
  });
  handle('open-profile-file', async () => {
    if (!studio) return null;
    const result = await dialog.showOpenDialog(studio, {
      title: 'Import StreamLink Live Profile',
      properties: ['openFile'],
      filters: [{ name: 'StreamLink Profile', extensions: ['json'] }],
    });
    const filePath = result.canceled ? undefined : result.filePaths[0];
    if (!filePath || !existsSync(filePath)) return null;
    if (statSync(filePath).size > 80 * 1024 * 1024) throw new Error('Profile file is too large (max 80 MB).');
    return { fileName: basename(filePath), content: readFileSync(filePath, 'utf8') };
  });
  handle('open-folder', async (path: string) => {
    if (existsSync(path) && statSync(path).isDirectory()) await shell.openPath(path);
  });
  handle('show-file', (path: string) => {
    if (existsSync(path)) shell.showItemInFolder(path);
  });
  handle('browser-open', (id: string, url: string, width: number, height: number) =>
    browserSources.open(id, url, width, height),
  );
  handle('browser-close', (id: string) => browserSources.close(id));
  handle('check-updates', () => checkGitHubUpdates());
  handle('open-external', async (url: string) => {
    if (url.startsWith('https://')) await shell.openExternal(url);
  });

  ipcMain.on('set-live', (_event, value: boolean) => (live = value));
  ipcMain.on('set-theme', (_event, theme: 'dark' | 'light' | 'system' | 'glass') => {
    nativeTheme.themeSource = theme === 'glass' ? 'dark' : theme;
    if (!isMac && studio && !studio.isDestroyed()) {
      const dark = theme === 'dark' || theme === 'glass' || (theme === 'system' && nativeTheme.shouldUseDarkColors);
      studio.setTitleBarOverlay({
        color: dark ? '#0f131a' : '#eef2f7',
        symbolColor: dark ? '#cbd5e1' : '#334155',
        height: 36,
      });
    }
  });
  ipcMain.on('sync-menu', (_event, state: NativeMenuState) => setNativeMenu(state));
  ipcMain.on('toggle-full-screen', () => studio?.setFullScreen(!studio.isFullScreen()));
  ipcMain.on('quit', () => void requestQuit());
}

function sendMenuCommand(command: MenuCommand): void {
  studioContents()?.send('menu-command', command);
}

function setNativeMenu(state: NativeMenuState | null = null): void {
  Menu.setApplicationMenu(buildNativeMenu(state, sendMenuCommand, () => void requestQuit()));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (studio?.isMinimized()) studio.restore();
    studio?.focus();
  });
  app.on('before-quit', (event) => {
    if (quitState === 'ready' || !studio) return;
    event.preventDefault();
    void requestQuit();
  });
  app.on('window-all-closed', () => app.quit());

  void app.whenReady().then(async () => {
    if (isMac && !app.isPackaged && existsSync(appIcon)) app.dock?.setIcon(appIcon);
    browserSources = new BrowserSources(studioContents);
    serveRenderer();
    configurePermissions();
    registerIpc();
    setNativeMenu();
    createWindow();
    try {
      await sidecar.start();
    } catch (error) {
      dialog.showErrorBox('StreamLink Live can’t start', (error as Error).message);
      quitState = 'ready';
      app.quit();
    }
  });
}
