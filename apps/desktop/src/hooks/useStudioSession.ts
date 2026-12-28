import { useEffect, useState } from 'react';
import { api, connectBackend, setEndpoint } from '../lib/api';
import { audioEngine } from '../lib/audioEngine';
import { compositor } from '../lib/compositor';
import { errorText } from '../lib/format';
import { mediaManager } from '../lib/media';
import { outputChanged, stopAllOutputs } from '../lib/outputs';
import { isOutputActive, useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import type { OutputKind } from '../types';

const SAVE_DELAY_MS = 600;
let saveTimer = 0;
let started: Promise<void> | null = null;

async function save(): Promise<void> {
  clearTimeout(saveTimer);
  const { loaded, toConfig } = useStudioStore.getState();
  // Never write the defaults over a config that wasn't read.
  if (!loaded) return;
  try {
    await api.saveConfig(toConfig());
  } catch (error) {
    useRuntimeStore.getState().notify('error', `Your changes were not saved. ${errorText(error)}`);
  }
}

function saveOnChange(): void {
  let previous = useStudioStore.getState().toConfig();
  useStudioStore.subscribe(() => {
    const next = useStudioStore.getState().toConfig();
    const changed = (Object.keys(next) as (keyof typeof next)[]).some((key) => next[key] !== previous[key]);
    if (!changed) return;
    previous = next;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void save(), SAVE_DELAY_MS);
  });
}

async function startStudio(): Promise<void> {
  compositor.start();
  await connectBackend();
  useStudioStore.getState().load(await api.loadConfig());
  const [info, profileList] = await Promise.all([api.info(), api.listProfiles()]);
  useRuntimeStore.setState({ info, activeProfileId: profileList.activeId, profiles: profileList.profiles });
  mediaManager.start();
  audioEngine.start();
  saveOnChange();
  useRuntimeStore.subscribe(({ outputs }) => window.streamlink.setLive(isOutputActive(outputs.stream) || isOutputActive(outputs.record)));
  window.streamlink.onPrepareQuit(async () => {
    await stopAllOutputs();
    await save();
  });
  // Silently check GitHub Releases shortly after startup.
  window.setTimeout(() => {
    void useRuntimeStore
      .getState()
      .checkUpdates()
      .then((result) => {
        if (result.updateAvailable && result.latestVersion) {
          useRuntimeStore.getState().notify('info', `StreamLink Live v${result.latestVersion} is available.`, {
            label: 'Update',
            run: () => useStudioStore.getState().openDialog({ kind: 'updates' }),
          });
        }
      });
  }, 3000);
}

/** Starts the engine once, and follows a backend that restarts. */
export function useStudioSession(): { ready: boolean; generation: number } {
  const [ready, setReady] = useState(false);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    let active = true;
    // React runs effects twice in development. The engine must start once.
    started ??= startStudio();
    started
      .then(() => active && setReady(true))
      .catch((error: unknown) => useRuntimeStore.getState().notify('error', errorText(error)));
    const stop = window.streamlink.onBackendRestart((endpoint) => {
      setEndpoint(endpoint);
      const { outputs } = useRuntimeStore.getState();
      for (const kind of Object.keys(outputs) as OutputKind[]) {
        if (isOutputActive(outputs[kind])) outputChanged(kind, { ...outputs[kind], state: 'error', error: 'The media backend restarted.' });
      }
      setGeneration((value) => value + 1);
    });
    return () => {
      active = false;
      stop();
    };
  }, []);
  return { ready, generation };
}
