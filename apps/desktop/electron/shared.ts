/** Types that cross the bridge between the main process and the studio window. */

export interface BackendEndpoint {
  url: string;
  token: string;
}

export type CaptureKind = 'screen' | 'window';

export interface CaptureTarget {
  id: string;
  name: string;
  displayId: string;
  thumbnail: string;
}

export interface BrowserFrame {
  id: string;
  width: number;
  height: number;
  /** Premultiplied BGRA pixels. */
  data: Uint8Array<ArrayBuffer>;
}

export type MediaAccess = 'not-determined' | 'granted' | 'denied' | 'restricted' | 'unknown';
export type PrivacyPane = 'camera' | 'microphone' | 'screen';

export interface NativeMenuState {
  canUndo: boolean;
  canRedo: boolean;
  hasSource: boolean;
  sourceVisible: boolean;
  sourceLocked: boolean;
  canMoveSourceUp: boolean;
  canMoveSourceDown: boolean;
  canDeleteScene: boolean;
  sceneMuted: boolean;
  studioMode: boolean;
  multiview: boolean;
  multiviewWindow: boolean;
  safeAreas: boolean;
  portrait: boolean;
  theme: 'dark' | 'light' | 'system' | 'glass';
  language: 'en' | 'km' | 'zh' | 'lo' | 'vi';
  streaming: boolean;
  recording: boolean;
  virtualcam: boolean;
  streamArmed: boolean;
  recordArmed: boolean;
  hasFolder: boolean;
  hasInfo: boolean;
  desktopMuted: boolean;
  micMuted: boolean;
  phoneMuted: boolean;
  scenes: { id: string; name: string; selected: boolean }[];
  phones: { slot: number; name: string }[];
  profiles: { id: string; name: string; active: boolean }[];
}

export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
}

export interface ReleaseEntry {
  version: string;
  tag: string;
  name: string;
  date: string;
  notes: string;
  htmlUrl: string;
  assets: ReleaseAsset[];
  recommendedAsset: ReleaseAsset | null;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  repoUrl: string;
  releases: ReleaseEntry[];
  error: string | null;
}

export type MenuCommand =
  | { type: 'settings'; tab?: 'stream' | 'video' | 'recording' | 'audio' | 'appearance' | 'camera' | 'hotkeys' }
  | { type: 'open-recordings' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'add-source'; sourceType: 'display' | 'window' | 'wificam' | 'ipcam' | 'webcam' | 'image' | 'media' | 'text' | 'browser' | 'scene' }
  | { type: 'source-rename' }
  | { type: 'source-settings' }
  | { type: 'source-effects' }
  | { type: 'source-transform' }
  | { type: 'source-fit' }
  | { type: 'source-duplicate' }
  | { type: 'source-toggle-visible' }
  | { type: 'source-toggle-locked' }
  | { type: 'source-move'; offset: -1 | 1 }
  | { type: 'source-remove' }
  | { type: 'set-orientation'; portrait: boolean }
  | { type: 'set-theme'; theme: 'dark' | 'light' | 'system' | 'glass' }
  | { type: 'set-language'; language: 'en' | 'km' | 'zh' | 'lo' | 'vi' }
  | { type: 'toggle-studio-mode' }
  | { type: 'toggle-multiview' }
  | { type: 'toggle-multiview-window' }
  | { type: 'toggle-safe-areas' }
  | { type: 'scene-add' }
  | { type: 'scene-rename' }
  | { type: 'scene-duplicate' }
  | { type: 'scene-toggle-mute' }
  | { type: 'scene-delete' }
  | { type: 'scene-select'; id: string }
  | { type: 'toggle-output'; kind: 'stream' | 'record' | 'virtualcam' }
  | { type: 'toggle-channel-mute'; channel: 'desktop' | 'mic' | 'phone' }
  | { type: 'wifi-copy-link' }
  | { type: 'wifi-new-code' }
  | { type: 'wifi-certificate' }
  | { type: 'wifi-disconnect'; slot: number }
  | { type: 'profiles-manage' }
  | { type: 'profile-switch'; id: string }
  | { type: 'profile-export' }
  | { type: 'profile-import' }
  | { type: 'check-updates' }
  | { type: 'help' };

export interface DesktopBridge {
  platform: string;
  backend(): Promise<BackendEndpoint>;
  onBackendRestart(callback: (endpoint: BackendEndpoint) => void): () => void;
  listCaptureTargets(kind: CaptureKind, withThumbnails: boolean): Promise<CaptureTarget[]>;
  requestAccess(kind: 'camera' | 'microphone'): Promise<boolean>;
  screenAccess(): Promise<MediaAccess>;
  openPrivacySettings(pane: PrivacyPane): Promise<void>;
  /** Runs `window.startLoopback()` as if the person had clicked. */
  runLoopback(): Promise<void>;
  chooseFolder(current: string): Promise<string | null>;
  saveProfileFile(defaultName: string, content: string): Promise<string | null>;
  openProfileFile(): Promise<{ fileName: string; content: string } | null>;
  openFolder(path: string): Promise<void>;
  showFile(path: string): Promise<void>;
  openBrowserSource(id: string, url: string, width: number, height: number): Promise<void>;
  closeBrowserSource(id: string): Promise<void>;
  onBrowserFrame(callback: (frame: BrowserFrame) => void): () => void;
  onBrowserError(callback: (id: string, message: string) => void): () => void;
  setLive(live: boolean): void;
  setTheme(theme: 'dark' | 'light' | 'system' | 'glass'): void;
  syncMenu(state: NativeMenuState): void;
  onMenuCommand(callback: (command: MenuCommand) => void): () => void;
  onPrepareQuit(callback: () => Promise<void>): () => void;
  checkUpdates(): Promise<UpdateCheckResult>;
  openExternal(url: string): Promise<void>;
  toggleFullScreen(): void;
  quit(): void;
}
