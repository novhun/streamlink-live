import { create } from 'zustand';
import type { UpdateCheckResult } from '../../electron/shared';
import type { BackendInfo, ChannelId, OutputKind, OutputSnapshot, ProfileSummary } from '../types';

/** Live state that is never saved. */

export interface PhoneStats {
  width: number;
  height: number;
  fps: number;
  latencyMs: number | null;
  bitrateKbps: number;
}

export interface PhoneState {
  status: 'connecting' | 'connected' | 'reconnecting';
  deviceName: string;
  stream: MediaStream | null;
  stats: PhoneStats | null;
  micOn: boolean;
}

export type MediaStatus = { state: 'loading' | 'ready' } | { state: 'error'; message: string };
export type ChannelStatus = { state: 'off' | 'loading' | 'ready' } | { state: 'error'; message: string };

export interface OutputView extends OutputSnapshot {
  startedAt: number | null;
  /** The stream dropped, and the app is trying again. */
  reconnecting: boolean;
}

export interface Toast {
  id: number;
  tone: 'error' | 'success' | 'info';
  text: string;
  action?: { label: string; run: () => void };
}

interface RuntimeState {
  info: BackendInfo | null;
  online: boolean;
  cpu: number;
  encoderCpu: number;
  renderFps: number;
  outputs: Record<OutputKind, OutputView>;
  /** Frames that the canvas skipped since the last output started. */
  skippedFrames: number;
  /** Connected phones by camera number. */
  phones: Partial<Record<number, PhoneState>>;
  media: Record<string, MediaStatus>;
  channels: Record<ChannelId, ChannelStatus>;
  toasts: Toast[];
  multiviewWindow: boolean;
  updates: UpdateCheckResult | null;
  checkingUpdates: boolean;
  activeProfileId: string;
  profiles: ProfileSummary[];
  setMultiviewWindow(open: boolean): void;
  setProfiles(activeId: string, profiles: ProfileSummary[]): void;
  checkUpdates(): Promise<UpdateCheckResult>;
  setOutput(kind: OutputKind, patch: Partial<OutputView>): void;
  /** Null removes the phone. */
  setPhone(slot: number, patch: Partial<PhoneState> | null): void;
  setMedia(key: string, status: MediaStatus | null): void;
  setChannelStatus(id: ChannelId, status: ChannelStatus): void;
  notify(tone: Toast['tone'], text: string, action?: Toast['action']): void;
  dismiss(id: number): void;
}

const idle: OutputView = {
  state: 'idle', error: null, target: null, encoder: null, fps: 0, bitrate: 0,
  droppedFrames: 0, time: 0, speed: 0, startedAt: null, reconnecting: false,
};

const NEW_PHONE: PhoneState = { status: 'connecting', deviceName: '', stream: null, stats: null, micOn: true };

let toastId = 0;

export const useRuntimeStore = create<RuntimeState>()((set, get) => ({
  info: null,
  online: false,
  cpu: 0,
  encoderCpu: 0,
  renderFps: 0,
  outputs: { record: idle, stream: idle, virtualcam: idle },
  skippedFrames: 0,
  phones: {},
  media: {},
  channels: { desktop: { state: 'off' }, mic: { state: 'off' }, phone: { state: 'off' } },
  toasts: [],
  multiviewWindow: false,
  updates: null,
  checkingUpdates: false,
  activeProfileId: 'default',
  profiles: [],
  setMultiviewWindow: (open) => set({ multiviewWindow: open }),
  setProfiles: (activeId, profiles) => set({ activeProfileId: activeId, profiles }),
  checkUpdates: async () => {
    set({ checkingUpdates: true });
    try {
      const result = await window.streamlink.checkUpdates();
      set({ updates: result, checkingUpdates: false });
      return result;
    } catch (error) {
      const fallback: UpdateCheckResult = {
        currentVersion: '1.0.0',
        latestVersion: null,
        updateAvailable: false,
        repoUrl: 'https://github.com/novhun/streamlink-live',
        releases: [],
        error: (error as Error).message || 'Could not check for updates.',
      };
      set({ updates: fallback, checkingUpdates: false });
      return fallback;
    }
  },

  setOutput: (kind, patch) => set((state) => ({ outputs: { ...state.outputs, [kind]: { ...state.outputs[kind], ...patch } } })),
  setPhone: (slot, patch) =>
    set((state) => {
      const phones = { ...state.phones };
      if (patch) phones[slot] = { ...(phones[slot] ?? NEW_PHONE), ...patch };
      else delete phones[slot];
      return { phones };
    }),
  setMedia: (key, status) =>
    set((state) => {
      const media = { ...state.media };
      if (status) media[key] = status;
      else delete media[key];
      return { media };
    }),
  setChannelStatus: (id, status) => set((state) => ({ channels: { ...state.channels, [id]: status } })),
  notify: (tone, text, action) => {
    if (get().toasts.some((toast) => toast.text === text)) return;
    const id = ++toastId;
    set((state) => ({ toasts: [...state.toasts, { id, tone, text, action }].slice(-4) }));
    setTimeout(() => get().dismiss(id), tone === 'error' ? 12_000 : 6_000);
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));

/** Phones in the order of their numbers. */
export const phoneList = (phones: RuntimeState['phones']): [slot: number, phone: PhoneState][] =>
  Object.entries(phones).flatMap(([slot, phone]) => (phone ? [[Number(slot), phone]] : []));

export const isOutputActive = (output: OutputView) =>
  output.reconnecting || output.state === 'starting' || output.state === 'running' || output.state === 'stopping';
