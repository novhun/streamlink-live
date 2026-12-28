export type SourceType = 'display' | 'window' | 'wificam' | 'ipcam' | 'webcam' | 'image' | 'media' | 'text' | 'browser' | 'scene';

export interface Crop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Position on the active canvas (1920x1080 or 1080x1920). Crop values are fractions of the media. */
export interface Transform {
  x: number;
  y: number;
  width: number;
  height: number;
  crop: Crop;
  opacity: number;
  flipH: boolean;
  radius: number;
}

export type EffectPreset = 'none' | 'vivid' | 'warm' | 'cool' | 'cinema' | 'bw' | 'vintage' | 'soft' | 'neon' | 'lightSweep';
export type AnimationType = 'none' | 'float' | 'pulse' | 'bounce' | 'shake' | 'spin' | 'swing' | 'slideLeft' | 'slideRight' | 'fadeLoop';

export interface SourceEffects {
  preset: EffectPreset;
  brightness: number;
  contrast: number;
  saturate: number;
  hueRotate: number;
  blur: number;
  grayscale: number;
  sepia: number;
  invert: number;
  vignette: number;
  borderWidth: number;
  borderColor: string;
  shadow: boolean;
  lightSweep: boolean;
  lightSweepColor: string;
  lightSweepAngle: number;
  lightSweepWidth: number;
  lightSweepIntensity: number;
  lightSweepSpeed: number;
  animation: AnimationType;
  animationSpeed: number;
  animationIntensity: number;
}

export interface CaptureSettings {
  targetId: string | null;
  displayId: string;
  targetName: string;
}

export interface WebcamSettings {
  deviceId: string | null;
  deviceName: string;
}

export interface PhoneSettings {
  /** The camera number that a phone gets when it connects, from 1. */
  slot: number;
}

export interface IpCameraSettings {
  url: string;
  username: string;
  password: string;
}

export interface ImageSettings {
  asset: string | null;
  fileName: string;
  loop: boolean;
}

export interface MediaSettings {
  asset: string | null;
  fileName: string;
  kind: 'video' | 'audio';
  loop: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  restartOnShow: boolean;
}

export interface TextSettings {
  text: string;
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  align: 'left' | 'center' | 'right';
  color: string;
  background: string | null;
}

export interface BrowserSettings {
  url: string;
  width: number;
  height: number;
}

export interface SceneSourceSettings {
  sceneId: string | null;
}

export interface SettingsByType {
  display: CaptureSettings;
  window: CaptureSettings;
  wificam: PhoneSettings;
  ipcam: IpCameraSettings;
  webcam: WebcamSettings;
  image: ImageSettings;
  media: MediaSettings;
  text: TextSettings;
  browser: BrowserSettings;
  scene: SceneSourceSettings;
}

interface SourceBase {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  transform: Transform;
  effects: SourceEffects;
  /** True until the box has taken the shape of its media once. */
  autoSize: boolean;
}

export type SourceOf<T extends SourceType> = SourceBase & { type: T; settings: SettingsByType[T] };
export type Source = { [T in SourceType]: SourceOf<T> }[SourceType];

export interface Scene {
  id: string;
  name: string;
  muted: boolean;
  /** Top layer first. */
  sources: Source[];
}

export type ChannelId = 'desktop' | 'mic' | 'phone';

export interface AudioChannel {
  volumeDb: number;
  muted: boolean;
  /** `loopback` is the system's sound, `default` the default input, or a device id. */
  device: string;
  /** Audio sync delay in milliseconds (0..1000). */
  delayMs: number;
  /** Play this channel to the local monitoring output (speakers/headphones). */
  monitor: boolean;
}

export type AudioBitrate = 96 | 128 | 160 | 192 | 256 | 320;

export type HotkeyAction =
  | 'stream'
  | 'record'
  | 'virtualcam'
  | 'transition'
  | 'studioMode'
  | 'multiview'
  | 'portrait'
  | 'muteScene'
  | 'muteDesktop'
  | 'muteMic'
  | 'mutePhone'
  | 'scene1'
  | 'scene2'
  | 'scene3'
  | 'scene4'
  | 'scene5'
  | 'scene6'
  | 'scene7'
  | 'scene8'
  | 'scene9';

export type Hotkeys = Record<HotkeyAction, string>;

export type TransitionType = 'cut' | 'fade';
export type StreamService = 'youtube' | 'facebook' | 'tiktok' | 'custom';
export type EncoderChoice = 'auto' | 'h264_videotoolbox' | 'h264_nvenc' | 'h264_amf' | 'libx264';
export type Resolution = '1280x720' | '1920x1080' | '720x1280' | '1080x1920';
export type Orientation = 'landscape' | 'portrait';
export type ThemeMode = 'dark' | 'light' | 'system' | 'glass';
export type LanguageCode = 'en' | 'km' | 'zh' | 'lo' | 'vi';

export interface StudioSettings {
  stream: { service: StreamService; server: string; key: string };
  video: { resolution: Resolution; fps: 30 | 60; bitrate: number; encoder: EncoderChoice };
  recording: { directory: string; container: 'mp4' | 'mkv'; bitrate: number };
  audio: { bitrate: AudioBitrate; noiseSuppression: boolean; echoCancellation: boolean; autoGainControl: boolean };
  ui: { theme: ThemeMode; language: LanguageCode };
  network: { preferredIp: string };
  hotkeys: Hotkeys;
}

export const MAX_PHONES = 4;

export const isCamera = (type: SourceType) => type === 'wificam' || type === 'ipcam' || type === 'webcam';

export type OutputKind = 'record' | 'stream' | 'virtualcam';

export interface OutputSnapshot {
  state: 'idle' | 'starting' | 'running' | 'stopping' | 'error';
  error: string | null;
  target: string | null;
  encoder: string | null;
  fps: number;
  bitrate: number;
  droppedFrames: number;
  time: number;
  speed: number;
}

export interface FoundCamera {
  name: string;
  ip: string;
  /** The camera's ONVIF address. */
  service: string;
}

export interface CameraStream {
  name: string;
  url: string;
  width: number;
  height: number;
}

export interface ProfileSummary {
  id: string;
  name: string;
  updatedAt: string;
}

export interface BackendInfo {
  version: string;
  platform: string;
  lan: { ip: string; interface: string };
  addresses: { ip: string; interface: string }[];
  port: number;
  baseUrl: string;
  camUrl: string;
  pairingUrl: string;
  pairingCode: string;
  caFingerprint: string;
  defaultRecordDir: string;
  ffmpeg: { available: boolean; path: string | null; version: string | null; encoders: string[]; protocols: string[] };
}
