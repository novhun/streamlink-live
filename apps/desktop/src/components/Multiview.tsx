import { useEffect, useRef, useState } from 'react';
import { compositor } from '../lib/compositor';
import { canvasSizeFor, gridColumns, type Size } from '../lib/geometry';
import { useStudioStore } from '../store/useStudioStore';
import type { Scene } from '../types';
import { cx } from './ui';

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
    element.width = Math.max(1, Math.round(width * devicePixelRatio));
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
      <span className={cx('absolute bottom-0 left-0 flex max-w-full items-center gap-1.5 rounded-tr px-2 py-0.5 text-left text-xs font-medium', live ? 'bg-red-700' : next ? 'bg-emerald-700' : 'bg-black/70')}>
        {number <= 9 && <span className="opacity-70">{number}</span>}
        <span className="truncate">{scene.name}</span>
      </span>
    </button>
  );
}

/** All scenes, live. A click goes to the scene, or puts it in the preview in studio mode. */
export function Multiview() {
  const scenes = useStudioStore((state) => state.scenes);
  const resolution = useStudioStore((state) => state.settings.video.resolution);
  const canvasSize = canvasSizeFor(resolution);
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!frame.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  const columns = gridColumns(scenes.length, size.width, size.height, GAP, canvasSize);
  const rows = Math.ceil(scenes.length / columns);
  const width = Math.floor(
    Math.min((size.width - GAP * (columns - 1)) / columns, (((size.height - GAP * (rows - 1)) / rows) * canvasSize.width) / canvasSize.height),
  );
  return (
    <div role="group" aria-label="Multiview" className="min-h-0 flex-1 p-0.5">
      <div ref={frame} className="grid size-full place-content-center gap-2" style={{ gridTemplateColumns: `repeat(${columns}, auto)` }}>
        {width > 0 && scenes.map((scene, index) => <SceneTile key={scene.id} scene={scene} number={index + 1} width={width} canvasSize={canvasSize} />)}
      </div>
    </div>
  );
}
