import {
  AppWindow,
  ArrowUpCircle,
  Camera,
  Cctv,
  ChevronDown,
  Circle,
  Columns2,
  Download,
  ExternalLink,
  Film,
  FolderKanban,
  Globe,
  Image,
  Keyboard,
  Languages,
  Layers,
  LayoutGrid,
  Maximize,
  Monitor,
  Moon,
  Move,
  Plus,
  Radio,
  RectangleHorizontal,
  RectangleVertical,
  Redo2,
  Scan,
  Settings,
  Sliders,
  Smartphone,
  Sparkles,
  Sun,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import { LOCALES, useT } from '../lang';
import { isPortraitResolution } from '../lib/geometry';
import { toggleOutput } from '../lib/outputs';
import { exportProfile, importProfile, switchProfile } from '../lib/profiles';
import { isOutputActive, useRuntimeStore } from '../store/useRuntimeStore';
import { selectedSource, useStudioStore } from '../store/useStudioStore';
import type { ThemeMode } from '../types';
import { Menu } from './Menu';
import { cx, IconButton } from './ui';

function Divider() {
  return <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-line" />;
}

const THEME_ICON: Record<ThemeMode, typeof Moon> = {
  dark: Moon,
  light: Sun,
  system: Monitor,
  glass: Sparkles,
};

export function Toolbar() {
  const t = useT('toolbar');
  const tCommon = useT('common');
  const tSrc = useT('sources');
  const tProf = useT('profiles');
  const studio = useStudioStore();
  const outputs = useRuntimeStore((state) => state.outputs);
  const updates = useRuntimeStore((state) => state.updates);
  const profiles = useRuntimeStore((state) => state.profiles);
  const activeProfileId = useRuntimeStore((state) => state.activeProfileId);
  const activeProfile = profiles.find((p) => p.id === activeProfileId);
  const multiviewWindow = useRuntimeStore((state) => state.multiviewWindow);
  const setMultiviewWindow = useRuntimeStore((state) => state.setMultiviewWindow);
  const source = selectedSource(studio);
  const streaming = isOutputActive(outputs.stream);
  const recording = isOutputActive(outputs.record);
  const virtualcam = isOutputActive(outputs.virtualcam);
  const busy = streaming || recording || virtualcam;
  const portrait = isPortraitResolution(studio.settings.video.resolution);
  const { theme, language } = studio.settings.ui;
  const ThemeIcon = THEME_ICON[theme];
  const currentLocale = LOCALES.find((loc) => loc.code === language) ?? LOCALES[0]!;

  return (
    <div
      role="toolbar"
      aria-label={t('ariaLabel')}
      className="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-panel/85 px-2.5"
    >
      {/* Broadcast quick buttons */}
      <button
        type="button"
        disabled={!streaming && !studio.armed.stream}
        aria-pressed={streaming}
        title={streaming ? t('stopStreaming') : t('startStreaming')}
        className={cx(
          'inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap disabled:pointer-events-none disabled:opacity-40',
          streaming ? 'border-bad bg-bad text-white' : 'border-line bg-raised text-ink hover:border-edge',
        )}
        onClick={() => toggleOutput('stream')}
      >
        <Radio size={13} />
        <span>{streaming ? t('live') : t('stream')}</span>
      </button>
      <button
        type="button"
        disabled={!recording && !studio.armed.record}
        aria-pressed={recording}
        title={recording ? t('stopRecording') : t('startRecording')}
        className={cx(
          'inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap disabled:pointer-events-none disabled:opacity-40',
          recording ? 'border-bad/80 bg-bad/25 text-red-200' : 'border-line bg-raised text-ink hover:border-edge',
        )}
        onClick={() => toggleOutput('record')}
      >
        <Circle size={12} className={recording ? 'fill-bad text-bad' : undefined} />
        <span>{recording ? t('recording') : t('record')}</span>
      </button>
      <IconButton
        label={virtualcam ? t('stopVirtualCam') : t('startVirtualCam')}
        aria-pressed={virtualcam}
        className={cx('border border-transparent', virtualcam && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={() => toggleOutput('virtualcam')}
      >
        <Camera size={15} />
      </IconButton>

      <Divider />

      {/* Quick Add Source menu */}
      <Menu
        label={t('addSource')}
        trigger={
          <span className="inline-flex items-center gap-1">
            <Plus size={14} />
            <span>{t('addSource')}</span>
            <ChevronDown size={12} className="opacity-70" />
          </span>
        }
        triggerClass="inline-flex h-7 items-center rounded-md border border-line bg-raised px-2 text-xs font-medium text-ink hover:border-edge"
        entries={[
          { label: tSrc('type_display'), icon: <Monitor size={14} />, run: () => studio.addSource('display') },
          { label: tSrc('type_window'), icon: <AppWindow size={14} />, run: () => studio.addSource('window') },
          { label: tSrc('type_wificam'), icon: <Smartphone size={14} />, run: () => studio.addSource('wificam') },
          { label: tSrc('type_ipcam'), icon: <Cctv size={14} />, run: () => studio.addSource('ipcam') },
          { label: tSrc('type_webcam'), icon: <Camera size={14} />, run: () => studio.addSource('webcam') },
          'separator',
          { label: tSrc('type_image'), icon: <Image size={14} />, run: () => studio.addSource('image') },
          { label: tSrc('type_media'), icon: <Film size={14} />, run: () => studio.addSource('media') },
          { label: tSrc('type_text'), icon: <Type size={14} />, run: () => studio.addSource('text') },
          { label: tSrc('type_browser'), icon: <Globe size={14} />, run: () => studio.addSource('browser') },
          { label: tSrc('type_scene'), icon: <Layers size={14} />, run: () => studio.addSource('scene') },
        ]}
      />

      <Divider />

      {/* Undo / Redo / Source tools */}
      <IconButton label={t('undo')} disabled={studio.past.length === 0} onClick={studio.undo}>
        <Undo2 size={15} />
      </IconButton>
      <IconButton label={t('redo')} disabled={studio.future.length === 0} onClick={studio.redo}>
        <Redo2 size={15} />
      </IconButton>
      <IconButton label={t('effects')} disabled={!source} onClick={() => source && studio.openDialog({ kind: 'effects', sourceId: source.id })}>
        <Sparkles size={15} />
      </IconButton>
      <IconButton label={t('transform')} disabled={!source} onClick={() => source && studio.openDialog({ kind: 'transform', sourceId: source.id })}>
        <Move size={15} />
      </IconButton>
      <IconButton label={t('fit')} disabled={!source || source.locked} onClick={() => source && studio.fitToScreen(source.id)}>
        <Maximize size={15} />
      </IconButton>

      <Divider />

      {/* Layout & Orientation */}
      <IconButton
        label={portrait ? t('switchLandscape') : t('switchPortrait')}
        aria-pressed={portrait}
        disabled={busy}
        className={cx('border border-transparent', portrait && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={studio.toggleOrientation}
      >
        {portrait ? <RectangleVertical size={15} /> : <RectangleHorizontal size={15} />}
      </IconButton>
      <IconButton
        label={t('studioMode')}
        aria-pressed={studio.studioMode}
        className={cx('border border-transparent', studio.studioMode && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={() => studio.setStudioMode(!studio.studioMode)}
      >
        <Columns2 size={15} />
      </IconButton>
      <IconButton
        label={t('multiview')}
        aria-pressed={studio.multiview}
        className={cx('border border-transparent', studio.multiview && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={studio.toggleMultiview}
      >
        <LayoutGrid size={15} />
      </IconButton>
      <IconButton
        label={multiviewWindow ? t('closeMultiviewWindow') : t('openMultiviewWindow')}
        aria-pressed={multiviewWindow}
        className={cx('border border-transparent', multiviewWindow && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={() => setMultiviewWindow(!multiviewWindow)}
      >
        <ExternalLink size={15} />
      </IconButton>
      <IconButton
        label={t('safeAreas')}
        aria-pressed={studio.safeAreas}
        className={cx('border border-transparent', studio.safeAreas && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={studio.toggleSafeAreas}
      >
        <Scan size={15} />
      </IconButton>

      <span className="flex-1" />

      {/* Profile switcher + Export/Import */}
      <Menu
        label={tProf('title')}
        align="right"
        trigger={
          <span className="inline-flex max-w-36 items-center gap-1.5">
            <FolderKanban size={14} className="shrink-0" />
            <span className="truncate">{activeProfile?.name ?? tProf('defaultName')}</span>
            <ChevronDown size={11} className="shrink-0 opacity-70" />
          </span>
        }
        triggerClass="inline-flex h-7 items-center rounded-md border border-line bg-raised px-2 text-xs font-medium text-ink transition-colors duration-150 hover:border-edge"
        entries={[
          ...profiles.map((profile) => ({
            label: profile.name,
            checked: profile.id === activeProfileId,
            disabled: busy && profile.id !== activeProfileId,
            run: () => void switchProfile(profile.id),
          })),
          ...(profiles.length > 0 ? ['separator' as const] : []),
          { label: tProf('manage'), icon: <FolderKanban size={14} />, run: () => studio.openDialog({ kind: 'profiles' }) },
          { label: tProf('exportCurrent'), icon: <Download size={14} />, run: () => void exportProfile() },
          { label: tProf('importProfile'), icon: <Upload size={14} />, disabled: busy, run: () => void importProfile() },
        ]}
      />

      {/* Theme & Language quick switchers */}
      <Menu
        label={tCommon('theme')}
        align="right"
        trigger={
          <span className="inline-flex items-center gap-1">
            <ThemeIcon size={14} />
            <ChevronDown size={11} className="opacity-70" />
          </span>
        }
        triggerClass="inline-flex h-7 items-center rounded-md px-2 text-xs text-muted transition-colors duration-150 hover:bg-raised hover:text-ink"
        entries={[
          { label: tCommon('themeDark'), icon: <Moon size={14} />, checked: theme === 'dark', run: () => studio.updateSettings('ui', { theme: 'dark' }) },
          { label: tCommon('themeLight'), icon: <Sun size={14} />, checked: theme === 'light', run: () => studio.updateSettings('ui', { theme: 'light' }) },
          { label: tCommon('themeSystem'), icon: <Monitor size={14} />, checked: theme === 'system', run: () => studio.updateSettings('ui', { theme: 'system' }) },
          { label: tCommon('themeGlass'), icon: <Sparkles size={14} />, checked: theme === 'glass', run: () => studio.updateSettings('ui', { theme: 'glass' }) },
        ]}
      />
      <Menu
        label={tCommon('language')}
        align="right"
        trigger={
          <span className="inline-flex items-center gap-1">
            <Languages size={14} />
            <span className="font-mono text-[11px]">{currentLocale.short}</span>
          </span>
        }
        triggerClass="inline-flex h-7 items-center rounded-md px-2 text-xs text-muted transition-colors duration-150 hover:bg-raised hover:text-ink"
        entries={LOCALES.map((loc) => ({
          label: loc.nativeName,
          checked: language === loc.code,
          run: () => studio.updateSettings('ui', { language: loc.code }),
        }))}
      />

      <Divider />

      {/* Quick settings & updates */}
      {updates?.updateAvailable && updates.latestVersion ? (
        <button
          type="button"
          title={t('updatePill', { version: updates.latestVersion })}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-accent bg-accent/20 px-2.5 text-xs font-medium whitespace-nowrap text-sky-200 hover:bg-accent/30"
          onClick={() => studio.openDialog({ kind: 'updates' })}
        >
          <ArrowUpCircle size={14} />
          <span>{t('updatePill', { version: updates.latestVersion })}</span>
        </button>
      ) : (
        <IconButton label={t('checkUpdates')} onClick={() => studio.openDialog({ kind: 'updates' })}>
          <ArrowUpCircle size={15} />
        </IconButton>
      )}
      <IconButton label={t('audioSettings')} onClick={() => studio.openDialog({ kind: 'settings', tab: 'audio' })}>
        <Sliders size={15} />
      </IconButton>
      <IconButton label={t('hotkeys')} onClick={() => studio.openDialog({ kind: 'settings', tab: 'hotkeys' })}>
        <Keyboard size={15} />
      </IconButton>
      <IconButton label={t('settings')} onClick={() => studio.openDialog({ kind: 'settings' })}>
        <Settings size={15} />
      </IconButton>
    </div>
  );
}
