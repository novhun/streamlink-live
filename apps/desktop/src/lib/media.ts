import type { CaptureTarget } from '../../electron/shared';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import type { CaptureSettings, Scene, Source } from '../types';
import { api } from './api';
import { errorText } from './format';

export interface Picture {
  image: CanvasImageSource;
  width: number;
  height: number;
}

interface Entry {
  key: string;
  disposed: boolean;
  failed: boolean;
  picture: () => Picture | null;
  cleanup: (() => void)[];
}

/** Sources with the same key share one capture. Null means "not set up yet". */
export function mediaKey(source: Source): string | null {
  switch (source.type) {
    case 'display':
    case 'window':
      return source.settings.targetId ? `${source.type}:${source.settings.targetId}` : null;
    case 'webcam':
      return source.settings.deviceId ? `webcam:${source.settings.deviceId}` : null;
    case 'image':
      return source.settings.asset ? `image:${source.settings.asset}` : null;
    case 'browser': {
      const { url, width, height } = source.settings;
      return url ? `browser:${width}x${height}:${url}` : null;
    }
    case 'wificam':
      return 'phone';
    case 'text':
      return null;
  }
}

export function needsSetup(source: Source): boolean {
  return source.type !== 'text' && mediaKey(source) === null;
}

function videoFor(stream: MediaStream): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  void video.play().catch(() => undefined);
  return video;
}

function videoPicture(video: HTMLVideoElement): Picture | null {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth) return null;
  return { image: video, width: video.videoWidth, height: video.videoHeight };
}

/** Capture ids change between runs. Screens keep their display id, and windows their title. */
function findTarget(targets: CaptureTarget[], kind: 'display' | 'window', wanted: CaptureSettings): CaptureTarget | undefined {
  return (
    targets.find((target) => target.id === wanted.targetId) ??
    targets.find((target) => kind === 'display' && wanted.displayId !== '' && target.displayId === wanted.displayId) ??
    targets.find((target) => target.name === wanted.targetName)
  );
}

class MediaManager {
  private readonly entries = new Map<string, Entry>();
  private readonly browserPictures = new Map<string, HTMLCanvasElement>();
  private phoneVideo: HTMLVideoElement | null = null;

  start(): void {
    window.streamlink.onBrowserFrame(({ id, width, height, data }) => {
      const canvas = this.browserPictures.get(id);
      if (!canvas) return;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const context = canvas.getContext('2d');
      const frame = new VideoFrame(data, { format: 'BGRA', codedWidth: width, codedHeight: height, timestamp: 0 });
      context?.clearRect(0, 0, width, height);
      context?.drawImage(frame, 0, 0);
      frame.close();
      this.ready(id, width, height);
    });
    window.streamlink.onBrowserError((id, message) => {
      const entry = this.entries.get(id);
      if (entry) this.fail(entry, message);
    });
    navigator.mediaDevices.addEventListener('devicechange', () => this.retryFailed('webcam:'));
    useStudioStore.subscribe((state) => state.scenes, (scenes) => this.reconcile(scenes), { fireImmediately: true });
  }

  setPhoneStream(stream: MediaStream | null): void {
    if (this.phoneVideo) this.phoneVideo.srcObject = null;
    this.phoneVideo = stream ? videoFor(stream) : null;
  }

  pictureFor(source: Source): Picture | null {
    if (source.type === 'wificam') return this.phoneVideo && videoPicture(this.phoneVideo);
    const key = mediaKey(source);
    return key ? (this.entries.get(key)?.picture() ?? null) : null;
  }

  retry(source: Source): void {
    const key = mediaKey(source);
    if (key) this.retryFailed(key);
  }

  private retryFailed(prefix: string): void {
    for (const [key, entry] of [...this.entries]) {
      if (entry.failed && key.startsWith(prefix)) this.dispose(entry);
    }
    this.reconcile(useStudioStore.getState().scenes);
  }

  private reconcile(scenes: Scene[]): void {
    const wanted = new Map<string, Source>();
    for (const source of scenes.flatMap((scene) => scene.sources)) {
      const key = mediaKey(source);
      if (key && key !== 'phone') wanted.set(key, source);
    }
    for (const [key, entry] of [...this.entries]) if (!wanted.has(key)) this.dispose(entry);
    for (const [key, source] of wanted) {
      const entry = this.entries.get(key) ?? this.open(key, source);
      // A second source can start to use media that is already open.
      const picture = entry.picture();
      if (picture) this.adoptSize(key, picture.width, picture.height, scenes);
    }
  }

  private open(key: string, source: Source): Entry {
    const entry: Entry = { key, disposed: false, failed: false, picture: () => null, cleanup: [] };
    this.entries.set(key, entry);
    useRuntimeStore.getState().setMedia(key, { state: 'loading' });
    this.acquire(entry, source).catch((error: unknown) => this.fail(entry, errorText(error)));
    return entry;
  }

  private async acquire(entry: Entry, source: Source): Promise<void> {
    switch (source.type) {
      case 'display':
      case 'window':
        return this.openCapture(entry, source.type, source.settings);
      case 'webcam': {
        if (!(await window.streamlink.requestAccess('camera'))) {
          throw new Error('Camera access is off. Allow it in the system’s privacy settings.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: { exact: source.settings.deviceId ?? '' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } },
        });
        return this.attachStream(entry, stream, 'The webcam was unplugged.');
      }
      case 'image': {
        const bitmap = await createImageBitmap(await api.image(source.settings.asset ?? ''));
        if (entry.disposed) return bitmap.close();
        entry.cleanup.push(() => bitmap.close());
        entry.picture = () => ({ image: bitmap, width: bitmap.width, height: bitmap.height });
        return this.ready(entry.key, bitmap.width, bitmap.height);
      }
      case 'browser': {
        const { url, width, height } = source.settings;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 0;
        this.browserPictures.set(entry.key, canvas);
        entry.cleanup.push(() => {
          this.browserPictures.delete(entry.key);
          void window.streamlink.closeBrowserSource(entry.key);
        });
        entry.picture = () => (canvas.width ? { image: canvas, width: canvas.width, height: canvas.height } : null);
        return window.streamlink.openBrowserSource(entry.key, url, width, height);
      }
    }
  }

  private async openCapture(entry: Entry, kind: 'display' | 'window', settings: CaptureSettings): Promise<void> {
    const target = findTarget(await window.streamlink.listCaptureTargets(kind === 'display' ? 'screen' : 'window', false), kind, settings);
    if (!target) {
      const access = await window.streamlink.screenAccess();
      if (access !== 'granted') throw new Error('Screen recording is off. Allow it in the system’s privacy settings, then restart the app.');
      throw new Error(kind === 'window' ? `The window “${settings.targetName}” is not open.` : 'That display is not connected.');
    }
    // Electron's way to open a screen or window by id. The DOM types don't include it.
    const video = {
      mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: target.id, maxWidth: 3840, maxHeight: 2160, maxFrameRate: 60 },
    } as unknown as MediaTrackConstraints;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
    this.attachStream(entry, stream, kind === 'window' ? 'The captured window was closed.' : 'The display capture stopped.');
  }

  private attachStream(entry: Entry, stream: MediaStream, endedMessage: string): void {
    const stop = () => stream.getTracks().forEach((track) => track.stop());
    if (entry.disposed) return stop();
    const video = videoFor(stream);
    entry.cleanup.push(() => {
      stop();
      video.srcObject = null;
    });
    entry.picture = () => videoPicture(video);
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (!entry.disposed) this.fail(entry, endedMessage);
    });
    video.addEventListener('loadeddata', () => this.ready(entry.key, video.videoWidth, video.videoHeight), { once: true });
  }

  private ready(key: string, width: number, height: number): void {
    const entry = this.entries.get(key);
    if (!entry || entry.disposed) return;
    entry.failed = false;
    if (useRuntimeStore.getState().media[key]?.state !== 'ready') useRuntimeStore.getState().setMedia(key, { state: 'ready' });
    this.adoptSize(key, width, height, useStudioStore.getState().scenes);
  }

  private adoptSize(key: string, width: number, height: number, scenes: Scene[]): void {
    const waiting = scenes.flatMap((scene) => scene.sources).filter((source) => source.autoSize && mediaKey(source) === key);
    for (const source of waiting) useStudioStore.getState().adoptMediaSize(source.id, width, height);
  }

  private fail(entry: Entry, message: string): void {
    if (entry.disposed) return;
    entry.failed = true;
    entry.picture = () => null;
    useRuntimeStore.getState().setMedia(entry.key, { state: 'error', message });
  }

  private dispose(entry: Entry): void {
    entry.disposed = true;
    entry.cleanup.forEach((clean) => clean());
    this.entries.delete(entry.key);
    useRuntimeStore.getState().setMedia(entry.key, null);
  }
}

export const mediaManager = new MediaManager();
