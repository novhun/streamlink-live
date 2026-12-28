import { DEFAULT_EFFECTS } from '../lib/effects';
import { CANVAS_HEIGHT, CANVAS_WIDTH, LANDSCAPE_CANVAS, NO_CROP, type Rect, type Size } from '../lib/geometry';
import { DEFAULT_HOTKEYS } from '../lib/hotkeys';
import { layoutText } from '../lib/text';
import {
  type AudioChannel,
  type ChannelId,
  isCamera,
  type Scene,
  type SettingsByType,
  type Source,
  type SourceType,
  type StudioSettings,
  type TextSettings,
  type Transform,
  type TransitionType,
} from '../types';

export interface StudioConfig {
  version: 1;
  scenes: Scene[];
  activeSceneId: string;
  studioMode: boolean;
  audio: Record<ChannelId, AudioChannel>;
  transition: { type: TransitionType; duration: number };
  armed: { stream: boolean; record: boolean };
  safeAreas: boolean;
  /** Shows all scenes live, below the programme. */
  multiview: boolean;
  settings: StudioSettings;
}

export const FULL: Rect = { x: 0, y: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT };

export function fullRect(canvas: Size = LANDSCAPE_CANVAS): Rect {
  return { x: 0, y: 0, width: canvas.width, height: canvas.height };
}

function pipRect(canvas: Size = LANDSCAPE_CANVAS): Rect {
  if (canvas.height > canvas.width) {
    const width = 360;
    const height = 480;
    return { x: canvas.width - width - 40, y: canvas.height - height - 40, width, height };
  }
  return { x: canvas.width - 520, y: canvas.height - 310, width: 480, height: 270 };
}

export const SOURCE_NAMES: Record<SourceType, string> = {
  display: 'Display Capture',
  window: 'Window Capture',
  wificam: 'Wi-Fi Camera (Phone)',
  ipcam: 'Network Camera',
  webcam: 'Local Webcam',
  image: 'Logo / GIF Overlay',
  media: 'Video / Audio',
  text: 'Text Overlay',
  browser: 'Browser Overlay',
  scene: 'Scene',
};

export const STREAM_SERVERS = {
  youtube: 'rtmps://a.rtmps.youtube.com:443/live2',
  facebook: 'rtmps://live-api-s.facebook.com:443/rtmp/',
  // TikTok gives each account its own server address.
  tiktok: '',
  custom: '',
} as const;

const TEXT: TextSettings = {
  text: 'Your text here',
  fontFamily: 'system-ui, sans-serif',
  fontSize: 64,
  bold: true,
  align: 'left',
  color: '#ffffff',
  background: '#0f131a',
};

const DEFAULT_SETTINGS: { [T in SourceType]: () => SettingsByType[T] } = {
  display: () => ({ targetId: null, displayId: '', targetName: '' }),
  window: () => ({ targetId: null, displayId: '', targetName: '' }),
  wificam: () => ({ slot: 1 }),
  ipcam: () => ({ url: '', username: '', password: '' }),
  webcam: () => ({ deviceId: null, deviceName: '' }),
  image: () => ({ asset: null, fileName: '', loop: true }),
  media: () => ({ asset: null, fileName: '', kind: 'video', loop: true, volume: 100, muted: false, playbackRate: 1, restartOnShow: true }),
  text: () => ({ ...TEXT }),
  browser: () => ({ url: '', width: 1280, height: 720 }),
  scene: () => ({ sceneId: null }),
};

export const newId = () => crypto.randomUUID();

export function transformFor(box: Rect, extra: Partial<Transform> = {}): Transform {
  return { ...box, crop: { ...NO_CROP }, opacity: 1, flipH: false, radius: 0, ...extra };
}

function textTransform(settings: TextSettings, center?: { x: number; y: number }): Transform {
  const { width, height } = layoutText(settings);
  const box = center ? { x: center.x - width / 2, y: center.y - height / 2 } : { x: 60, y: 60 };
  return transformFor({ ...box, width, height });
}

export function createSource(type: SourceType, overrides: Partial<Source> = {}, canvas: Size = LANDSCAPE_CANVAS): Source {
  const settings = overrides.settings ?? DEFAULT_SETTINGS[type]();
  const transform =
    type === 'text'
      ? textTransform(settings as TextSettings)
      : isCamera(type)
        ? transformFor(pipRect(canvas), { radius: 16 })
        : type === 'image'
          ? transformFor({ x: 60, y: 60, width: 320, height: 180 })
          : transformFor(fullRect(canvas));
  return {
    id: newId(),
    type,
    name: SOURCE_NAMES[type],
    visible: true,
    locked: false,
    transform,
    effects: { ...DEFAULT_EFFECTS },
    autoSize: type === 'image' || type === 'media' || type === 'browser' || type === 'display' || type === 'window',
    ...overrides,
    settings,
  } as Source;
}

const createScene = (name: string, sources: Source[] = []): Scene => ({ id: newId(), name, muted: false, sources });
export { createScene };

function caption(text: string, name: string, fontSize: number, center: { x: number; y: number }): Source {
  const settings: TextSettings = { ...TEXT, text, fontSize, align: 'center', background: null };
  return createSource('text', { name, settings, transform: textTransform(settings, center) });
}

export function defaultConfig(): StudioConfig {
  const live = createScene('Default Live Scene', [
    createSource('wificam'),
    createSource('image', { visible: false }),
    createSource('text', { visible: false }),
    createSource('display'),
  ]);
  const half = CANVAS_WIDTH / 2;
  return {
    version: 1,
    scenes: [
      live,
      createScene('Intro / BRB', [caption('Be right back', 'BRB Title', 140, { x: half, y: CANVAS_HEIGHT / 2 })]),
      createScene('Gameplay / Screen', [createSource('wificam'), createSource('display')]),
      createScene('Wi-Fi Cam Only', [createSource('wificam', { transform: transformFor(FULL) })]),
      createScene('Q&A Setup', [
        caption('Q&A', 'Q&A Title', 96, { x: half, y: 130 }),
        createSource('wificam', { transform: transformFor({ x: 60, y: 260, width: 880, height: 660 }, { radius: 16 }) }),
        createSource('webcam', { transform: transformFor({ x: 980, y: 260, width: 880, height: 660 }, { radius: 16 }) }),
      ]),
    ],
    activeSceneId: live.id,
    studioMode: false,
    audio: {
      desktop: { volumeDb: 0, muted: false, device: 'loopback', delayMs: 0, monitor: false },
      mic: { volumeDb: 0, muted: false, device: 'default', delayMs: 0, monitor: false },
      phone: { volumeDb: 0, muted: false, device: 'phone', delayMs: 0, monitor: false },
    },
    transition: { type: 'fade', duration: 300 },
    armed: { stream: true, record: true },
    safeAreas: false,
    multiview: false,
    settings: {
      stream: { service: 'youtube', server: STREAM_SERVERS.youtube, key: '' },
      video: { resolution: '1920x1080', fps: 60, bitrate: 6000, encoder: 'auto' },
      recording: { directory: '', container: 'mp4', bitrate: 16000 },
      audio: { bitrate: 160, noiseSuppression: true, echoCancellation: true, autoGainControl: false },
      ui: { theme: 'dark', language: 'en' },
      network: { preferredIp: '' },
      hotkeys: { ...DEFAULT_HOTKEYS },
    },
  };
}

/** Accepts a saved config, and fills in what an older or edited file lacks. */
export function restoreConfig(saved: unknown): StudioConfig {
  const base = defaultConfig();
  if (!saved || typeof saved !== 'object') return base;
  const data = saved as Partial<StudioConfig>;
  const scenes = (Array.isArray(data.scenes) ? data.scenes : []).flatMap((scene): Scene[] => {
    if (!scene || typeof scene.id !== 'string' || !Array.isArray(scene.sources)) return [];
    const sources = scene.sources
      .filter((source) => source && source.type in DEFAULT_SETTINGS)
      .map((source) => {
        const fresh = createSource(source.type);
        return {
          ...fresh,
          ...source,
          settings: { ...fresh.settings, ...source.settings },
          transform: { ...fresh.transform, ...source.transform, crop: { ...NO_CROP, ...source.transform?.crop } },
          effects: { ...DEFAULT_EFFECTS, ...source.effects },
        } as Source;
      });
    return [{ id: scene.id, name: String(scene.name ?? 'Scene'), muted: Boolean(scene.muted), sources }];
  });
  const kept = scenes.length > 0 ? scenes : base.scenes;
  const settings = data.settings;
  return {
    version: 1,
    scenes: kept,
    activeSceneId: kept.some((scene) => scene.id === data.activeSceneId) ? data.activeSceneId! : kept[0]!.id,
    studioMode: Boolean(data.studioMode),
    audio: {
      // Always start with local speaker monitoring off so opening the app never triggers echo/feedback.
      desktop: { ...base.audio.desktop, ...data.audio?.desktop, monitor: false },
      mic: { ...base.audio.mic, ...data.audio?.mic, monitor: false },
      phone: { ...base.audio.phone, ...data.audio?.phone, monitor: false },
    },
    transition: { ...base.transition, ...data.transition },
    armed: { ...base.armed, ...data.armed },
    safeAreas: Boolean(data.safeAreas),
    multiview: Boolean(data.multiview),
    settings: {
      stream: { ...base.settings.stream, ...settings?.stream },
      video: { ...base.settings.video, ...settings?.video },
      recording: { ...base.settings.recording, ...settings?.recording },
      audio: { ...base.settings.audio, ...settings?.audio },
      ui: { ...base.settings.ui, ...settings?.ui },
      network: { ...base.settings.network, ...settings?.network },
      hotkeys: { ...base.settings.hotkeys, ...settings?.hotkeys },
    },
  };
}
