import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { BackendEndpoint, BrowserFrame, DesktopBridge, MenuCommand } from './shared';

function listen<Args extends unknown[]>(channel: string, callback: (...args: Args) => void): () => void {
  const handler = (_event: IpcRendererEvent, ...args: unknown[]) => callback(...(args as Args));
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const bridge: DesktopBridge = {
  platform: process.platform,
  backend: () => ipcRenderer.invoke('backend'),
  onBackendRestart: (callback) => listen<[BackendEndpoint]>('backend-restart', callback),
  listCaptureTargets: (kind, withThumbnails) => ipcRenderer.invoke('capture-targets', kind, withThumbnails),
  requestAccess: (kind) => ipcRenderer.invoke('request-access', kind),
  screenAccess: () => ipcRenderer.invoke('screen-access'),
  openPrivacySettings: (pane) => ipcRenderer.invoke('open-privacy', pane),
  runLoopback: () => ipcRenderer.invoke('run-loopback'),
  chooseFolder: (current) => ipcRenderer.invoke('choose-folder', current),
  saveProfileFile: (defaultName, content) => ipcRenderer.invoke('save-profile-file', defaultName, content),
  openProfileFile: () => ipcRenderer.invoke('open-profile-file'),
  openFolder: (path) => ipcRenderer.invoke('open-folder', path),
  showFile: (path) => ipcRenderer.invoke('show-file', path),
  openBrowserSource: (id, url, width, height) => ipcRenderer.invoke('browser-open', id, url, width, height),
  closeBrowserSource: (id) => ipcRenderer.invoke('browser-close', id),
  onBrowserFrame: (callback) => listen<[BrowserFrame]>('browser-frame', callback),
  onBrowserError: (callback) => listen<[string, string]>('browser-error', callback),
  setLive: (live) => ipcRenderer.send('set-live', live),
  setTheme: (theme) => ipcRenderer.send('set-theme', theme),
  syncMenu: (state) => ipcRenderer.send('sync-menu', state),
  onMenuCommand: (callback) => listen<[MenuCommand]>('menu-command', callback),
  onPrepareQuit: (callback) =>
    listen('prepare-quit', () => {
      void callback().finally(() => ipcRenderer.send('ready-to-quit'));
    }),
  checkUpdates: () => ipcRenderer.invoke('check-updates'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  toggleFullScreen: () => ipcRenderer.send('toggle-full-screen'),
  quit: () => ipcRenderer.send('quit'),
};

contextBridge.exposeInMainWorld('streamlink', bridge);
