import {
  AppWindow,
  Camera,
  Cctv,
  Circle,
  Columns2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Globe,
  HardDrive,
  HelpCircle,
  Image,
  Keyboard,
  LayoutGrid,
  Link2,
  Lock,
  LogOut,
  Maximize,
  Maximize2,
  Mic,
  MicOff,
  Monitor,
  Move,
  Pencil,
  Plus,
  Radio,
  RectangleHorizontal,
  RectangleVertical,
  Redo2,
  RefreshCw,
  Scan,
  Settings,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Video,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import { useState } from 'react';
import logoMark from '../assets/logo-mark.png';
import { disconnectPhone } from '../hooks/useWebRTC';
import { api } from '../lib/api';
import { errorText } from '../lib/format';
import { isPortraitResolution } from '../lib/geometry';
import { toggleOutput } from '../lib/outputs';
import { isOutputActive, phoneList, useRuntimeStore } from '../store/useRuntimeStore';
import { activeScene, editSceneId, selectedSource, useStudioStore } from '../store/useStudioStore';
import { Menu, type MenuEntry } from './Menu';
import { cx } from './ui';

export async function copyCameraLink(): Promise<void> {
  const { info, notify } = useRuntimeStore.getState();
  if (!info) return;
  await navigator.clipboard.writeText(info.pairingUrl);
  notify('success', 'Camera link copied.');
}

export async function newPairingCode(): Promise<void> {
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
  const virtualcam = isOutputActive(outputs.virtualcam);
  const busy = streaming || recording || virtualcam;
  const folder = studio.settings.recording.directory || info?.defaultRecordDir || '';
  const hk = studio.settings.hotkeys;
  const portrait = isPortraitResolution(studio.settings.video.resolution);
  const sceneMuted = Boolean(activeScene(studio)?.muted);

  return {
    File: [
      {
        label: 'Settings',
        icon: <Settings size={14} />,
        submenu: [
          { label: 'Stream…', icon: <Radio size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'stream' }) },
          { label: 'Video…', icon: <Video size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'video' }) },
          { label: 'Recording…', icon: <HardDrive size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'recording' }) },
          { label: 'Audio…', icon: <Sliders size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'audio' }) },
          { label: 'Wi-Fi Camera…', icon: <Wifi size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'camera' }) },
          { label: 'Hotkeys…', icon: <Keyboard size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'hotkeys' }) },
        ],
      },
      { label: 'Open recordings folder', icon: <FolderOpen size={14} />, disabled: !folder, run: () => void window.streamlink.openFolder(folder) },
      'separator',
      { label: 'Quit', icon: <LogOut size={14} />, shortcut: 'Mod+Q', run: () => window.streamlink.quit() },
    ],
    Edit: [
      { label: 'Undo', icon: <Undo2 size={14} />, shortcut: 'Mod+Z', disabled: studio.past.length === 0, run: studio.undo },
      { label: 'Redo', icon: <Redo2 size={14} />, shortcut: 'Mod+Shift+Z', disabled: studio.future.length === 0, run: studio.redo },
      'separator',
      {
        label: 'Add source',
        icon: <Plus size={14} />,
        submenu: [
          { label: 'Display Capture', icon: <Monitor size={14} />, run: () => studio.addSource('display') },
          { label: 'Window Capture', icon: <AppWindow size={14} />, run: () => studio.addSource('window') },
          { label: 'Wi-Fi Camera (Phone)', icon: <Smartphone size={14} />, run: () => studio.addSource('wificam') },
          { label: 'Network Camera', icon: <Cctv size={14} />, run: () => studio.addSource('ipcam') },
          { label: 'Local Webcam', icon: <Camera size={14} />, run: () => studio.addSource('webcam') },
          { label: 'Logo Overlay', icon: <Image size={14} />, run: () => studio.addSource('image') },
          { label: 'Text Overlay', icon: <Type size={14} />, run: () => studio.addSource('text') },
          { label: 'Browser Overlay', icon: <Globe size={14} />, run: () => studio.addSource('browser') },
        ],
      },
      {
        label: 'Selected source',
        icon: <Sliders size={14} />,
        disabled: !source,
        submenu: source
          ? [
              { label: 'Rename', icon: <Pencil size={14} />, run: () => studio.startRenamingSource(source.id) },
              { label: 'Settings…', icon: <Settings size={14} />, run: () => studio.openDialog({ kind: 'source', sourceId: source.id }) },
              { label: 'Effects…', icon: <Sparkles size={14} />, run: () => studio.openDialog({ kind: 'effects', sourceId: source.id }) },
              { label: 'Transform…', icon: <Move size={14} />, run: () => studio.openDialog({ kind: 'transform', sourceId: source.id }) },
              'separator',
              { label: 'Fit to screen', icon: <Maximize size={14} />, disabled: source.locked, run: () => studio.fitToScreen(source.id) },
              { label: 'Duplicate', icon: <Copy size={14} />, shortcut: 'Mod+D', run: () => studio.duplicateSource(source.id) },
              {
                label: source.visible ? 'Hide' : 'Show',
                icon: source.visible ? <EyeOff size={14} /> : <Eye size={14} />,
                run: () => studio.toggleVisible(source.id),
              },
              {
                label: source.locked ? 'Unlock' : 'Lock',
                icon: source.locked ? <Unlock size={14} /> : <Lock size={14} />,
                run: () => studio.toggleLocked(source.id),
              },
              'separator',
              { label: 'Remove source', icon: <Trash2 size={14} />, danger: true, shortcut: 'Delete', run: () => studio.removeSource(source.id) },
            ]
          : [],
      },
    ],
    View: [
      {
        label: 'Canvas orientation',
        icon: portrait ? <RectangleVertical size={14} /> : <RectangleHorizontal size={14} />,
        submenu: [
          {
            label: '16:9 Landscape',
            icon: <RectangleHorizontal size={14} />,
            checked: !portrait,
            disabled: busy,
            run: () => portrait && studio.toggleOrientation(),
          },
          {
            label: '9:16 Portrait',
            icon: <RectangleVertical size={14} />,
            checked: portrait,
            disabled: busy,
            run: () => !portrait && studio.toggleOrientation(),
          },
        ],
      },
      'separator',
      { label: 'Studio mode', icon: <Columns2 size={14} />, shortcut: hk.studioMode || undefined, checked: studio.studioMode, run: () => studio.setStudioMode(!studio.studioMode) },
      { label: 'Multiview (inline)', icon: <LayoutGrid size={14} />, shortcut: hk.multiview || undefined, checked: studio.multiview, run: studio.toggleMultiview },
      { label: 'Multiview window', icon: <ExternalLink size={14} />, checked: multiviewWindow, run: () => setMultiviewWindow(!multiviewWindow) },
      { label: 'Safe areas', icon: <Scan size={14} />, checked: studio.safeAreas, run: studio.toggleSafeAreas },
      'separator',
      { label: 'Full screen', icon: <Maximize2 size={14} />, run: () => window.streamlink.toggleFullScreen() },
    ],
    Scenes: [
      { label: 'Add scene', icon: <Plus size={14} />, run: studio.addScene },
      { label: 'Rename scene', icon: <Pencil size={14} />, run: () => studio.startRenaming(sceneId) },
      { label: 'Duplicate scene', icon: <Copy size={14} />, run: () => studio.duplicateScene(sceneId) },
      {
        label: sceneMuted ? 'Unmute active scene' : 'Mute active scene',
        icon: sceneMuted ? <Volume2 size={14} /> : <VolumeX size={14} />,
        run: () => studio.toggleSceneMute(studio.activeSceneId),
      },
      { label: 'Delete scene', icon: <Trash2 size={14} />, danger: true, disabled: studio.scenes.length < 2, run: () => studio.removeScene(sceneId) },
      'separator',
      ...studio.scenes.map((scene) => ({ label: scene.name, checked: scene.id === sceneId, run: () => studio.selectScene(scene.id) })),
    ],
    Broadcast: [
      { label: streaming ? 'Stop streaming' : 'Start streaming', icon: <Radio size={14} />, shortcut: hk.stream || undefined, disabled: !streaming && !studio.armed.stream, run: () => toggleOutput('stream') },
      { label: recording ? 'Stop recording' : 'Start recording', icon: <Circle size={14} />, shortcut: hk.record || undefined, disabled: !recording && !studio.armed.record, run: () => toggleOutput('record') },
      { label: 'Virtual camera', icon: <Camera size={14} />, shortcut: hk.virtualcam || undefined, checked: virtualcam, run: () => toggleOutput('virtualcam') },
      'separator',
      {
        label: 'Audio mixer',
        icon: <Volume2 size={14} />,
        submenu: [
          {
            label: studio.audio.desktop.muted ? 'Unmute Desktop Audio' : 'Mute Desktop Audio',
            icon: studio.audio.desktop.muted ? <Volume2 size={14} /> : <VolumeX size={14} />,
            shortcut: hk.muteDesktop || undefined,
            run: () => studio.setChannel('desktop', { muted: !studio.audio.desktop.muted }),
          },
          {
            label: studio.audio.mic.muted ? 'Unmute Microphone' : 'Mute Microphone',
            icon: studio.audio.mic.muted ? <Mic size={14} /> : <MicOff size={14} />,
            shortcut: hk.muteMic || undefined,
            run: () => studio.setChannel('mic', { muted: !studio.audio.mic.muted }),
          },
          {
            label: studio.audio.phone.muted ? 'Unmute Wi-Fi Camera Audio' : 'Mute Wi-Fi Camera Audio',
            icon: studio.audio.phone.muted ? <Volume2 size={14} /> : <VolumeX size={14} />,
            shortcut: hk.mutePhone || undefined,
            run: () => studio.setChannel('phone', { muted: !studio.audio.phone.muted }),
          },
          'separator',
          { label: 'Audio settings…', icon: <Sliders size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'audio' }) },
        ],
      },
    ],
    'Wi-Fi Camera': [
      { label: 'Copy camera link', icon: <Link2 size={14} />, disabled: !info, run: () => void copyCameraLink() },
      { label: 'New pairing code', icon: <RefreshCw size={14} />, disabled: !info, run: () => void newPairingCode() },
      { label: 'Trust the certificate…', icon: <ShieldCheck size={14} />, disabled: !info, run: () => studio.openDialog({ kind: 'certificate' }) },
      'separator',
      { label: 'Add network camera…', icon: <Cctv size={14} />, run: () => studio.addSource('ipcam') },
      ...(phoneList(phones).length > 0
        ? [
            'separator' as const,
            {
              label: 'Connected phones',
              icon: <Smartphone size={14} />,
              submenu: phoneList(phones).map(([slot, phone]) => ({
                label: `Disconnect camera ${slot} (${phone.deviceName})`,
                danger: true,
                run: () => disconnectPhone(slot),
              })),
            },
          ]
        : []),
    ],
    Help: [
      { label: 'Check for updates…', icon: <RefreshCw size={14} />, run: () => studio.openDialog({ kind: 'updates' }) },
      'separator',
      { label: 'Shortcuts and version', icon: <HelpCircle size={14} />, run: () => studio.openDialog({ kind: 'help' }) },
      { label: 'Customize hotkeys…', icon: <Keyboard size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'hotkeys' }) },
    ],
  };
}

export function MenuBar() {
  const menus = useMenus();
  const [open, setOpen] = useState<string | null>(null);
  const isMac = window.streamlink.platform === 'darwin';
  return (
    <header className={cx('drag-region flex h-9 shrink-0 items-center gap-4 border-b border-line/60 pr-3', isMac ? 'pl-20' : 'pr-36 pl-3')}>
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
