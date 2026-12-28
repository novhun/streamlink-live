import {
  AppWindow,
  ArrowUpCircle,
  Camera,
  Cctv,
  ChevronDown,
  Circle,
  Columns2,
  ExternalLink,
  Globe,
  Image,
  Keyboard,
  LayoutGrid,
  Maximize,
  Monitor,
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
  Type,
  Undo2,
} from 'lucide-react';
import { isPortraitResolution } from '../lib/geometry';
import { toggleOutput } from '../lib/outputs';
import { isOutputActive, useRuntimeStore } from '../store/useRuntimeStore';
import { selectedSource, useStudioStore } from '../store/useStudioStore';
import { Menu } from './Menu';
import { cx, IconButton } from './ui';

function Divider() {
  return <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-line" />;
}

export function Toolbar() {
  const studio = useStudioStore();
  const outputs = useRuntimeStore((state) => state.outputs);
  const updates = useRuntimeStore((state) => state.updates);
  const multiviewWindow = useRuntimeStore((state) => state.multiviewWindow);
  const setMultiviewWindow = useRuntimeStore((state) => state.setMultiviewWindow);
  const source = selectedSource(studio);
  const streaming = isOutputActive(outputs.stream);
  const recording = isOutputActive(outputs.record);
  const virtualcam = isOutputActive(outputs.virtualcam);
  const busy = streaming || recording || virtualcam;
  const portrait = isPortraitResolution(studio.settings.video.resolution);

  return (
    <div
      role="toolbar"
      aria-label="Studio toolbar"
      className="flex h-9 shrink-0 items-center gap-1 border-b border-line bg-panel/85 px-2.5"
    >
      {/* Broadcast quick buttons */}
      <button
        type="button"
        disabled={!streaming && !studio.armed.stream}
        aria-pressed={streaming}
        title={streaming ? 'Stop streaming' : 'Start streaming'}
        className={cx(
          'inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap disabled:pointer-events-none disabled:opacity-40',
          streaming ? 'border-bad bg-bad text-white' : 'border-line bg-raised text-ink hover:border-edge',
        )}
        onClick={() => toggleOutput('stream')}
      >
        <Radio size={13} />
        <span>{streaming ? 'Live' : 'Stream'}</span>
      </button>
      <button
        type="button"
        disabled={!recording && !studio.armed.record}
        aria-pressed={recording}
        title={recording ? 'Stop recording' : 'Start recording'}
        className={cx(
          'inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap disabled:pointer-events-none disabled:opacity-40',
          recording ? 'border-bad/80 bg-bad/25 text-red-200' : 'border-line bg-raised text-ink hover:border-edge',
        )}
        onClick={() => toggleOutput('record')}
      >
        <Circle size={12} className={recording ? 'fill-bad text-bad' : undefined} />
        <span>{recording ? 'Recording' : 'Record'}</span>
      </button>
      <IconButton
        label={virtualcam ? 'Stop virtual camera' : 'Start virtual camera'}
        aria-pressed={virtualcam}
        className={cx('border border-transparent', virtualcam && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={() => toggleOutput('virtualcam')}
      >
        <Camera size={15} />
      </IconButton>

      <Divider />

      {/* Quick Add Source menu */}
      <Menu
        label="Add source"
        trigger={
          <span className="inline-flex items-center gap-1">
            <Plus size={14} />
            <span>Add Source</span>
            <ChevronDown size={12} className="opacity-70" />
          </span>
        }
        triggerClass="inline-flex h-7 items-center rounded-md border border-line bg-raised px-2 text-xs font-medium text-ink hover:border-edge"
        entries={[
          { label: 'Display Capture', icon: <Monitor size={14} />, run: () => studio.addSource('display') },
          { label: 'Window Capture', icon: <AppWindow size={14} />, run: () => studio.addSource('window') },
          { label: 'Wi-Fi Camera (Phone)', icon: <Smartphone size={14} />, run: () => studio.addSource('wificam') },
          { label: 'Network Camera', icon: <Cctv size={14} />, run: () => studio.addSource('ipcam') },
          { label: 'Local Webcam', icon: <Camera size={14} />, run: () => studio.addSource('webcam') },
          'separator',
          { label: 'Logo Overlay', icon: <Image size={14} />, run: () => studio.addSource('image') },
          { label: 'Text Overlay', icon: <Type size={14} />, run: () => studio.addSource('text') },
          { label: 'Browser Overlay', icon: <Globe size={14} />, run: () => studio.addSource('browser') },
        ]}
      />

      <Divider />

      {/* Undo / Redo / Source tools */}
      <IconButton label="Undo" disabled={studio.past.length === 0} onClick={studio.undo}>
        <Undo2 size={15} />
      </IconButton>
      <IconButton label="Redo" disabled={studio.future.length === 0} onClick={studio.redo}>
        <Redo2 size={15} />
      </IconButton>
      <IconButton label="Source effects" disabled={!source} onClick={() => source && studio.openDialog({ kind: 'effects', sourceId: source.id })}>
        <Sparkles size={15} />
      </IconButton>
      <IconButton label="Source transform" disabled={!source} onClick={() => source && studio.openDialog({ kind: 'transform', sourceId: source.id })}>
        <Move size={15} />
      </IconButton>
      <IconButton label="Fit source to screen" disabled={!source || source.locked} onClick={() => source && studio.fitToScreen(source.id)}>
        <Maximize size={15} />
      </IconButton>

      <Divider />

      {/* Layout & Orientation */}
      <IconButton
        label={portrait ? 'Switch to 16:9 Landscape' : 'Switch to 9:16 Portrait'}
        aria-pressed={portrait}
        disabled={busy}
        className={cx('border border-transparent', portrait && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={studio.toggleOrientation}
      >
        {portrait ? <RectangleVertical size={15} /> : <RectangleHorizontal size={15} />}
      </IconButton>
      <IconButton
        label="Toggle studio mode"
        aria-pressed={studio.studioMode}
        className={cx('border border-transparent', studio.studioMode && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={() => studio.setStudioMode(!studio.studioMode)}
      >
        <Columns2 size={15} />
      </IconButton>
      <IconButton
        label="Toggle inline multiview"
        aria-pressed={studio.multiview}
        className={cx('border border-transparent', studio.multiview && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={studio.toggleMultiview}
      >
        <LayoutGrid size={15} />
      </IconButton>
      <IconButton
        label={multiviewWindow ? 'Close multiview window' : 'Open multiview window'}
        aria-pressed={multiviewWindow}
        className={cx('border border-transparent', multiviewWindow && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={() => setMultiviewWindow(!multiviewWindow)}
      >
        <ExternalLink size={15} />
      </IconButton>
      <IconButton
        label="Toggle safe areas"
        aria-pressed={studio.safeAreas}
        className={cx('border border-transparent', studio.safeAreas && 'border-accent/60 bg-accent/20 text-sky-200')}
        onClick={studio.toggleSafeAreas}
      >
        <Scan size={15} />
      </IconButton>

      <span className="flex-1" />

      {/* Quick settings & updates */}
      {updates?.updateAvailable && updates.latestVersion ? (
        <button
          type="button"
          title={`Update available: v${updates.latestVersion}`}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-accent bg-accent/20 px-2.5 text-xs font-medium whitespace-nowrap text-sky-200 hover:bg-accent/30"
          onClick={() => studio.openDialog({ kind: 'updates' })}
        >
          <ArrowUpCircle size={14} />
          <span>Update v{updates.latestVersion}</span>
        </button>
      ) : (
        <IconButton label="Check for updates & release history" onClick={() => studio.openDialog({ kind: 'updates' })}>
          <ArrowUpCircle size={15} />
        </IconButton>
      )}
      <IconButton label="Audio settings" onClick={() => studio.openDialog({ kind: 'settings', tab: 'audio' })}>
        <Sliders size={15} />
      </IconButton>
      <IconButton label="Hotkeys" onClick={() => studio.openDialog({ kind: 'settings', tab: 'hotkeys' })}>
        <Keyboard size={15} />
      </IconButton>
      <IconButton label="Settings" onClick={() => studio.openDialog({ kind: 'settings' })}>
        <Settings size={15} />
      </IconButton>
    </div>
  );
}
