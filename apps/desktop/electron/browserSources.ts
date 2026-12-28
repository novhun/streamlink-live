import { BrowserWindow, type WebContents, session } from 'electron';
import type { BrowserFrame } from './shared';

const PARTITION = 'browser-sources';
const FRAME_RATE = 30;

/** Renders web pages off screen, and sends their pixels to the studio window. */
export class BrowserSources {
  private readonly windows = new Map<string, BrowserWindow>();

  constructor(private readonly studio: () => WebContents | null) {
    const isolated = session.fromPartition(PARTITION);
    isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    isolated.setPermissionCheckHandler(() => false);
  }

  async open(id: string, url: string, width: number, height: number): Promise<void> {
    this.close(id);
    const target = new URL(url);
    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
      throw new Error('Browser sources can only open http and https addresses.');
    }
    const window = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      width: Math.min(1920, Math.max(16, Math.round(width))),
      height: Math.min(1080, Math.max(16, Math.round(height))),
      useContentSize: true,
      webPreferences: { offscreen: true, sandbox: true, partition: PARTITION, backgroundThrottling: false },
    });
    this.windows.set(id, window);
    const contents = window.webContents;
    contents.setAudioMuted(true);
    contents.setFrameRate(FRAME_RATE);
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('paint', (_event, _dirty, image) => {
      const size = image.getSize();
      if (!size.width || !size.height) return;
      const data = new Uint8Array(image.toBitmap());
      // On a high-density display the bitmap is larger than the logical size.
      const scale = Math.sqrt(data.length / (size.width * size.height * 4));
      const frame: BrowserFrame = {
        id,
        width: Math.round(size.width * scale),
        height: Math.round(size.height * scale),
        data,
      };
      if (frame.width * frame.height * 4 === data.length) this.studio()?.send('browser-frame', frame);
    });
    contents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      const aborted = code === -3;
      if (isMainFrame && !aborted) this.studio()?.send('browser-error', id, `The page did not load: ${description}`);
    });
    // `did-fail-load` reports the failure.
    window.loadURL(target.href).catch(() => undefined);
  }

  close(id: string): void {
    this.windows.get(id)?.destroy();
    this.windows.delete(id);
  }

  closeAll(): void {
    for (const id of [...this.windows.keys()]) this.close(id);
  }
}
