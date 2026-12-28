import { useState } from 'react';
import logoMark from '../assets/logo-mark.png';
import { api } from '../lib/api';
import { errorText } from '../lib/format';
import { isPortraitResolution } from '../lib/geometry';
import { toggleOutput } from '../lib/outputs';
import { disconnectPhone } from '../hooks/useWebRTC';
import { isOutputActive, phoneList, useRuntimeStore } from '../store/useRuntimeStore';
import { editSceneId, selectedSource, useStudioStore } from '../store/useStudioStore';
import { Menu, type MenuEntry } from './Menu';
import { cx } from './ui';

export async function copyCameraLink(): Promise<void> {
  const { info, notify } = useRuntimeStore.getState();
  if (!info) return;
  await navigator.clipboard.writeText(info.pairingUrl);
  notify('success', 'Camera link copied.');
}

async function newPairingCode(): Promise<void> {
  try {
    useRuntimeStore.setState({ info: await api.rotatePairing() });
  } catch (error) {
    useRuntimeStore.getState().notify('error', errorText(error));
  }
}

function useMenus(): Record<string, MenuEntry[]> {
  const studio = useStudioStore();
  const outputs = useRuntimeStore((state) => state.outputs);
  const multiviewWindow = useRuntimeStore((state) => state.multiviewWindow);
  const setMultiviewWindow = useRuntimeStore((state) => state.setMultiviewWindow);
  const phones = useRuntimeStore((state) => state.phones);
  const info = useRuntimeStore((state) => state.info);
  const sceneId = editSceneId(studio);
  const source = selectedSource(studio);
  const streaming = isOutputActive(outputs.stream);
  const recording = isOutputActive(outputs.record);
  const folder = studio.settings.recording.directory || info?.defaultRecordDir || '';
  const hk = studio.settings.hotkeys;

  return {
    File: [
      { label: 'Settings…', shortcut: 'Mod+,', run: () => studio.openDialog({ kind: 'settings' }) },
      { label: 'Audio settings…', run: () => studio.openDialog({ kind: 'settings', tab: 'audio' }) },
      { label: 'Hotkeys…', run: () => studio.openDialog({ kind: 'settings', tab: 'hotkeys' }) },
      { label: 'Open recordings folder', disabled: !folder, run: () => void window.streamlink.openFolder(folder) },
      'separator',
      { label: 'Quit', run: () => window.streamlink.quit() },
    ],
    Edit: [
      { label: 'Undo', shortcut: 'Mod+Z', disabled: studio.past.length === 0, run: studio.undo },
      { label: 'Redo', shortcut: 'Mod+Shift+Z', disabled: studio.future.length === 0, run: studio.redo },
      'separator',
      { label: 'Rename source', disabled: !source, run: () => source && studio.startRenamingSource(source.id) },
      { label: 'Source settings…', disabled: !source, run: () => source && studio.openDialog({ kind: 'source', sourceId: source.id }) },
      { label: 'Source effects…', disabled: !source, run: () => source && studio.openDialog({ kind: 'effects', sourceId: source.id }) },
      { label: 'Transform…', disabled: !source, run: () => source && studio.openDialog({ kind: 'transform', sourceId: source.id }) },
      'separator',
      { label: 'Duplicate source', shortcut: 'Mod+D', disabled: !source, run: () => source && studio.duplicateSource(source.id) },
      { label: 'Fit to screen', disabled: !source || source.locked, run: () => source && studio.fitToScreen(source.id) },
      { label: 'Remove source', shortcut: 'Delete', disabled: !source, run: () => source && studio.removeSource(source.id) },
    ],
    View: [
      { label: 'Portrait mode (9:16)', shortcut: hk.portrait || undefined, checked: isPortraitResolution(studio.settings.video.resolution), disabled: streaming || recording || isOutputActive(outputs.virtualcam), run: studio.toggleOrientation },
      { label: 'Studio mode', shortcut: hk.studioMode || undefined, checked: studio.studioMode, run: () => studio.setStudioMode(!studio.studioMode) },
      { label: 'Multiview', shortcut: hk.multiview || undefined, checked: studio.multiview, run: studio.toggleMultiview },
      { label: 'Multiview window', checked: multiviewWindow, run: () => setMultiviewWindow(!multiviewWindow) },
      { label: 'Safe areas', checked: studio.safeAreas, run: studio.toggleSafeAreas },
      'separator',
      { label: 'Full screen', run: () => window.streamlink.toggleFullScreen() },
    ],
    Scenes: [
      { label: 'Add scene', run: studio.addScene },
      { label: 'Rename scene', run: () => studio.startRenaming(sceneId) },
      { label: 'Duplicate scene', run: () => studio.duplicateScene(sceneId) },
      { label: 'Delete scene', disabled: studio.scenes.length < 2, run: () => studio.removeScene(sceneId) },
      'separator',
      ...studio.scenes.map((scene) => ({ label: scene.name, checked: scene.id === sceneId, run: () => studio.selectScene(scene.id) })),
    ],
    Tools: [
      { label: streaming ? 'Stop streaming' : 'Start streaming', shortcut: hk.stream || undefined, disabled: !streaming && !studio.armed.stream, run: () => toggleOutput('stream') },
      { label: recording ? 'Stop recording' : 'Start recording', shortcut: hk.record || undefined, disabled: !recording && !studio.armed.record, run: () => toggleOutput('record') },
      { label: 'Virtual camera', shortcut: hk.virtualcam || undefined, checked: isOutputActive(outputs.virtualcam), run: () => toggleOutput('virtualcam') },
    ],
    'Wi-Fi Camera': [
      { label: 'Copy camera link', disabled: !info, run: () => void copyCameraLink() },
      { label: 'New pairing code', disabled: !info, run: () => void newPairingCode() },
      { label: 'Trust the certificate…', disabled: !info, run: () => studio.openDialog({ kind: 'certificate' }) },
      'separator',
      { label: 'Add network camera…', run: () => studio.addSource('ipcam') },
      'separator',
      ...phoneList(phones).map(([slot, phone]) => ({ label: `Disconnect camera ${slot} (${phone.deviceName})`, run: () => disconnectPhone(slot) })),
    ],
    Help: [{ label: 'Shortcuts and version', run: () => studio.openDialog({ kind: 'help' }) }],
  };
}

export function MenuBar() {
  const menus = useMenus();
  const [open, setOpen] = useState<string | null>(null);
  const isMac = window.streamlink.platform === 'darwin';
  return (
    <header className={cx('drag-region flex h-9 shrink-0 items-center gap-4 pr-3', isMac ? 'pl-20' : 'pr-36 pl-3')}>
      <h1 className="flex items-center gap-2 font-semibold whitespace-nowrap">
        <img src={logoMark} alt="" className="size-5 shrink-0 rounded" />
        <span>
          StreamLink Live v1.0.0 <span className="font-normal text-muted">• Local Network Streamer</span>
        </span>
      </h1>
      <nav aria-label="Main menu" className="no-drag flex">
        {Object.entries(menus).map(([name, entries]) => (
          <Menu
            key={name}
            label={name}
            trigger={name}
            entries={entries}
            open={open === name}
            onOpenChange={(next) => setOpen(next ? name : null)}
            onHover={() => open && setOpen(name)}
            triggerClass="h-6 rounded px-2 whitespace-nowrap text-muted hover:bg-raised hover:text-ink"
          />
        ))}
      </nav>
    </header>
  );
}
