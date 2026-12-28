import { useRuntimeStore } from '../store/useRuntimeStore';
import { activeScene, useStudioStore } from '../store/useStudioStore';
import type { AudioChannel, ChannelId } from '../types';
import { dbToGain, errorText, gainToDb } from './format';

const SAMPLE_RATE = 48_000;
const RAMP_SECONDS = 0.015;
const MAX_DELAY_SECONDS = 1.0;

interface Strip {
  delay: DelayNode;
  gain: GainNode;
  monitor: GainNode;
  monitoring: boolean;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
  input: MediaStreamAudioSourceNode | null;
  stream: MediaStream | null;
  /** Increases on each change of input, so that a slow device can't replace a newer choice. */
  request: number;
}

/** Mixes desktop sound, the microphone and the phone at 48 kHz. */
class AudioEngine {
  private readonly context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
  private readonly master = this.context.createGain();
  private readonly output = this.context.createMediaStreamDestination();
  private readonly strips: Record<ChannelId, Strip>;
  private readonly phones = new Map<number, MediaStreamAudioSourceNode>();
  private readonly mediaNodes = new Map<string, { source: MediaElementAudioSourceNode; gain: GainNode }>();
  private loopback: { resolve: (stream: MediaStream) => void; reject: (error: unknown) => void } | null = null;

  constructor() {
    this.output.channelCount = 2;
    this.master.connect(this.output);
    this.strips = { desktop: this.createStrip(), mic: this.createStrip(), phone: this.createStrip() };
  }

  private createStrip(): Strip {
    const delay = this.context.createDelay(MAX_DELAY_SECONDS);
    const gain = this.context.createGain();
    const monitor = this.context.createGain();
    monitor.gain.value = 0;
    const analyser = this.context.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0;
    delay.connect(gain);
    gain.connect(analyser);
    gain.connect(this.master);
    // Keep monitor disconnected from speakers until explicitly enabled to prevent feedback/echo.
    return { delay, gain, monitor, monitoring: false, analyser, samples: new Float32Array(analyser.fftSize), input: null, stream: null, request: 0 };
  }

  start(): void {
    void this.context.resume();
    window.startLoopback = () => this.captureLoopback();
    const store = useStudioStore;
    for (const id of ['desktop', 'mic', 'phone'] as const) {
      store.subscribe((state) => state.audio[id], (channel) => this.applyChannel(id, channel), { fireImmediately: true });
    }
    for (const id of ['desktop', 'mic'] as const) {
      store.subscribe((state) => state.audio[id].device, (device) => void this.open(id, device), { fireImmediately: true });
    }
    store.subscribe(
      (state) => {
        const { noiseSuppression, echoCancellation, autoGainControl } = state.settings.audio;
        return `${noiseSuppression}:${echoCancellation}:${autoGainControl}`;
      },
      () => {
        if (store.getState().audio.mic.device !== 'none') void this.reopen('mic');
      },
    );
    store.subscribe(
      (state) => Boolean(activeScene(state)?.muted),
      (muted) => this.ramp(this.master.gain, muted ? 0 : 1),
      { fireImmediately: true },
    );
    navigator.mediaDevices.addEventListener('devicechange', () => {
      for (const id of ['desktop', 'mic'] as const) {
        const { state } = useRuntimeStore.getState().channels[id];
        if (state === 'error') void this.reopen(id);
      }
    });
  }

  /** Ensures the WebAudio graph is running before MediaRecorder starts capturing. */
  async resume(): Promise<void> {
    if (this.context.state !== 'running') {
      await this.context.resume().catch(() => undefined);
    }
  }

  /** The mixed programme sound. The track lives as long as the app. */
  get track(): MediaStreamTrack {
    const [track] = this.output.stream.getAudioTracks();
    if (!track) throw new Error('The audio mixer has no output track.');
    return track;
  }

  /** All phones share one mixer channel. */
  setPhoneStream(slot: number, stream: MediaStream | null): void {
    this.phones.get(slot)?.disconnect();
    this.phones.delete(slot);
    if (stream && stream.getAudioTracks().length > 0) {
      const input = this.context.createMediaStreamSource(stream);
      input.connect(this.strips.phone.delay);
      this.phones.set(slot, input);
    }
    useRuntimeStore.getState().setChannelStatus('phone', { state: this.phones.size > 0 ? 'ready' : 'off' });
  }

  /** Connects a Video/Audio source element into the studio master mix. */
  setMediaElement(key: string, element: HTMLMediaElement | null, volume = 100, muted = false): void {
    const existing = this.mediaNodes.get(key);
    if (existing) {
      existing.source.disconnect();
      existing.gain.disconnect();
      this.mediaNodes.delete(key);
    }
    if (!element) return;
    try {
      const source = this.context.createMediaElementSource(element);
      const gain = this.context.createGain();
      gain.gain.value = muted ? 0 : Math.max(0, Math.min(2, volume / 100));
      source.connect(gain);
      gain.connect(this.master);
      this.mediaNodes.set(key, { source, gain });
    } catch {
      // Element already connected or unsupported; ignore cleanly.
    }
  }

  updateMediaGain(key: string, volume: number, muted: boolean): void {
    const node = this.mediaNodes.get(key);
    if (!node) return;
    this.ramp(node.gain.gain, muted ? 0 : Math.max(0, Math.min(2, volume / 100)));
  }

  /** The highest sample of the last 43 ms, in dB. */
  peak(id: ChannelId): number {
    const { analyser, samples, input } = this.strips[id];
    if (!input && !(id === 'phone' && this.phones.size > 0)) return -60;
    analyser.getFloatTimeDomainData(samples);
    let highest = 0;
    for (const sample of samples) highest = Math.max(highest, Math.abs(sample));
    return gainToDb(highest);
  }

  reopen(id: 'desktop' | 'mic'): Promise<void> {
    return this.open(id, useStudioStore.getState().audio[id].device);
  }

  private ramp(parameter: AudioParam, value: number): void {
    // A short ramp avoids a click.
    parameter.setTargetAtTime(value, this.context.currentTime, RAMP_SECONDS);
  }

  private applyChannel(id: ChannelId, { volumeDb, muted, delayMs, monitor, device }: AudioChannel): void {
    const strip = this.strips[id];
    this.ramp(strip.gain.gain, muted ? 0 : dbToGain(volumeDb));
    this.ramp(strip.delay.delayTime, Math.min(MAX_DELAY_SECONDS, Math.max(0, (delayMs || 0) / 1000)));
    // Never monitor desktop loopback back to the speakers — that creates an infinite echo/feedback loop.
    const allowMonitor = Boolean(monitor) && !(id === 'desktop' && device === 'loopback');
    if (allowMonitor && !strip.monitoring) {
      strip.gain.connect(strip.monitor);
      strip.monitor.connect(this.context.destination);
      strip.monitoring = true;
    } else if (!allowMonitor && strip.monitoring) {
      strip.gain.disconnect(strip.monitor);
      strip.monitor.disconnect();
      strip.monitoring = false;
    }
    this.ramp(strip.monitor.gain, allowMonitor ? 1 : 0);
  }

  private connect(id: 'desktop' | 'mic', stream: MediaStream | null): void {
    const strip = this.strips[id];
    strip.input?.disconnect();
    strip.stream?.getTracks().forEach((track) => track.stop());
    strip.stream = stream;
    strip.input = stream ? this.context.createMediaStreamSource(stream) : null;
    strip.input?.connect(strip.delay);
  }

  private async open(id: 'desktop' | 'mic', device: string): Promise<void> {
    const strip = this.strips[id];
    const request = ++strip.request;
    const { setChannelStatus } = useRuntimeStore.getState();
    this.connect(id, null);
    if (device === 'none') return setChannelStatus(id, { state: 'off' });
    setChannelStatus(id, { state: 'loading' });
    try {
      const stream = device === 'loopback' ? await this.openLoopback() : await this.openInput(device);
      const [track] = stream.getAudioTracks();
      if (request !== strip.request) return stream.getTracks().forEach((item) => item.stop());
      if (!track || track.readyState === 'ended') throw new Error(this.loopbackHelp());
      this.connect(id, stream);
      track.addEventListener('ended', () => {
        if (request !== strip.request) return;
        this.connect(id, null);
        setChannelStatus(id, { state: 'error', message: 'The audio device stopped.' });
      });
      setChannelStatus(id, { state: 'ready' });
    } catch (error) {
      if (request === strip.request) setChannelStatus(id, { state: 'error', message: errorText(error) });
    }
  }

  private async openInput(device: string): Promise<MediaStream> {
    if (!(await window.streamlink.requestAccess('microphone'))) {
      throw new Error('Microphone access is off. Allow it in the system’s privacy settings.');
    }
    const { noiseSuppression, echoCancellation, autoGainControl } = useStudioStore.getState().settings.audio;
    return navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: device === 'default' ? undefined : { exact: device },
        sampleRate: { ideal: SAMPLE_RATE },
        echoCancellation,
        noiseSuppression,
        autoGainControl,
      },
    });
  }

  private loopbackHelp(): string {
    return window.streamlink.platform === 'darwin'
      ? 'macOS did not allow system audio. Turn on Screen & System Audio Recording in Privacy settings, then restart the app.'
      : 'This computer can’t capture its own sound. Choose an input device in Settings, Audio.';
  }

  private openLoopback(): Promise<MediaStream> {
    return new Promise((resolve, reject) => {
      this.loopback = { resolve, reject };
      window.streamlink.runLoopback().catch(reject);
    });
  }

  /** The main process calls this with a user gesture, which getDisplayMedia requires. */
  private async captureLoopback(): Promise<void> {
    const pending = this.loopback;
    this.loopback = null;
    if (!pending) return;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      // The picture is only there because getDisplayMedia needs one.
      stream.getVideoTracks().forEach((track) => track.stop());
      pending.resolve(new MediaStream(stream.getAudioTracks()));
    } catch {
      pending.reject(new Error(this.loopbackHelp()));
    }
  }
}

export const audioEngine = new AudioEngine();
