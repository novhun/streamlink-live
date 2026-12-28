import { useEffect } from 'react';
import type { MenuCommand, NativeMenuState } from '../../electron/shared';
import { copyCameraLink, newPairingCode } from '../components/MenuBar';
import { isPortraitResolution } from '../lib/geometry';
import { toggleOutput } from '../lib/outputs';
import { exportProfile, importProfile, switchProfile } from '../lib/profiles';
import { isOutputActive, phoneList, useRuntimeStore } from '../store/useRuntimeStore';
import { activeScene, editScene, editSceneId, selectedSource, useStudioStore } from '../store/useStudioStore';
import { disconnectPhone } from './useWebRTC';

function buildMenuState(): NativeMenuState {
  const studio = useStudioStore.getState();
  const runtime = useRuntimeStore.getState();
  const sceneId = editSceneId(studio);
  const sources = editScene(studio)?.sources ?? [];
  const sourceIndex = sources.findIndex((source) => source.id === studio.selectedSourceId);
  const source = sources[sourceIndex];
  const folder = studio.settings.recording.directory || runtime.info?.defaultRecordDir || '';
  return {
    canUndo: studio.past.length > 0,
    canRedo: studio.future.length > 0,
    hasSource: Boolean(source),
    sourceVisible: source?.visible ?? true,
    sourceLocked: source?.locked ?? false,
    canMoveSourceUp: sourceIndex > 0,
    canMoveSourceDown: sourceIndex >= 0 && sourceIndex < sources.length - 1,
    canDeleteScene: studio.scenes.length > 1,
    sceneMuted: Boolean(activeScene(studio)?.muted),
    studioMode: studio.studioMode,
    multiview: studio.multiview,
    multiviewWindow: runtime.multiviewWindow,
    safeAreas: studio.safeAreas,
    portrait: isPortraitResolution(studio.settings.video.resolution),
    theme: studio.settings.ui.theme,
    language: studio.settings.ui.language,
    streaming: isOutputActive(runtime.outputs.stream),
    recording: isOutputActive(runtime.outputs.record),
    virtualcam: isOutputActive(runtime.outputs.virtualcam),
    streamArmed: studio.armed.stream,
    recordArmed: studio.armed.record,
    hasFolder: Boolean(folder),
    hasInfo: Boolean(runtime.info),
    desktopMuted: studio.audio.desktop.muted,
    micMuted: studio.audio.mic.muted,
    phoneMuted: studio.audio.phone.muted,
    scenes: studio.scenes.map((scene) => ({ id: scene.id, name: scene.name, selected: scene.id === sceneId })),
    phones: phoneList(runtime.phones).map(([slot, phone]) => ({ slot, name: phone.deviceName || `Phone ${slot}` })),
    profiles: runtime.profiles.map((p) => ({ id: p.id, name: p.name, active: p.id === runtime.activeProfileId })),
  };
}

function handleCommand(command: MenuCommand): void {
  const studio = useStudioStore.getState();
  const runtime = useRuntimeStore.getState();
  const sceneId = editSceneId(studio);
  const source = selectedSource(studio);
  switch (command.type) {
    case 'settings':
      studio.openDialog({ kind: 'settings', tab: command.tab });
      break;
    case 'open-recordings': {
      const folder = studio.settings.recording.directory || runtime.info?.defaultRecordDir || '';
      if (folder) void window.streamlink.openFolder(folder);
      break;
    }
    case 'undo':
      studio.undo();
      break;
    case 'redo':
      studio.redo();
      break;
    case 'add-source':
      studio.addSource(command.sourceType);
      break;
    case 'source-rename':
      if (source) studio.startRenamingSource(source.id);
      break;
    case 'source-settings':
      if (source) studio.openDialog({ kind: 'source', sourceId: source.id });
      break;
    case 'source-effects':
      if (source) studio.openDialog({ kind: 'effects', sourceId: source.id });
      break;
    case 'source-transform':
      if (source) studio.openDialog({ kind: 'transform', sourceId: source.id });
      break;
    case 'source-fit':
      if (source && !source.locked) studio.fitToScreen(source.id);
      break;
    case 'source-duplicate':
      if (source) studio.duplicateSource(source.id);
      break;
    case 'source-toggle-visible':
      if (source) studio.toggleVisible(source.id);
      break;
    case 'source-toggle-locked':
      if (source) studio.toggleLocked(source.id);
      break;
    case 'source-move':
      if (source) studio.moveSource(source.id, command.offset);
      break;
    case 'source-remove':
      if (source) studio.removeSource(source.id);
      break;
    case 'set-orientation': {
      const current = isPortraitResolution(studio.settings.video.resolution);
      const busy = Object.values(runtime.outputs).some(isOutputActive);
      if (!busy && current !== command.portrait) studio.toggleOrientation();
      break;
    }
    case 'set-theme':
      studio.updateSettings('ui', { theme: command.theme });
      break;
    case 'set-language':
      studio.updateSettings('ui', { language: command.language });
      break;
    case 'toggle-studio-mode':
      studio.setStudioMode(!studio.studioMode);
      break;
    case 'toggle-multiview':
      studio.toggleMultiview();
      break;
    case 'toggle-multiview-window':
      runtime.setMultiviewWindow(!runtime.multiviewWindow);
      break;
    case 'toggle-safe-areas':
      studio.toggleSafeAreas();
      break;
    case 'scene-add':
      studio.addScene();
      break;
    case 'scene-rename':
      studio.startRenaming(sceneId);
      break;
    case 'scene-duplicate':
      studio.duplicateScene(sceneId);
      break;
    case 'scene-toggle-mute':
      studio.toggleSceneMute(studio.activeSceneId);
      break;
    case 'scene-delete':
      studio.removeScene(sceneId);
      break;
    case 'scene-select':
      studio.selectScene(command.id);
      break;
    case 'toggle-output':
      toggleOutput(command.kind);
      break;
    case 'toggle-channel-mute':
      studio.setChannel(command.channel, { muted: !studio.audio[command.channel].muted });
      break;
    case 'wifi-copy-link':
      void copyCameraLink();
      break;
    case 'wifi-new-code':
      void newPairingCode();
      break;
    case 'wifi-certificate':
      studio.openDialog({ kind: 'certificate' });
      break;
    case 'wifi-disconnect':
      disconnectPhone(command.slot);
      break;
    case 'profiles-manage':
      studio.openDialog({ kind: 'profiles' });
      break;
    case 'profile-switch':
      void switchProfile(command.id);
      break;
    case 'profile-export':
      void exportProfile();
      break;
    case 'profile-import':
      void importProfile();
      break;
    case 'check-updates':
      studio.openDialog({ kind: 'updates' });
      break;
    case 'help':
      studio.openDialog({ kind: 'help' });
      break;
  }
}

/** Keeps the native OS menu bar synchronized with studio state and handles menu clicks. */
export function useNativeMenu(): void {
  useEffect(() => {
    let lastJson = '';
    let timer = 0;
    const sync = () => {
      const next = buildMenuState();
      const json = JSON.stringify(next);
      if (json === lastJson) return;
      lastJson = json;
      window.streamlink.syncMenu(next);
    };
    const schedule = () => {
      if (timer) return;
      timer = window.setTimeout(() => {
        timer = 0;
        sync();
      }, 60);
    };
    sync();
    const unsubStudio = useStudioStore.subscribe(schedule);
    const unsubRuntime = useRuntimeStore.subscribe(schedule);
    const stopCommands = window.streamlink.onMenuCommand(handleCommand);
    return () => {
      clearTimeout(timer);
      unsubStudio();
      unsubRuntime();
      stopCommands();
    };
  }, []);
}
