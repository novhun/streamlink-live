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
  openFolder(path: string): Promise<void>;
  showFile(path: string): Promise<void>;
  openBrowserSource(id: string, url: string, width: number, height: number): Promise<void>;
  closeBrowserSource(id: string): Promise<void>;
  onBrowserFrame(callback: (frame: BrowserFrame) => void): () => void;
  onBrowserError(callback: (id: string, message: string) => void): () => void;
  setLive(live: boolean): void;
  onPrepareQuit(callback: () => Promise<void>): () => void;
  toggleFullScreen(): void;
  quit(): void;
}
