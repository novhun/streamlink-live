import type { BackendEndpoint } from '../../electron/shared';
import type { BackendInfo, CameraStream, FoundCamera, OutputKind, OutputSnapshot, ProfileSummary } from '../types';

let endpoint: BackendEndpoint | null = null;

export async function connectBackend(): Promise<void> {
  endpoint = await window.streamlink.backend();
}

export function setEndpoint(next: BackendEndpoint): void {
  endpoint = next;
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  if (!endpoint) throw new Error('The media backend is still starting.');
  const headers = new Headers(init.headers);
  headers.set('X-StreamLink-Token', endpoint.token);
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(endpoint.url + path, { ...init, headers });
  } catch {
    throw new Error('The media backend is not responding.');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;
    throw new Error(typeof body?.detail === 'string' ? body.detail : `The request failed (${response.status}).`);
  }
  return response;
}

export function openSocket(path: string): WebSocket {
  if (!endpoint) throw new Error('The media backend is still starting.');
  return new WebSocket(`${endpoint.url.replace(/^http/, 'ws')}${path}?token=${encodeURIComponent(endpoint.token)}`);
}

const json = async <T>(response: Promise<Response>) => (await (await response).json()) as T;

export const api = {
  info: () => json<BackendInfo>(request('/api/info')),
  rotatePairing: () => json<BackendInfo>(request('/api/pairing/rotate', { method: 'POST' })),
  loadConfig: async () => (await json<{ config: unknown }>(request('/api/config'))).config,
  saveConfig: (config: unknown) => request('/api/config', { method: 'PUT', body: JSON.stringify(config) }),
  listProfiles: () => json<{ activeId: string; profiles: ProfileSummary[] }>(request('/api/profiles')),
  createProfile: (name: string, config: unknown | null, activate = true) =>
    json<{ profile: ProfileSummary; activeId: string; profiles: ProfileSummary[]; config: unknown }>(
      request('/api/profiles', { method: 'POST', body: JSON.stringify({ name, config, activate }) }),
    ),
  getProfile: (id: string) =>
    json<{ profile: ProfileSummary; config: unknown }>(request(`/api/profiles/${encodeURIComponent(id)}`)),
  renameProfile: (id: string, name: string) =>
    json<{ activeId: string; profiles: ProfileSummary[] }>(
      request(`/api/profiles/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
    ),
  activateProfile: (id: string) =>
    json<{ activeId: string; profiles: ProfileSummary[]; config: unknown }>(
      request(`/api/profiles/${encodeURIComponent(id)}/activate`, { method: 'POST' }),
    ),
  deleteProfile: (id: string) =>
    json<{ activeId: string; profiles: ProfileSummary[]; config: unknown }>(
      request(`/api/profiles/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    ),
  uploadImage: async (file: File) => {
    const body = new FormData();
    body.append('file', file);
    return (await json<{ asset: string }>(request('/api/assets', { method: 'POST', body }))).asset;
  },
  image: async (asset: string) => (await request(`/api/assets/${encodeURIComponent(asset)}`)).blob(),
  uploadMedia: async (file: File) => {
    const body = new FormData();
    body.append('file', file);
    return json<{ asset: string; kind: 'video' | 'audio' }>(request('/api/media', { method: 'POST', body }));
  },
  mediaUrl: (asset: string) => {
    if (!endpoint) return '';
    return `${endpoint.url}/api/media/${encodeURIComponent(asset)}?token=${encodeURIComponent(endpoint.token)}`;
  },
  findCameras: async () => (await json<{ cameras: FoundCamera[] }>(request('/api/cameras'))).cameras,
  cameraStreams: async (service: string, username: string, password: string) => {
    const body = JSON.stringify({ service, username, password });
    return (await json<{ streams: CameraStream[] }>(request('/api/cameras/streams', { method: 'POST', body }))).streams;
  },
  startOutput: (kind: OutputKind, body: Record<string, unknown>) =>
    json<OutputSnapshot>(request(`/api/outputs/${kind}/start`, { method: 'POST', body: JSON.stringify(body) })),
  stopOutput: (kind: OutputKind) => json<OutputSnapshot>(request(`/api/outputs/${kind}/stop`, { method: 'POST' })),
};
