export type SourceType = 'display' | 'window' | 'wificam' | 'webcam' | 'image' | 'text' | 'browser';

export interface Crop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Position on the 1920 x 1080 canvas. Crop values are fractions of the media. */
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

export interface CaptureSettings {
  targetId: string | null;
  displayId: string;
  targetName: string;
}

export interface WebcamSettings {
  deviceId: string | null;
  deviceName: string;
}

export interface ImageSettings {
  asset: string | null;
  fileName: string;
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

export interface SettingsByType {
  display: CaptureSettings;
  window: CaptureSettings;
  wificam: Record<string, never>;
  webcam: WebcamSettings;
  image: ImageSettings;
  text: TextSettings;
  browser: BrowserSettings;
}

interface SourceBase {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  transform: Transform;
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
}

export type TransitionType = 'cut' | 'fade';
export type StreamService = 'youtube' | 'facebook' | 'tiktok' | 'custom';
export type EncoderChoice = 'auto' | 'h264_videotoolbox' | 'h264_nvenc' | 'h264_amf' | 'libx264';
export type Resolution = '1280x720' | '1920x1080';

export interface StudioSettings {
  stream: { service: StreamService; server: string; key: string };
  video: { resolution: Resolution; fps: 30 | 60; bitrate: number; encoder: EncoderChoice };
  recording: { directory: string; container: 'mp4' | 'mkv'; bitrate: number };
  network: { preferredIp: string };
}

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
