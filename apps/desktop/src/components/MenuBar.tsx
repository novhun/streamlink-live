import {
  AppWindow,
  Camera,
  Cctv,
  Circle,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  FolderKanban,
  FolderOpen,
  Globe,
  HardDrive,
  HelpCircle,
  Image,
  Keyboard,
  Languages,
  Layers,
  LayoutGrid,
  Link2,
  Lock,
  LogOut,
  Maximize,
  Maximize2,
  Mic,
  MicOff,
  Monitor,
  Moon,
  Move,
  Palette,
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
  Sun,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  Video,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import { useState } from 'react';
import logoMark from '../assets/logo-mark.png';
import { disconnectPhone } from '../hooks/useWebRTC';
import { LOCALES, useT } from '../lang';
import { api } from '../lib/api';
import { errorText } from '../lib/format';
import { isPortraitResolution } from '../lib/geometry';
import { toggleOutput } from '../lib/outputs';
import { exportProfile, importProfile, switchProfile } from '../lib/profiles';
import { isOutputActive, phoneList, useRuntimeStore } from '../store/useRuntimeStore';
import { activeScene, editSceneId, selectedSource, useStudioStore } from '../store/useStudioStore';
import type { ThemeMode } from '../types';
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

function useMenus(): { id: string; label: string; entries: MenuEntry[] }[] {
  const t = useT('menubar');
  const tCommon = useT('common');
  const tSrc = useT('sources');
  const tProf = useT('profiles');
  const studio = useStudioStore();
  const outputs = useRuntimeStore((state) => state.outputs);
  const profiles = useRuntimeStore((state) => state.profiles);
  const activeProfileId = useRuntimeStore((state) => state.activeProfileId);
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
  const { theme, language } = studio.settings.ui;

  const themeOptions: { id: ThemeMode; label: string; icon: React.JSX.Element }[] = [
    { id: 'dark', label: tCommon('themeDark'), icon: <Moon size={14} /> },
    { id: 'light', label: tCommon('themeLight'), icon: <Sun size={14} /> },
    { id: 'system', label: tCommon('themeSystem'), icon: <Monitor size={14} /> },
    { id: 'glass', label: tCommon('themeGlass'), icon: <Sparkles size={14} /> },
  ];

  return [
    {
      id: 'File',
      label: t('file'),
      entries: [
        {
          label: t('settings'),
          icon: <Settings size={14} />,
          submenu: [
            { label: t('settingsStream'), icon: <Radio size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'stream' }) },
            { label: t('settingsVideo'), icon: <Video size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'video' }) },
            { label: t('settingsRecording'), icon: <HardDrive size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'recording' }) },
            { label: t('settingsAudio'), icon: <Sliders size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'audio' }) },
            { label: t('settingsAppearance'), icon: <Palette size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'appearance' }) },
            { label: t('settingsCamera'), icon: <Wifi size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'camera' }) },
            { label: t('settingsHotkeys'), icon: <Keyboard size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'hotkeys' }) },
          ],
        },
        {
          label: tProf('title'),
          icon: <FolderKanban size={14} />,
          submenu: [
            { label: tProf('manage'), icon: <FolderKanban size={14} />, run: () => studio.openDialog({ kind: 'profiles' }) },
            { label: tProf('exportCurrent'), icon: <Download size={14} />, run: () => void exportProfile() },
            { label: tProf('importProfile'), icon: <Upload size={14} />, disabled: busy, run: () => void importProfile() },
            ...(profiles.length > 0
              ? [
                  'separator' as const,
                  ...profiles.map((profile) => ({
                    label: profile.name,
                    checked: profile.id === activeProfileId,
                    disabled: busy && profile.id !== activeProfileId,
                    run: () => void switchProfile(profile.id),
                  })),
                ]
              : []),
          ],
        },
        { label: t('openRecordingsFolder'), icon: <FolderOpen size={14} />, disabled: !folder, run: () => void window.streamlink.openFolder(folder) },
        'separator',
        { label: t('quit'), icon: <LogOut size={14} />, shortcut: 'Mod+Q', run: () => window.streamlink.quit() },
      ],
    },
    {
      id: 'Edit',
      label: t('edit'),
      entries: [
        { label: t('undo'), icon: <Undo2 size={14} />, shortcut: 'Mod+Z', disabled: studio.past.length === 0, run: studio.undo },
        { label: t('redo'), icon: <Redo2 size={14} />, shortcut: 'Mod+Shift+Z', disabled: studio.future.length === 0, run: studio.redo },
        'separator',
        {
          label: t('addSource'),
          icon: <Plus size={14} />,
          submenu: [
            { label: tSrc('type_display'), icon: <Monitor size={14} />, run: () => studio.addSource('display') },
            { label: tSrc('type_window'), icon: <AppWindow size={14} />, run: () => studio.addSource('window') },
            { label: tSrc('type_wificam'), icon: <Smartphone size={14} />, run: () => studio.addSource('wificam') },
            { label: tSrc('type_ipcam'), icon: <Cctv size={14} />, run: () => studio.addSource('ipcam') },
            { label: tSrc('type_webcam'), icon: <Camera size={14} />, run: () => studio.addSource('webcam') },
            { label: tSrc('type_image'), icon: <Image size={14} />, run: () => studio.addSource('image') },
            { label: tSrc('type_media'), icon: <Film size={14} />, run: () => studio.addSource('media') },
            { label: tSrc('type_text'), icon: <Type size={14} />, run: () => studio.addSource('text') },
            { label: tSrc('type_browser'), icon: <Globe size={14} />, run: () => studio.addSource('browser') },
            { label: tSrc('type_scene'), icon: <Layers size={14} />, run: () => studio.addSource('scene') },
          ],
        },
        {
          label: t('selectedSource'),
          icon: <Sliders size={14} />,
          disabled: !source,
          submenu: source
            ? [
                { label: tSrc('rename'), icon: <Pencil size={14} />, run: () => studio.startRenamingSource(source.id) },
                { label: tSrc('settings'), icon: <Settings size={14} />, run: () => studio.openDialog({ kind: 'source', sourceId: source.id }) },
                { label: tSrc('effects'), icon: <Sparkles size={14} />, run: () => studio.openDialog({ kind: 'effects', sourceId: source.id }) },
                { label: tSrc('transform'), icon: <Move size={14} />, run: () => studio.openDialog({ kind: 'transform', sourceId: source.id }) },
                'separator',
                { label: tSrc('fitToScreen'), icon: <Maximize size={14} />, disabled: source.locked, run: () => studio.fitToScreen(source.id) },
                { label: tSrc('duplicate'), icon: <Copy size={14} />, shortcut: 'Mod+D', run: () => studio.duplicateSource(source.id) },
                {
                  label: source.visible ? tSrc('hide') : tSrc('show'),
                  icon: source.visible ? <EyeOff size={14} /> : <Eye size={14} />,
                  run: () => studio.toggleVisible(source.id),
                },
                {
                  label: source.locked ? tSrc('unlock') : tSrc('lock'),
                  icon: source.locked ? <Unlock size={14} /> : <Lock size={14} />,
                  run: () => studio.toggleLocked(source.id),
                },
                'separator',
                { label: tSrc('removeSource'), icon: <Trash2 size={14} />, danger: true, shortcut: 'Delete', run: () => studio.removeSource(source.id) },
              ]
            : [],
        },
      ],
    },
    {
      id: 'View',
      label: t('view'),
      entries: [
        {
          label: t('canvasOrientation'),
          icon: portrait ? <RectangleVertical size={14} /> : <RectangleHorizontal size={14} />,
          submenu: [
            {
              label: t('landscape'),
              icon: <RectangleHorizontal size={14} />,
              checked: !portrait,
              disabled: busy,
              run: () => portrait && studio.toggleOrientation(),
            },
            {
              label: t('portrait'),
              icon: <RectangleVertical size={14} />,
              checked: portrait,
              disabled: busy,
              run: () => !portrait && studio.toggleOrientation(),
            },
          ],
        },
        {
          label: tCommon('theme'),
          icon: <Palette size={14} />,
          submenu: themeOptions.map((opt) => ({
            label: opt.label,
            icon: opt.icon,
            checked: theme === opt.id,
            run: () => studio.updateSettings('ui', { theme: opt.id }),
          })),
        },
        {
          label: tCommon('language'),
          icon: <Languages size={14} />,
          submenu: LOCALES.map((loc) => ({
            label: loc.nativeName,
            checked: language === loc.code,
            run: () => studio.updateSettings('ui', { language: loc.code }),
          })),
        },
        'separator',
        { label: t('studioMode'), icon: <Columns2 size={14} />, shortcut: hk.studioMode || undefined, checked: studio.studioMode, run: () => studio.setStudioMode(!studio.studioMode) },
        { label: t('multiviewInline'), icon: <LayoutGrid size={14} />, shortcut: hk.multiview || undefined, checked: studio.multiview, run: studio.toggleMultiview },
        { label: t('multiviewWindow'), icon: <ExternalLink size={14} />, checked: multiviewWindow, run: () => setMultiviewWindow(!multiviewWindow) },
        { label: t('safeAreas'), icon: <Scan size={14} />, checked: studio.safeAreas, run: studio.toggleSafeAreas },
        'separator',
        { label: t('fullScreen'), icon: <Maximize2 size={14} />, run: () => window.streamlink.toggleFullScreen() },
      ],
    },
    {
      id: 'Scenes',
      label: t('scenes'),
      entries: [
        { label: t('addScene'), icon: <Plus size={14} />, run: studio.addScene },
        { label: t('renameScene'), icon: <Pencil size={14} />, run: () => studio.startRenaming(sceneId) },
        { label: t('duplicateScene'), icon: <Copy size={14} />, run: () => studio.duplicateScene(sceneId) },
        {
          label: sceneMuted ? t('unmuteActiveScene') : t('muteActiveScene'),
          icon: sceneMuted ? <Volume2 size={14} /> : <VolumeX size={14} />,
          run: () => studio.toggleSceneMute(studio.activeSceneId),
        },
        { label: t('deleteScene'), icon: <Trash2 size={14} />, danger: true, disabled: studio.scenes.length < 2, run: () => studio.removeScene(sceneId) },
        'separator',
        ...studio.scenes.map((scene) => ({ label: scene.name, checked: scene.id === sceneId, run: () => studio.selectScene(scene.id) })),
      ],
    },
    {
      id: 'Broadcast',
      label: t('broadcast'),
      entries: [
        { label: streaming ? t('stopStreaming') : t('startStreaming'), icon: <Radio size={14} />, shortcut: hk.stream || undefined, disabled: !streaming && !studio.armed.stream, run: () => toggleOutput('stream') },
        { label: recording ? t('stopRecording') : t('startRecording'), icon: <Circle size={14} />, shortcut: hk.record || undefined, disabled: !recording && !studio.armed.record, run: () => toggleOutput('record') },
        { label: t('virtualCamera'), icon: <Camera size={14} />, shortcut: hk.virtualcam || undefined, checked: virtualcam, run: () => toggleOutput('virtualcam') },
        'separator',
        {
          label: t('audioMixer'),
          icon: <Volume2 size={14} />,
          submenu: [
            {
              label: studio.audio.desktop.muted ? t('unmuteDesktop') : t('muteDesktop'),
              icon: studio.audio.desktop.muted ? <Volume2 size={14} /> : <VolumeX size={14} />,
              shortcut: hk.muteDesktop || undefined,
              run: () => studio.setChannel('desktop', { muted: !studio.audio.desktop.muted }),
            },
            {
              label: studio.audio.mic.muted ? t('unmuteMic') : t('muteMic'),
              icon: studio.audio.mic.muted ? <Mic size={14} /> : <MicOff size={14} />,
              shortcut: hk.muteMic || undefined,
              run: () => studio.setChannel('mic', { muted: !studio.audio.mic.muted }),
            },
            {
              label: studio.audio.phone.muted ? t('unmutePhone') : t('mutePhone'),
              icon: studio.audio.phone.muted ? <Volume2 size={14} /> : <VolumeX size={14} />,
              shortcut: hk.mutePhone || undefined,
              run: () => studio.setChannel('phone', { muted: !studio.audio.phone.muted }),
            },
            'separator',
            { label: t('audioSettings'), icon: <Sliders size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'audio' }) },
          ],
        },
      ],
    },
    {
      id: 'Wi-Fi Camera',
      label: t('wifiCamera'),
      entries: [
        { label: t('copyCameraLink'), icon: <Link2 size={14} />, disabled: !info, run: () => void copyCameraLink() },
        { label: t('newPairingCode'), icon: <RefreshCw size={14} />, disabled: !info, run: () => void newPairingCode() },
        { label: t('trustCertificate'), icon: <ShieldCheck size={14} />, disabled: !info, run: () => studio.openDialog({ kind: 'certificate' }) },
        'separator',
        { label: t('addNetworkCamera'), icon: <Cctv size={14} />, run: () => studio.addSource('ipcam') },
        ...(phoneList(phones).length > 0
          ? [
              'separator' as const,
              {
                label: t('connectedPhones'),
                icon: <Smartphone size={14} />,
                submenu: phoneList(phones).map(([slot, phone]) => ({
                  label: t('disconnectCamera', { slot, name: phone.deviceName }),
                  danger: true,
                  run: () => disconnectPhone(slot),
                })),
              },
            ]
          : []),
      ],
    },
    {
      id: 'Help',
      label: t('help'),
      entries: [
        { label: t('checkForUpdates'), icon: <RefreshCw size={14} />, run: () => studio.openDialog({ kind: 'updates' }) },
        'separator',
        { label: t('shortcutsAndVersion'), icon: <HelpCircle size={14} />, run: () => studio.openDialog({ kind: 'help' }) },
        { label: t('customizeHotkeys'), icon: <Keyboard size={14} />, run: () => studio.openDialog({ kind: 'settings', tab: 'hotkeys' }) },
      ],
    },
  ];
}

export function MenuBar() {
  const t = useT('menubar');
  const menus = useMenus();
  const [open, setOpen] = useState<string | null>(null);
  const isMac = window.streamlink.platform === 'darwin';
  return (
    <header className={cx('drag-region flex h-9 shrink-0 items-center gap-4 border-b border-line/60 pr-3', isMac ? 'pl-20' : 'pr-36 pl-3')}>
      <h1 className="flex items-center gap-2 font-semibold whitespace-nowrap">
        <img src={logoMark} alt="" className="size-5 shrink-0 rounded" />
        <span>
          StreamLink Live v1.0.2 <span className="font-normal text-muted">• {t('subtitle')}</span>
        </span>
      </h1>
      <nav aria-label="Main menu" className="no-drag flex">
        {menus.map(({ id, label, entries }) => (
          <Menu
            key={id}
            label={label}
            trigger={label}
            entries={entries}
            open={open === id}
            onOpenChange={(next) => setOpen(next ? id : null)}
            onHover={() => open && setOpen(id)}
            triggerClass="h-6 rounded px-2 whitespace-nowrap text-muted hover:bg-raised hover:text-ink"
          />
        ))}
      </nav>
    </header>
  );
}
