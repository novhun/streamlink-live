import { defaultConfig, restoreConfig, type StudioConfig } from '../store/defaults';
import { isOutputActive, useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import { api } from './api';
import { errorText } from './format';

export interface ProfileExportBundle {
  format: 'streamlink-profile';
  version: 1;
  name: string;
  exportedAt: string;
  config: StudioConfig;
  /** Embedded image overlay assets keyed by original asset filename -> data URL. */
  assets: Record<string, string>;
}

function isBusy(): boolean {
  return Object.values(useRuntimeStore.getState().outputs).some(isOutputActive);
}

function sanitizeFilename(name: string): string {
  const clean = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${clean || 'streamlink-profile'}.streamlink.json`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read image asset.'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToFile(dataUrl: string, name: string): File | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const [, mime, base64] = match;
  if (!mime || !base64) return null;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}

/** Parses an exported `.streamlink.json` bundle or raw `StudioConfig` JSON string. */
export function parseProfileBundle(
  rawJson: string,
  fallbackName: string,
): { name: string; config: StudioConfig; assets: Record<string, string> } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('This file does not contain a StreamLink Live profile.');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.format === 'streamlink-profile' && obj.config && typeof obj.config === 'object') {
    const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : fallbackName;
    const assets: Record<string, string> = {};
    if (obj.assets && typeof obj.assets === 'object') {
      for (const [k, v] of Object.entries(obj.assets as Record<string, unknown>)) {
        if (typeof v === 'string' && v.startsWith('data:')) assets[k] = v;
      }
    }
    return { name, config: restoreConfig(obj.config), assets };
  }
  if (Array.isArray(obj.scenes) || (obj.settings && typeof obj.settings === 'object')) {
    return { name: fallbackName, config: restoreConfig(obj), assets: {} };
  }
  throw new Error('This JSON file is not a valid StreamLink Live profile.');
}

async function flushActiveConfig(): Promise<void> {
  const { loaded, toConfig } = useStudioStore.getState();
  if (loaded) await api.saveConfig(toConfig());
}

export async function switchProfile(id: string): Promise<void> {
  const runtime = useRuntimeStore.getState();
  if (id === runtime.activeProfileId) return;
  if (isBusy()) {
    runtime.notify('info', 'Stop streaming and recording before switching profiles.');
    return;
  }
  try {
    await flushActiveConfig();
    const res = await api.activateProfile(id);
    runtime.setProfiles(res.activeId, res.profiles);
    useStudioStore.getState().load(res.config);
    const active = res.profiles.find((p) => p.id === res.activeId);
    runtime.notify('success', `Switched to profile “${active?.name ?? 'Profile'}”.`);
  } catch (error) {
    runtime.notify('error', errorText(error));
  }
}

export async function createNewProfile(name: string, copyCurrent: boolean): Promise<boolean> {
  const runtime = useRuntimeStore.getState();
  if (isBusy()) {
    runtime.notify('info', 'Stop streaming and recording before creating a profile.');
    return false;
  }
  try {
    await flushActiveConfig();
    const config = copyCurrent ? structuredClone(useStudioStore.getState().toConfig()) : defaultConfig();
    const res = await api.createProfile(name.trim() || 'New Profile', config, true);
    runtime.setProfiles(res.activeId, res.profiles);
    useStudioStore.getState().load(res.config ?? config);
    runtime.notify('success', `Created profile “${res.profile.name}”.`);
    return true;
  } catch (error) {
    runtime.notify('error', errorText(error));
    return false;
  }
}

export async function duplicateProfile(id: string): Promise<void> {
  const runtime = useRuntimeStore.getState();
  if (isBusy()) {
    runtime.notify('info', 'Stop streaming and recording before duplicating a profile.');
    return;
  }
  try {
    await flushActiveConfig();
    const existing = await api.getProfile(id);
    const config = restoreConfig(existing.config);
    const res = await api.createProfile(`${existing.profile.name} Copy`, config, true);
    runtime.setProfiles(res.activeId, res.profiles);
    useStudioStore.getState().load(config);
    runtime.notify('success', `Duplicated profile as “${res.profile.name}”.`);
  } catch (error) {
    runtime.notify('error', errorText(error));
  }
}

export async function renameProfile(id: string, name: string): Promise<void> {
  const runtime = useRuntimeStore.getState();
  const trimmed = name.trim();
  if (!trimmed) return;
  try {
    const res = await api.renameProfile(id, trimmed);
    runtime.setProfiles(res.activeId, res.profiles);
  } catch (error) {
    runtime.notify('error', errorText(error));
  }
}

export async function deleteProfile(id: string): Promise<void> {
  const runtime = useRuntimeStore.getState();
  if (isBusy() && id === runtime.activeProfileId) {
    runtime.notify('info', 'Stop streaming and recording before deleting the active profile.');
    return;
  }
  try {
    const wasActive = id === runtime.activeProfileId;
    const res = await api.deleteProfile(id);
    runtime.setProfiles(res.activeId, res.profiles);
    if (wasActive) useStudioStore.getState().load(res.config);
    runtime.notify('success', 'Profile deleted.');
  } catch (error) {
    runtime.notify('error', errorText(error));
  }
}

export async function exportProfile(id?: string, options: { includeStreamKey?: boolean } = {}): Promise<void> {
  const runtime = useRuntimeStore.getState();
  const targetId = id ?? runtime.activeProfileId;
  try {
    await flushActiveConfig();
    let name = runtime.profiles.find((p) => p.id === targetId)?.name ?? 'StreamLink Profile';
    let config: StudioConfig;
    if (targetId === runtime.activeProfileId) {
      config = structuredClone(useStudioStore.getState().toConfig());
    } else {
      const fetched = await api.getProfile(targetId);
      name = fetched.profile.name;
      config = restoreConfig(fetched.config);
    }

    if (!options.includeStreamKey) {
      config.settings.stream.key = '';
    }

    // Bundle all referenced image overlay assets so exported profiles are 100% portable.
    const assetIds = new Set<string>();
    for (const scene of config.scenes) {
      for (const source of scene.sources) {
        if (source.type === 'image' && source.settings.asset) {
          assetIds.add(source.settings.asset);
        }
      }
    }
    const assets: Record<string, string> = {};
    for (const assetId of assetIds) {
      try {
        const blob = await api.image(assetId);
        assets[assetId] = await blobToDataUrl(blob);
      } catch {
        // Missing asset on disk — skip cleanly.
      }
    }

    const bundle: ProfileExportBundle = {
      format: 'streamlink-profile',
      version: 1,
      name,
      exportedAt: new Date().toISOString(),
      config,
      assets,
    };

    const savedPath = await window.streamlink.saveProfileFile(sanitizeFilename(name), JSON.stringify(bundle, null, 2));
    if (!savedPath) return;
    runtime.notify('success', `Exported profile “${name}”.`, {
      label: 'Show file',
      run: () => void window.streamlink.showFile(savedPath),
    });
  } catch (error) {
    runtime.notify('error', errorText(error));
  }
}

export async function importProfile(): Promise<boolean> {
  const runtime = useRuntimeStore.getState();
  if (isBusy()) {
    runtime.notify('info', 'Stop streaming and recording before importing a profile.');
    return false;
  }
  try {
    const picked = await window.streamlink.openProfileFile();
    if (!picked) return false;
    const baseName = picked.fileName.replace(/\.streamlink\.json$/i, '').replace(/\.json$/i, '') || 'Imported Profile';
    const { name, config, assets } = parseProfileBundle(picked.content, baseName);

    // Re-upload any embedded image assets and remap their IDs in the imported scenes.
    const assetMap = new Map<string, string>();
    for (const [oldId, dataUrl] of Object.entries(assets)) {
      const file = dataUrlToFile(dataUrl, oldId);
      if (!file) continue;
      try {
        const newAsset = await api.uploadImage(file);
        assetMap.set(oldId, newAsset);
      } catch {
        // Skip corrupt asset cleanly.
      }
    }
    if (assetMap.size > 0) {
      for (const scene of config.scenes) {
        for (const source of scene.sources) {
          if (source.type === 'image' && source.settings.asset) {
            const mapped = assetMap.get(source.settings.asset);
            if (mapped) source.settings.asset = mapped;
          }
        }
      }
    }

    await flushActiveConfig();
    const res = await api.createProfile(name, config, true);
    runtime.setProfiles(res.activeId, res.profiles);
    useStudioStore.getState().load(config);
    runtime.notify('success', `Imported profile “${res.profile.name}”.`);
    return true;
  } catch (error) {
    runtime.notify('error', errorText(error));
    return false;
  }
}
