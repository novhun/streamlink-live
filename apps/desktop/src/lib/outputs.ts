import { isOutputActive, type OutputView, useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import type { OutputKind, OutputSnapshot } from '../types';
import { api, openSocket } from './api';
import { audioEngine } from './audioEngine';
import { compositor } from './compositor';
import { errorText } from './format';

const CHUNK_MS = 100;
const MAX_BACKLOG_BYTES = 48 * 1024 * 1024;
const RETRY_SECONDS = [2, 4, 8, 15, 30];
const STOP_TIMEOUT_MS = 35_000;

// FFmpeg encodes the result again at the chosen quality, so this pass is generous.
const MIME_TYPES = ['video/x-matroska;codecs=avc1,opus', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus'];

interface Session {
  recorder: MediaRecorder;
  socket: WebSocket;
  video: MediaStreamTrack;
  finished: Promise<void>;
}

const sessions = new Map<OutputKind, Session>();
const retry = { attempt: 0, timer: 0, wanted: false };

function requestBody(kind: OutputKind): Record<string, unknown> {
  const { stream, video, recording, audio } = useStudioStore.getState().settings;
  const [width, height] = video.resolution.split('x').map(Number);
  const common = { width, height, fps: video.fps, encoder: video.encoder, audioBitrate: audio.bitrate };
  if (kind === 'stream') return { ...common, bitrate: video.bitrate, server: stream.server, key: stream.key };
  if (kind === 'record') {
    return { ...common, bitrate: recording.bitrate, directory: recording.directory, container: recording.container };
  }
  return { ...common, fps: 30 };
}

async function openSession(kind: OutputKind): Promise<Session> {
  await audioEngine.resume();
  const { fps } = useStudioStore.getState().settings.video;
  const [video] = compositor.program.canvas.captureStream(fps).getVideoTracks();
  if (!video) throw new Error('The canvas can’t be captured.');
  const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(new MediaStream([video, audioEngine.track]), {
    mimeType,
    videoBitsPerSecond: fps === 60 ? 30_000_000 : 20_000_000,
    audioBitsPerSecond: 256_000,
  });
  const socket = openSocket(`/ws/media/${kind}`);
  const finished = new Promise<void>((resolve) => socket.addEventListener('close', () => resolve(), { once: true }));
  const session: Session = { recorder, socket, video, finished };

  recorder.ondataavailable = ({ data }) => {
    if (socket.readyState !== WebSocket.OPEN || data.size === 0) return;
    if (socket.bufferedAmount > MAX_BACKLOG_BYTES) {
      // The network, disk or encoder can't keep up. A stream has to start again to catch up.
      if (kind === 'record') useRuntimeStore.getState().notify('error', 'The recording stopped: the encoder or disk can’t keep up.');
      socket.close();
      return;
    }
    socket.send(data);
  };
  recorder.onstop = () => {
    // The last chunk comes just before this event.
    if (socket.readyState === WebSocket.OPEN) socket.send('end');
    video.stop();
  };
  void finished.then(() => {
    if (recorder.state !== 'inactive') recorder.stop();
    if (sessions.get(kind) === session) sessions.delete(kind);
  });
  return new Promise((resolve, reject) => {
    socket.onopen = () => {
      recorder.start(CHUNK_MS);
      resolve(session);
    };
    socket.onerror = () => {
      video.stop();
      reject(new Error('The media backend closed the connection.'));
    };
  });
}

async function begin(kind: OutputKind): Promise<void> {
  const { setOutput } = useRuntimeStore.getState();
  setOutput(kind, { state: 'starting', error: null });
  const snapshot = await api.startOutput(kind, requestBody(kind));
  setOutput(kind, snapshot);
  try {
    sessions.set(kind, await openSession(kind));
  } catch (error) {
    await api.stopOutput(kind).catch(() => undefined);
    throw error;
  }
}

export async function startOutput(kind: OutputKind): Promise<void> {
  const { outputs, notify, setOutput } = useRuntimeStore.getState();
  if (isOutputActive(outputs[kind])) return;
  const { settings, openDialog } = useStudioStore.getState();
  if (kind === 'stream' && (!settings.stream.server.trim() || (settings.stream.service !== 'custom' && !settings.stream.key.trim()))) {
    notify('info', 'Add your server and stream key first.');
    openDialog({ kind: 'settings', tab: 'stream' });
    return;
  }
  if (!Object.values(outputs).some(isOutputActive)) useRuntimeStore.setState({ skippedFrames: 0 });
  if (kind === 'stream') Object.assign(retry, { attempt: 0, wanted: true });
  try {
    await begin(kind);
  } catch (error) {
    if (kind === 'stream') retry.wanted = false;
    setOutput(kind, { state: 'idle' });
    notify('error', errorText(error));
  }
}

export async function stopOutput(kind: OutputKind): Promise<void> {
  if (kind === 'stream') {
    retry.wanted = false;
    clearTimeout(retry.timer);
    useRuntimeStore.getState().setOutput('stream', { reconnecting: false });
  }
  const session = sessions.get(kind);
  if (session && session.recorder.state !== 'inactive') {
    session.recorder.stop();
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, STOP_TIMEOUT_MS));
    await Promise.race([session.finished, timeout]);
  }
  await api.stopOutput(kind).catch(() => undefined);
}

export function toggleOutput(kind: OutputKind): void {
  void (isOutputActive(useRuntimeStore.getState().outputs[kind]) ? stopOutput(kind) : startOutput(kind));
}

export function stopAllOutputs(): Promise<unknown> {
  const { outputs } = useRuntimeStore.getState();
  const active = (Object.keys(outputs) as OutputKind[]).filter((kind) => isOutputActive(outputs[kind]));
  return Promise.all(active.map(stopOutput));
}

/** Applies a state change that the backend reports. */
export function outputChanged(kind: OutputKind, reported: OutputSnapshot): void {
  // A stream that ends cleanly while the person still wants it has fallen behind.
  const fellBehind = kind === 'stream' && reported.state === 'idle' && retry.wanted;
  const snapshot: OutputSnapshot = fellBehind
    ? { ...reported, state: 'error', error: 'The network can’t keep up with the stream.' }
    : reported;
  const { outputs, setOutput, notify } = useRuntimeStore.getState();
  const before = outputs[kind];
  const patch: Partial<OutputView> = { ...snapshot };
  if (snapshot.state === 'running') {
    if (before.startedAt === null) patch.startedAt = Date.now();
    patch.reconnecting = false;
    if (kind === 'stream') retry.attempt = 0;
  }
  if (snapshot.state === 'idle') Object.assign(patch, { startedAt: null, reconnecting: false });
  if (snapshot.state === 'idle' && before.state === 'stopping' && kind === 'record' && snapshot.target) {
    const file = snapshot.target;
    notify('success', `Recording saved: ${file.split(/[\\/]/).at(-1)}`, {
      label: 'Show file',
      run: () => void window.streamlink.showFile(file),
    });
  }
  if (snapshot.state === 'error') {
    const seconds = RETRY_SECONDS[retry.attempt];
    // Only a stream that was live comes back by itself. A wrong key would fail again.
    if (kind === 'stream' && retry.wanted && before.startedAt !== null && seconds !== undefined) {
      patch.reconnecting = true;
      retry.attempt += 1;
      notify('error', `The stream dropped. Trying again in ${seconds} s.`);
      clearTimeout(retry.timer);
      retry.timer = window.setTimeout(() => {
        if (!retry.wanted) return;
        begin('stream').catch((error: unknown) => outputChanged('stream', { ...snapshot, state: 'error', error: errorText(error) }));
      }, seconds * 1000);
    } else {
      Object.assign(patch, { startedAt: null, reconnecting: false });
      if (kind === 'stream') retry.wanted = false;
      notify('error', snapshot.error ?? 'The output stopped.');
    }
  }
  setOutput(kind, patch);
}
