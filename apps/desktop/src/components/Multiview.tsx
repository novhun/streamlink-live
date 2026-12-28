import { ArrowRightLeft, ExternalLink, Maximize2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import logoMark from '../assets/logo-mark.png';
import { useT } from '../lang';
import { compositor } from '../lib/compositor';
import { canvasSizeFor, gridColumns, isPortraitResolution, type Size } from '../lib/geometry';
import { isOutputActive, useRuntimeStore } from '../store/useRuntimeStore';
import { activeScene, useStudioStore } from '../store/useStudioStore';
import type { Scene } from '../types';
import { Button, cx } from './ui';

const GAP = 8;

function SceneTile({ scene, number, width, canvasSize }: { scene: Scene; number: number; width: number; canvasSize: Size }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useStudioStore((state) => state.activeSceneId === scene.id);
  const next = useStudioStore((state) => state.studioMode && state.previewSceneId === scene.id);
  const { selectScene, takePreview } = useStudioStore.getState();
  const { id } = scene;

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d', { alpha: false });
    if (!element || !context) return;
    const dpr = element.ownerDocument.defaultView?.devicePixelRatio ?? devicePixelRatio;
    element.width = Math.max(1, Math.round(width * dpr));
    element.height = Math.round((element.width * canvasSize.height) / canvasSize.width);
    let count = 0;
    return compositor.watch(() => {
      // Every second frame, and not all tiles in the same one.
      count += 1;
      if (count % 2 !== number % 2) return;
      const current = useStudioStore.getState().scenes.find((item) => item.id === id);
      if (current) compositor.drawThumbnail(context, current);
    });
  }, [width, number, id, canvasSize.width, canvasSize.height]);

  return (
    <button
      type="button"
      aria-current={live}
      aria-label={`${scene.name}${live ? ', live' : next ? ', preview' : ''}`}
      style={{ width, height: (width * canvasSize.height) / canvasSize.width }}
      className={cx('relative overflow-hidden rounded-sm bg-black ring-2', live ? 'ring-bad' : next ? 'ring-good' : 'ring-line hover:ring-muted')}
      onClick={() => selectScene(id)}
      onDoubleClick={() => {
        const { studioMode, transition } = useStudioStore.getState();
        if (studioMode) takePreview(transition.type);
      }}
    >
      <canvas ref={canvas} className="size-full" />
      <span className={cx('absolute bottom-0 left-0 flex max-w-full items-center gap-1.5 rounded-tr px-2 py-0.5 text-left text-xs font-medium text-white', live ? 'bg-red-700' : next ? 'bg-emerald-700' : 'bg-black/70')}>
        {number <= 9 && <span className="opacity-70">{number}</span>}
        <span className="truncate">{scene.name}</span>
      </span>
    </button>
  );
}

/** All scenes, live. A click goes to the scene, or puts it in the preview in studio mode. */
export function Multiview({ showPopout = true }: { showPopout?: boolean }) {
  const t = useT('canvas');
  const scenes = useStudioStore((state) => state.scenes);
  const resolution = useStudioStore((state) => state.settings.video.resolution);
  const setMultiviewWindow = useRuntimeStore((state) => state.setMultiviewWindow);
  const canvasSize = canvasSizeFor(resolution);
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const win = element.ownerDocument.defaultView ?? window;
    const update = () => {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setSize({ width: rect.width, height: rect.height });
    };
    update();
    const Observer = win.ResizeObserver ?? ResizeObserver;
    const observer = new Observer(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    win.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      win.removeEventListener('resize', update);
    };
  }, []);

  const columns = gridColumns(scenes.length, size.width, size.height, GAP, canvasSize);
  const rows = Math.ceil(scenes.length / columns);
  const width = Math.floor(
    Math.min((size.width - GAP * (columns - 1)) / columns, (((size.height - GAP * (rows - 1)) / rows) * canvasSize.width) / canvasSize.height),
  );
  return (
    <div role="group" aria-label="Multiview" className="relative min-h-0 flex-1 p-0.5">
      <div ref={frame} className="grid size-full place-content-center gap-2" style={{ gridTemplateColumns: `repeat(${columns}, auto)` }}>
        {width > 0 && scenes.map((scene, index) => <SceneTile key={scene.id} scene={scene} number={index + 1} width={width} canvasSize={canvasSize} />)}
      </div>
      {showPopout && (
        <button
          type="button"
          title={t('openMultiviewWindow')}
          aria-label={t('openMultiviewWindow')}
          className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-md border border-line bg-panel/90 text-muted shadow hover:bg-raised hover:text-ink"
          onClick={() => setMultiviewWindow(true)}
        >
          <ExternalLink size={13} />
        </button>
      )}
    </div>
  );
}

function copyStyles(targetDoc: Document): void {
  targetDoc.head.innerHTML = '';
  for (const node of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
    targetDoc.head.appendChild(node.cloneNode(true));
  }
}

function MultiviewMonitor({
  kind,
  label,
  sceneName,
  canvasSize,
}: {
  kind: 'preview' | 'program';
  label: string;
  sceneName: string;
  canvasSize: Size;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const win = element.ownerDocument.defaultView ?? window;
    const fit = (width: number, height: number) => {
      const fitted = Math.floor(Math.min(width, (height * canvasSize.width) / canvasSize.height));
      setSize({ width: fitted, height: Math.round((fitted * canvasSize.height) / canvasSize.width) });
    };
    const update = () => {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) fit(rect.width, rect.height);
    };
    update();
    const Observer = win.ResizeObserver ?? ResizeObserver;
    const observer = new Observer(([entry]) => {
      if (entry) fit(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    win.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      win.removeEventListener('resize', update);
    };
  }, [canvasSize.width, canvasSize.height]);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d', { alpha: false });
    if (!element || !context || !size.width) return;
    const dpr = element.ownerDocument.defaultView?.devicePixelRatio ?? devicePixelRatio;
    element.width = Math.max(1, Math.round(size.width * dpr));
    element.height = Math.max(1, Math.round(size.height * dpr));
    context.imageSmoothingQuality = 'medium';
    return compositor.watch(() => {
      const { studioMode } = useStudioStore.getState();
      const source = kind === 'preview' && studioMode ? compositor.preview.canvas : compositor.program.canvas;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.drawImage(source, 0, 0, element.width, element.height);
    });
  }, [size, kind]);

  const isProgram = kind === 'program';
  return (
    <div ref={frame} className="grid min-h-0 min-w-0 flex-1 place-items-center">
      <div
        style={size}
        className={cx(
          'relative overflow-hidden rounded-sm bg-black ring-2',
          isProgram ? 'ring-bad' : 'ring-good',
        )}
      >
        <canvas ref={canvas} className="size-full" />
        <span
          className={cx(
            'pointer-events-none absolute bottom-0 left-0 flex max-w-full items-center gap-1.5 rounded-tr px-2.5 py-0.5 text-xs font-semibold text-white',
            isProgram ? 'bg-red-700' : 'bg-emerald-700',
          )}
        >
          <span>{label}</span>
          {sceneName && <span className="truncate font-normal opacity-90">· {sceneName}</span>}
        </span>
      </div>
    </div>
  );
}

/** Separate native window hosting live Multiview (great for a second monitor). */
export function MultiviewWindow() {
  const t = useT('canvas');
  const open = useRuntimeStore((state) => state.multiviewWindow);
  const setOpen = useRuntimeStore((state) => state.setMultiviewWindow);
  const stream = useRuntimeStore((state) => state.outputs.stream);
  const studioMode = useStudioStore((state) => state.studioMode);
  const resolution = useStudioStore((state) => state.settings.video.resolution);
  const theme = useStudioStore((state) => state.settings.ui.theme);
  const programScene = useStudioStore(activeScene);
  const previewScene = useStudioStore((state) =>
    state.studioMode ? state.scenes.find((scene) => scene.id === state.previewSceneId) : activeScene(state),
  );
  const { setStudioMode, takePreview, transition } = useStudioStore();
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const popupRef = useRef<Window | null>(null);

  useEffect(() => {
    if (!open) {
      if (popupRef.current && !popupRef.current.closed) popupRef.current.close();
      popupRef.current = null;
      setContainer(null);
      return;
    }

    const existing = popupRef.current;
    if (existing && !existing.closed) {
      existing.focus();
      return;
    }

    const popup = window.open('', 'streamlink-multiview', 'width=1200,height=760,resizable=yes');
    if (!popup) {
      useRuntimeStore.getState().notify('error', 'Could not open the Multiview window.');
      setOpen(false);
      return;
    }
    popupRef.current = popup;
    popup.document.title = 'Multiview — StreamLink Live';
    copyStyles(popup.document);
    popup.document.documentElement.className = document.documentElement.className;
    popup.document.documentElement.dataset.theme = document.documentElement.dataset.theme ?? 'dark';
    popup.document.body.className = 'm-0 h-screen overflow-hidden bg-well text-ink select-none';
    const root = popup.document.createElement('div');
    root.className = 'flex h-full flex-col';
    popup.document.body.innerHTML = '';
    popup.document.body.appendChild(root);
    setContainer(root);

    const onPopupClosed = () => {
      popupRef.current = null;
      setContainer(null);
      setOpen(false);
    };
    const onParentUnload = () => {
      if (!popup.closed) popup.close();
    };
    popup.addEventListener('beforeunload', onPopupClosed);
    window.addEventListener('beforeunload', onParentUnload);
    return () => {
      popup.removeEventListener('beforeunload', onPopupClosed);
      window.removeEventListener('beforeunload', onParentUnload);
      if (!popup.closed) popup.close();
      popupRef.current = null;
      setContainer(null);
    };
  }, [open, setOpen]);

  useEffect(() => {
    const popup = popupRef.current;
    if (!popup || popup.closed) return;
    popup.document.documentElement.dataset.theme = document.documentElement.dataset.theme ?? 'dark';
  }, [theme, container]);

  if (!container) return null;
  const live = isOutputActive(stream);
  const canvasSize = canvasSizeFor(resolution);
  const ratio = isPortraitResolution(resolution) ? '9:16' : '16:9';

  return createPortal(
    <>
      <header className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-line bg-panel px-3">
        <div className="flex items-center gap-2">
          <img src={logoMark} alt="" className="size-5 rounded" />
          <span className="font-semibold">{t('multiview')}</span>
          <span className="rounded bg-well px-1.5 py-0.5 text-xs text-muted">{ratio}</span>
          <span className="flex items-center gap-1.5 rounded bg-black/50 px-2 py-0.5 text-xs font-semibold text-white">
            <span className={cx('size-2 rounded-full', live ? 'bg-bad' : 'bg-muted')} />
            {live ? t('live') : t('ready')}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {studioMode && (
            <Button tone="primary" onClick={() => takePreview(transition.type)}>
              <ArrowRightLeft size={13} /> {t('takeLive')}
            </Button>
          )}
          <Button
            aria-pressed={studioMode}
            className={studioMode ? 'border-accent! bg-accent/20!' : undefined}
            onClick={() => setStudioMode(!studioMode)}
          >
            {t('studioMode')}
          </Button>
          <Button
            onClick={() => {
              const doc = popupRef.current?.document;
              if (!doc) return;
              if (doc.fullscreenElement) void doc.exitFullscreen();
              else void doc.documentElement.requestFullscreen();
            }}
          >
            <Maximize2 size={13} /> {t('fullScreen')}
          </Button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
        <div className="flex min-h-0 flex-[1.05] gap-3">
          <MultiviewMonitor kind="preview" label={t('preview')} sceneName={previewScene?.name ?? ''} canvasSize={canvasSize} />
          <MultiviewMonitor kind="program" label={t('program')} sceneName={programScene?.name ?? ''} canvasSize={canvasSize} />
        </div>
        <div className="flex min-h-0 flex-1 border-t border-line pt-2">
          <Multiview showPopout={false} />
        </div>
      </div>
    </>,
    container,
  );
}
