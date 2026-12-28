import type { CaptureTarget } from '../../electron/shared';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import type { CaptureSettings, ImageSettings, IpCameraSettings, MediaSettings, Scene, Source } from '../types';
import { api, openSocket } from './api';
import { audioEngine } from './audioEngine';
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
  sync?: (source: Source, live: boolean) => void;
  element?: HTMLMediaElement;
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
    case 'media':
      return source.settings.asset ? `media:${source.id}:${source.settings.asset}` : null;
    case 'browser': {
      const { url, width, height } = source.settings;
      return url ? `browser:${width}x${height}:${url}` : null;
    }
    case 'ipcam': {
      const { url, username, password } = source.settings;
      return url ? `ipcam:${JSON.stringify([url, username, password])}` : null;
    }
    case 'wificam':
      return `phone:${source.settings.slot}`;
    case 'text':
    case 'scene':
      return null;
  }
}

export function needsSetup(source: Source): boolean {
  if (source.type === 'scene') return !source.settings.sceneId;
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
  private readonly phoneVideos = new Map<number, HTMLVideoElement>();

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
    useStudioStore.subscribe(
      (state) => ({ scenes: state.scenes, activeSceneId: state.activeSceneId, previewSceneId: state.previewSceneId, studioMode: state.studioMode }),
      ({ scenes }) => this.reconcile(scenes),
      { fireImmediately: true },
    );
  }

  toggleMediaPlay(sourceId: string): void {
    const entry = [...this.entries.values()].find((item) => item.key.startsWith(`media:${sourceId}:`));
    const el = entry?.element;
    if (!el) return;
    if (el.paused) void el.play().catch(() => undefined);
    else el.pause();
  }

  restartMedia(sourceId: string): void {
    const entry = [...this.entries.values()].find((item) => item.key.startsWith(`media:${sourceId}:`));
    const el = entry?.element;
    if (!el) return;
    el.currentTime = 0;
    void el.play().catch(() => undefined);
  }

  isMediaPaused(sourceId: string): boolean {
    const entry = [...this.entries.values()].find((item) => item.key.startsWith(`media:${sourceId}:`));
    return entry?.element ? entry.element.paused : true;
  }

  setPhoneStream(slot: number, stream: MediaStream | null): void {
    const previous = this.phoneVideos.get(slot);
    if (previous) previous.srcObject = null;
    if (stream) this.phoneVideos.set(slot, videoFor(stream));
    else this.phoneVideos.delete(slot);
  }

  pictureFor(source: Source): Picture | null {
    if (source.type === 'wificam') {
      const video = this.phoneVideos.get(source.settings.slot);
      return video ? videoPicture(video) : null;
    }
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
    const state = useStudioStore.getState();
    // Compute all scenes currently active (including nested scenes inside the active scene).
    const activeSceneIds = new Set<string>([state.activeSceneId]);
    const queue = [state.activeSceneId];
    while (queue.length > 0) {
      const id = queue.pop()!;
      const scene = scenes.find((s) => s.id === id);
      if (!scene) continue;
      for (const src of scene.sources) {
        if (src.visible && src.type === 'scene' && src.settings.sceneId && !activeSceneIds.has(src.settings.sceneId)) {
          activeSceneIds.add(src.settings.sceneId);
          queue.push(src.settings.sceneId);
        }
      }
    }

    const wanted = new Map<string, { source: Source; live: boolean }>();
    for (const scene of scenes) {
      const inActive = activeSceneIds.has(scene.id);
      for (const source of scene.sources) {
        const key = mediaKey(source);
        if (!key || source.type === 'wificam') continue;
        const live = inActive && source.visible;
        const prev = wanted.get(key);
        wanted.set(key, { source, live: Boolean(prev?.live || live) });
      }
    }
    for (const [key, entry] of [...this.entries]) if (!wanted.has(key)) this.dispose(entry);
    for (const [key, { source, live }] of wanted) {
      const entry = this.entries.get(key) ?? this.open(key, source);
      entry.sync?.(source, live);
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
      case 'ipcam':
        return this.openIpCamera(entry, source.settings);
      case 'image':
        return this.openImage(entry, source.settings);
      case 'media':
        return this.openMediaFile(entry, source.settings);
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

  /** Decodes static images AND animated GIF/WebP files with frame-accurate loop playback. */
  private async openImage(entry: Entry, settings: ImageSettings): Promise<void> {
    const blob = await api.image(settings.asset ?? '');
    if (entry.disposed) return;

    const ImageDecoderCtor = (globalThis as unknown as {
      ImageDecoder?: new (init: { data: BufferSource; type: string }) => {
        tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
        decode(opts: { frameIndex: number }): Promise<{ image: VideoFrame }>;
        close(): void;
      };
    }).ImageDecoder;

    const canDecodeAnimated =
      ImageDecoderCtor && (blob.type === 'image/gif' || blob.type === 'image/webp');

    if (canDecodeAnimated) {
      try {
        const decoder = new ImageDecoderCtor({ data: await blob.arrayBuffer(), type: blob.type });
        await decoder.tracks.ready;
        const count = decoder.tracks.selectedTrack?.frameCount ?? 1;
        if (count > 1) {
          const frames: { bitmap: ImageBitmap; durationMs: number }[] = [];
          const limit = Math.min(count, 300);
          for (let i = 0; i < limit; i += 1) {
            if (entry.disposed) {
              frames.forEach((f) => f.bitmap.close());
              decoder.close();
              return;
            }
            const { image } = await decoder.decode({ frameIndex: i });
            const durationMs = Math.max(20, Math.round((image.duration ?? 80_000) / 1000));
            const bitmap = await createImageBitmap(image);
            image.close();
            frames.push({ bitmap, durationMs });
          }
          decoder.close();
          if (entry.disposed) {
            frames.forEach((f) => f.bitmap.close());
            return;
          }
          const totalMs = frames.reduce((sum, f) => sum + f.durationMs, 0) || 1;
          let startedAt = performance.now();
          let loop = settings.loop !== false;
          entry.sync = (src) => {
            if (src.type === 'image') {
              const nextLoop = src.settings.loop !== false;
              if (nextLoop && !loop) startedAt = performance.now();
              loop = nextLoop;
            }
          };
          entry.cleanup.push(() => frames.forEach((f) => f.bitmap.close()));
          entry.picture = () => {
            const elapsed = performance.now() - startedAt;
            const pos = loop ? elapsed % totalMs : Math.min(elapsed, totalMs - 1);
            let acc = 0;
            for (const f of frames) {
              acc += f.durationMs;
              if (pos < acc) return { image: f.bitmap, width: f.bitmap.width, height: f.bitmap.height };
            }
            const last = frames[frames.length - 1]!;
            return { image: last.bitmap, width: last.bitmap.width, height: last.bitmap.height };
          };
          const first = frames[0]!;
          return this.ready(entry.key, first.bitmap.width, first.bitmap.height);
        }
        decoder.close();
      } catch {
        // Fall through to single-frame createImageBitmap below.
      }
    }

    const bitmap = await createImageBitmap(blob);
    if (entry.disposed) return bitmap.close();
    entry.cleanup.push(() => bitmap.close());
    entry.picture = () => ({ image: bitmap, width: bitmap.width, height: bitmap.height });
    return this.ready(entry.key, bitmap.width, bitmap.height);
  }

  /** Plays local video (MP4/WebM/MOV) or audio (MP3/WAV/OGG/M4A) files with loop & audio mix support. */
  private openMediaFile(entry: Entry, settings: MediaSettings): void {
    const url = api.mediaUrl(settings.asset ?? '');
    if (!url) return this.fail(entry, 'Media file URL is unavailable.');
    const isAudio = settings.kind === 'audio';
    const element: HTMLMediaElement = isAudio ? document.createElement('audio') : document.createElement('video');
    element.crossOrigin = 'anonymous';
    element.preload = 'auto';
    element.loop = settings.loop;
    element.playbackRate = settings.playbackRate || 1;
    if (!isAudio) (element as HTMLVideoElement).playsInline = true;
    element.src = url;
    entry.element = element;

    audioEngine.setMediaElement(entry.key, element, settings.volume, settings.muted);

    let wasLive = false;
    entry.sync = (src, live) => {
      if (src.type !== 'media') return;
      const s = src.settings;
      element.loop = s.loop;
      element.playbackRate = s.playbackRate || 1;
      audioEngine.updateMediaGain(entry.key, s.volume, s.muted || !live);
      if (live && !wasLive) {
        if (s.restartOnShow) element.currentTime = 0;
        void element.play().catch(() => undefined);
      } else if (!live && wasLive) {
        element.pause();
      }
      wasLive = live;
    };

    entry.cleanup.push(() => {
      audioEngine.setMediaElement(entry.key, null);
      element.pause();
      element.removeAttribute('src');
      element.load();
    });

    if (!isAudio) {
      const video = element as HTMLVideoElement;
      entry.picture = () => videoPicture(video);
      video.addEventListener('loadeddata', () => {
        if (!entry.disposed) this.ready(entry.key, video.videoWidth || 1280, video.videoHeight || 720);
      });
    } else {
      entry.picture = () => null;
      element.addEventListener('loadeddata', () => {
        if (!entry.disposed) useRuntimeStore.getState().setMedia(entry.key, { state: 'ready' });
      });
    }

    element.addEventListener('error', () => {
      if (!entry.disposed) this.fail(entry, 'This media file format could not be played.');
    });

    void element.play().catch(() => undefined);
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

  /** The backend sends each frame as a JPEG, and reconnects to the camera by itself. */
  private openIpCamera(entry: Entry, settings: IpCameraSettings): void {
    let socket: WebSocket | null = null;
    let current: ImageBitmap | null = null;
    let decoding = false;
    let timer = 0;
    const show = (next: ImageBitmap | null) => {
      current?.close();
      current = next;
    };
    const decode = async (data: ArrayBuffer) => {
      // Skip frames that arrive while one is decoded, so that the picture never falls behind.
      if (decoding) return;
      decoding = true;
      try {
        const bitmap = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
        if (entry.disposed) return bitmap.close();
        show(bitmap);
        this.ready(entry.key, bitmap.width, bitmap.height);
      } catch {
        // A damaged frame. The next one replaces it.
      } finally {
        decoding = false;
      }
    };
    const connect = () => {
      socket = openSocket('/ws/camera');
      socket.binaryType = 'arraybuffer';
      let final = false;
      socket.onopen = () => socket?.send(JSON.stringify(settings));
      socket.onmessage = ({ data }: MessageEvent<ArrayBuffer | string>) => {
        if (typeof data !== 'string') return void decode(data);
        const { type, message } = JSON.parse(data) as { type: 'error' | 'invalid'; message: string };
        final = type === 'invalid';
        show(null);
        useRuntimeStore.getState().setMedia(entry.key, { state: 'error', message });
      };
      socket.onclose = () => {
        if (!entry.disposed && !final) timer = window.setTimeout(connect, 1500);
      };
    };
    entry.picture = () => current && { image: current, width: current.width, height: current.height };
    entry.cleanup.push(() => {
      clearTimeout(timer);
      socket?.close();
      show(null);
    });
    connect();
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
