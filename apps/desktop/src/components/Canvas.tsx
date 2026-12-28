import { Copy, ExternalLink, EyeOff, LayoutGrid, Lock, Maximize, Move, Pencil, RectangleHorizontal, RectangleVertical, Settings, Sparkles, Trash2, Volume2, VolumeX, Wifi } from 'lucide-react';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { useElapsed } from '../hooks/useElapsed';
import { useT } from '../lang';
import { compositor } from '../lib/compositor';
import { clock } from '../lib/format';
import { canvasSizeFor, contains, cropBox, type Handle, handleAt, HANDLES, handlePosition, isPortraitResolution, moveBox, type Point, resizeBox, type Size } from '../lib/geometry';
import { mediaKey, needsSetup } from '../lib/media';
import { isOutputActive, phoneList, useRuntimeStore } from '../store/useRuntimeStore';
import { activeScene, editScene, selectedSource, useStudioStore } from '../store/useStudioStore';
import type { Source, Transform } from '../types';
import { ContextMenu } from './Menu';
import { Multiview } from './Multiview';
import { useOutputsBusy } from './SettingsFields';
import { Button, cx } from './ui';

const SELECTION = '#ef4444';
const HANDLE_REACH_PX = 9;
const SNAP_PX = 8;
const DRAG_THRESHOLD_PX = 3;
const CURSORS: Record<Handle, string> = {
  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize',
  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
};

interface Drag {
  sourceId: string;
  handle: Handle | null;
  origin: Point;
  transform: Transform;
  moved: boolean;
}

function placeholderText(source: Source): string | null {
  if (needsSetup(source)) return `${source.name}: double-click to set up`;
  if (source.type === 'scene') {
    const exists = useStudioStore.getState().scenes.some((scene) => scene.id === source.settings.sceneId);
    if (!exists) return `${source.name}: scene was deleted — double-click to choose another`;
    return null;
  }
  const { phones, media } = useRuntimeStore.getState();
  if (source.type === 'wificam' && !phones[source.settings.slot]?.stream) return `Camera ${source.settings.slot}: scan the QR code with a phone`;
  if (source.type === 'ipcam' || source.type === 'media') {
    const status = media[mediaKey(source) ?? ''];
    if (status?.state === 'loading') return `${source.name}: ${source.type === 'media' ? 'loading' : 'connecting'}`;
    if (status?.state === 'error') return `${source.name}: ${status.message}`;
    if (source.type === 'media' && source.settings.kind === 'audio') {
      return `♫ ${source.settings.fileName || source.name}${source.settings.loop ? ' · Loop' : ''}`;
    }
  }
  return null;
}

function wrapText(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word;
    if (line && context.measureText(longer).width > width) {
      lines.push(line);
      line = word;
    } else line = longer;
  }
  return [...lines, line];
}

/** Editing marks are drawn on the visible canvas only, never on the programme. */
function drawOverlay(context: CanvasRenderingContext2D, scale: number, canvasSize: Size): void {
  const state = useStudioStore.getState();
  const px = 1 / scale;
  if (state.safeAreas) {
    context.strokeStyle = 'rgba(255,255,255,0.45)';
    context.lineWidth = px;
    for (const inset of [0.035, 0.05]) {
      context.strokeRect(canvasSize.width * inset, canvasSize.height * inset, canvasSize.width * (1 - inset * 2), canvasSize.height * (1 - inset * 2));
    }
  }
  for (const source of editScene(state)?.sources.toReversed() ?? []) {
    const text = source.visible ? placeholderText(source) : null;
    if (!text) continue;
    const { x, y, width, height } = source.transform;
    context.save();
    context.beginPath();
    context.rect(x, y, width, height);
    context.clip();
    context.setLineDash([8 * px, 6 * px]);
    context.strokeStyle = '#64748b';
    context.lineWidth = 2 * px;
    context.strokeRect(x, y, width, height);
    context.fillStyle = '#cbd5e1';
    context.font = `${13 * px}px system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const lines = wrapText(context, text, width - 12 * px);
    const lineHeight = 17 * px;
    lines.forEach((line, index) => context.fillText(line, x + width / 2, y + height / 2 + (index - (lines.length - 1) / 2) * lineHeight));
    context.restore();
  }
  const selected = selectedSource(state);
  if (!selected) return;
  const { x, y, width, height } = selected.transform;
  context.strokeStyle = SELECTION;
  context.lineWidth = 2 * px;
  context.strokeRect(x, y, width, height);
  if (selected.locked) return;
  const size = 8 * px;
  context.fillStyle = SELECTION;
  for (const handle of HANDLES) {
    const at = handlePosition(selected.transform, handle);
    context.fillRect(at.x - size / 2, at.y - size / 2, size, size);
  }
}

function Stage({ view, editable }: { view: 'program' | 'preview'; editable: boolean }) {
  const resolution = useStudioStore((state) => state.settings.video.resolution);
  const canvasSize = canvasSizeFor(resolution);
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const [cursor, setCursor] = useState('default');
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [menu, setMenu] = useState<{ sourceId: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const fit = (width: number, height: number) => {
      const fitted = Math.floor(Math.min(width, (height * canvasSize.width) / canvasSize.height));
      setSize({ width: fitted, height: Math.round((fitted * canvasSize.height) / canvasSize.width) });
    };
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) fit(rect.width, rect.height);
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      fit(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [canvasSize.width, canvasSize.height]);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d', { alpha: false });
    if (!element || !context || !size.width) return;
    element.width = Math.round(size.width * devicePixelRatio);
    element.height = Math.round(size.height * devicePixelRatio);
    context.imageSmoothingQuality = 'medium';
    return compositor.watch(() => {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.drawImage(compositor[view].canvas, 0, 0, element.width, element.height);
      if (!editable) return;
      const ratio = element.width / canvasSize.width;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawOverlay(context, size.width / canvasSize.width, canvasSize);
    });
  }, [size, view, editable, canvasSize.width, canvasSize.height]);

  const scale = size.width / canvasSize.width || 1;
  const toCanvas = (event: { currentTarget: HTMLCanvasElement; clientX: number; clientY: number }): Point => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - box.x) / scale, y: (event.clientY - box.y) / scale };
  };
  const targetAt = (point: Point): { source: Source; handle: Handle | null } | null => {
    const state = useStudioStore.getState();
    const selected = selectedSource(state);
    if (selected?.visible && !selected.locked) {
      const handle = handleAt(point, selected.transform, HANDLE_REACH_PX / scale);
      if (handle) return { source: selected, handle };
      if (contains(selected.transform, point)) return { source: selected, handle: null };
    }
    const hit = editScene(state)?.sources.find((source) => source.visible && !source.locked && contains(source.transform, point));
    return hit ? { source: hit, handle: null } : null;
  };

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!editable || event.button !== 0) return;
    const origin = toCanvas(event);
    let target = targetAt(origin);
    if (target && !target.handle) {
      // A click selects the top source, so that small overlays can be reached above a selected background.
      const top = editScene(useStudioStore.getState())?.sources.find((source) => source.visible && !source.locked && contains(source.transform, origin));
      if (top) target = { source: top, handle: null };
    }
    useStudioStore.getState().selectSource(target?.source.id ?? null);
    if (!target) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { sourceId: target.source.id, handle: target.handle, origin, transform: target.source.transform, moved: false };
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!editable) return;
    const point = toCanvas(event);
    const active = drag.current;
    if (!active) {
      const target = targetAt(point);
      setCursor(target?.handle ? CURSORS[target.handle] : target ? 'move' : 'default');
      return;
    }
    const dx = point.x - active.origin.x;
    const dy = point.y - active.origin.y;
    const state = useStudioStore.getState();
    if (!active.moved) {
      if (Math.hypot(dx, dy) * scale < DRAG_THRESHOLD_PX) return;
      active.moved = true;
      state.checkpoint();
    }
    const { handle, transform } = active;
    if (!handle) {
      const snap = event.metaKey || event.ctrlKey ? 0 : SNAP_PX / scale;
      const { x, y } = moveBox(transform, dx, dy, snap, canvasSize);
      state.setTransform(active.sourceId, { x, y });
    } else if (event.altKey) {
      state.setTransform(active.sourceId, cropBox(transform, handle, dx, dy));
    } else {
      const { x, y, width, height } = resizeBox(transform, handle, dx, dy, event.shiftKey);
      state.setTransform(active.sourceId, { x, y, width, height, crop: transform.crop });
    }
  };

  const endDrag = () => {
    drag.current = null;
  };

  const studio = useStudioStore();
  const tCanvas = useT('canvas');
  const tSrc = useT('sources');
  const menuTarget = menu ? editScene(studio)?.sources.find((source) => source.id === menu.sourceId) : null;

  return (
    <div ref={frame} className="grid min-h-0 min-w-0 flex-1 place-items-center">
      <div className="relative" style={size}>
        <canvas
          ref={canvas}
          role="img"
          aria-label={view === 'program' ? 'Live canvas' : 'Preview canvas'}
          style={{ ...size, cursor }}
          className="block touch-none rounded-sm bg-black"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onContextMenu={(event) => {
            if (!editable) return;
            event.preventDefault();
            const point = toCanvas(event);
            const hit = editScene(useStudioStore.getState())?.sources.find((source) => source.visible && contains(source.transform, point));
            if (!hit) return;
            useStudioStore.getState().selectSource(hit.id);
            setMenu({ sourceId: hit.id, x: event.clientX, y: event.clientY });
          }}
          onDoubleClick={() => {
            const { selectedSourceId, openDialog } = useStudioStore.getState();
            if (editable && selectedSourceId) openDialog({ kind: 'source', sourceId: selectedSourceId });
          }}
        />
        {view === 'program' ? <ProgramBadges /> : <span className="absolute top-2.5 left-2.5 rounded bg-black/70 px-2 py-1 text-xs font-semibold text-white">{tCanvas('preview')}</span>}
      </div>
      <ContextMenu
        position={menuTarget && menu ? { x: menu.x, y: menu.y } : null}
        label={tSrc('actions')}
        onClose={() => setMenu(null)}
        entries={
          menuTarget
            ? [
                { label: tSrc('rename'), icon: <Pencil size={14} />, run: () => studio.startRenamingSource(menuTarget.id) },
                { label: tSrc('settings'), icon: <Settings size={14} />, run: () => studio.openDialog({ kind: 'source', sourceId: menuTarget.id }) },
                { label: tSrc('effects'), icon: <Sparkles size={14} />, run: () => studio.openDialog({ kind: 'effects', sourceId: menuTarget.id }) },
                { label: tSrc('transform'), icon: <Move size={14} />, run: () => studio.openDialog({ kind: 'transform', sourceId: menuTarget.id }) },
                'separator',
                { label: tSrc('fitToScreen'), icon: <Maximize size={14} />, disabled: menuTarget.locked, run: () => studio.fitToScreen(menuTarget.id) },
                { label: tSrc('duplicate'), icon: <Copy size={14} />, run: () => studio.duplicateSource(menuTarget.id) },
                { label: tSrc('hide'), icon: <EyeOff size={14} />, run: () => studio.toggleVisible(menuTarget.id) },
                { label: menuTarget.locked ? tSrc('unlock') : tSrc('lock'), icon: <Lock size={14} />, run: () => studio.toggleLocked(menuTarget.id) },
                'separator',
                { label: tSrc('remove'), icon: <Trash2 size={14} />, danger: true, run: () => studio.removeSource(menuTarget.id) },
              ]
            : []
        }
      />
    </div>
  );
}

function ProgramBadges() {
  const t = useT('canvas');
  const { stream, record } = useRuntimeStore((state) => state.outputs);
  const connected = useRuntimeStore((state) => phoneList(state.phones).filter(([, phone]) => phone.status === 'connected').length);
  const { resolution, fps } = useStudioStore((state) => state.settings.video);
  const [w = 1920, h = 1080] = resolution.split('x').map(Number);
  const quality = Math.min(w, h);
  const ratio = h > w ? '9:16' : '16:9';
  const live = isOutputActive(stream);
  const recording = record.state === 'running';
  const elapsed = useElapsed(record.startedAt);
  return (
    <>
      <span className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded bg-black/70 px-2 py-1 text-xs font-semibold text-white tabular-nums">
        <span className={cx('size-2 rounded-full', live ? 'bg-bad' : 'bg-muted')} />
        {live ? t('live') : t('ready')} - {quality}p{fps} ({ratio})
        <span className={recording ? 'text-red-300' : 'text-slate-300'}>• REC: {clock(elapsed)}</span>
      </span>
      {connected > 0 && (
        <span className="pointer-events-none absolute top-2.5 right-2.5 flex items-center gap-1.5 rounded bg-emerald-700 px-2 py-1 text-xs font-semibold text-white">
          <Wifi size={13} /> {t('phoneCam')}{connected > 1 && ` × ${connected}`}
        </span>
      )}
    </>
  );
}

export function Canvas() {
  const t = useT('canvas');
  const studioMode = useStudioStore((state) => state.studioMode);
  const selected = useStudioStore(selectedSource);
  const muted = useStudioStore((state) => Boolean(activeScene(state)?.muted));
  const multiview = useStudioStore((state) => state.multiview);
  const multiviewWindow = useRuntimeStore((state) => state.multiviewWindow);
  const setMultiviewWindow = useRuntimeStore((state) => state.setMultiviewWindow);
  const resolution = useStudioStore((state) => state.settings.video.resolution);
  const portrait = isPortraitResolution(resolution);
  const busy = useOutputsBusy();
  const { fitToScreen, openDialog, toggleMultiview, toggleOrientation, toggleSceneMute } = useStudioStore.getState();
  return (
    <section aria-label={t('livePreview')} className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 rounded-lg border border-line bg-panel p-2">
      <div className="flex min-h-0 flex-1 gap-2">
        {studioMode && <Stage key="preview" view="preview" editable />}
        <Stage key="program" view="program" editable={!studioMode} />
      </div>
      {multiview && <Multiview />}
      <div className="flex flex-wrap justify-center gap-2">
        <Button disabled={!selected} onClick={() => selected && openDialog({ kind: 'effects', sourceId: selected.id })}>
          <Sparkles size={14} /> {t('effects')}
        </Button>
        <Button disabled={!selected} onClick={() => selected && openDialog({ kind: 'transform', sourceId: selected.id })}>
          <Move size={14} /> {t('transform')}
        </Button>
        <Button disabled={!selected || selected.locked} onClick={() => selected && fitToScreen(selected.id)}>
          <Maximize size={14} /> {t('fitToScreen')}
        </Button>
        <Button
          aria-pressed={portrait}
          disabled={busy}
          title={busy ? t('orientationBusyHint') : t('orientationSwitchHint')}
          className={portrait ? 'border-accent! bg-accent/20!' : undefined}
          onClick={toggleOrientation}
        >
          {portrait ? <RectangleVertical size={14} /> : <RectangleHorizontal size={14} />} {portrait ? t('portrait') : t('landscape')}
        </Button>
        <Button aria-pressed={muted} tone={muted ? 'danger' : 'default'} onClick={() => toggleSceneMute(useStudioStore.getState().activeSceneId)}>
          {muted ? <VolumeX size={14} /> : <Volume2 size={14} />} {muted ? t('unmuteScene') : t('muteScene')}
        </Button>
        <Button aria-pressed={multiview} className={multiview ? 'border-accent! bg-accent/20!' : undefined} onClick={toggleMultiview}>
          <LayoutGrid size={14} /> {t('multiview')}
        </Button>
        <Button
          aria-pressed={multiviewWindow}
          className={multiviewWindow ? 'border-accent! bg-accent/20!' : undefined}
          title={t('openMultiviewWindow')}
          onClick={() => setMultiviewWindow(!multiviewWindow)}
        >
          <ExternalLink size={14} /> {t('multiviewWindow')}
        </Button>
      </div>
    </section>
  );
}
