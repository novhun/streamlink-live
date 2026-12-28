import { useRuntimeStore } from '../store/useRuntimeStore';
import { activeScene, useStudioStore } from '../store/useStudioStore';
import type { Scene, Source } from '../types';
import { CANVAS_HEIGHT, CANVAS_WIDTH, type Fit, placeMedia } from './geometry';
import { mediaManager, type Picture } from './media';
import { renderText } from './text';
import { Ticker } from './ticker';

function createCanvas(): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('This computer can’t create a 2D canvas.');
  return { canvas, context };
}

const FIT: Record<Source['type'], Fit> = {
  display: 'contain',
  window: 'contain',
  wificam: 'cover',
  ipcam: 'cover',
  webcam: 'cover',
  image: 'stretch',
  text: 'stretch',
  browser: 'stretch',
};

function pictureOf(source: Source): Picture | null {
  if (source.type !== 'text') return mediaManager.pictureFor(source);
  const canvas = renderText(source.settings);
  return { image: canvas, width: canvas.width, height: canvas.height };
}

function drawSource(context: CanvasRenderingContext2D, source: Source): void {
  const picture = pictureOf(source);
  const { transform } = source;
  if (!picture || transform.opacity <= 0) return;
  const { source: from, target: to } = placeMedia(picture, transform, transform.crop, FIT[source.type]);
  if (from.width <= 0 || from.height <= 0) return;
  context.save();
  context.globalAlpha = transform.opacity;
  if (transform.radius > 0) {
    context.beginPath();
    context.roundRect(to.x, to.y, to.width, to.height, transform.radius);
    context.clip();
  }
  if (transform.flipH) {
    context.translate(to.x * 2 + to.width, 0);
    context.scale(-1, 1);
  }
  context.drawImage(picture.image, from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height);
  context.restore();
}

function drawScene(context: CanvasRenderingContext2D, scene: Scene | undefined): void {
  context.fillStyle = '#000';
  context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  for (const source of scene?.sources.toReversed() ?? []) {
    if (source.visible) drawSource(context, source);
  }
}

/** Draws the programme, which is what goes out, and the studio mode preview. */
class Compositor {
  readonly program = createCanvas();
  readonly preview = createCanvas();
  private readonly incoming = createCanvas();
  private readonly viewers = new Set<() => void>();
  private lastTick = 0;
  private frames = 0;
  private skipped = 0;
  private countedSince = performance.now();

  start(): void {
    this.program.context.imageSmoothingQuality = 'high';
    const ticker = new Ticker(() => this.tick());
    useStudioStore.subscribe((state) => state.settings.video.fps, (fps) => ticker.setRate(fps), { fireImmediately: true });
  }

  /** Calls the viewer after each frame. */
  watch(viewer: () => void): () => void {
    this.viewers.add(viewer);
    return () => this.viewers.delete(viewer);
  }

  /** Draws any scene into a small canvas, for the multiview. */
  drawThumbnail(context: CanvasRenderingContext2D, scene: Scene): void {
    const { width, height } = context.canvas;
    context.setTransform(width / CANVAS_WIDTH, 0, 0, height / CANVAS_HEIGHT, 0, 0);
    drawScene(context, scene);
  }

  private tick(): void {
    const now = performance.now();
    const interval = 1000 / useStudioStore.getState().settings.video.fps;
    const elapsed = now - this.lastTick;
    if (this.lastTick) this.skipped += Math.max(0, Math.round(elapsed / interval) - 1);
    this.lastTick = now;
    this.render(now);
    this.viewers.forEach((viewer) => viewer());
    this.frames += 1;
    this.report(now);
  }

  private render(now: number): void {
    const state = useStudioStore.getState();
    const { context } = this.program;
    const scene = activeScene(state);
    const { running } = state;
    const progress = running ? (now - running.startedAt) / running.duration : 1;
    if (running && progress < 1) {
      drawScene(context, state.scenes.find((item) => item.id === running.fromSceneId));
      drawScene(this.incoming.context, scene);
      context.globalAlpha = Math.max(0, progress);
      context.drawImage(this.incoming.canvas, 0, 0);
      context.globalAlpha = 1;
    } else {
      drawScene(context, scene);
      if (running) state.finishTransition();
    }
    if (state.studioMode) {
      drawScene(this.preview.context, state.scenes.find((item) => item.id === state.previewSceneId));
    }
  }

  private report(now: number): void {
    const elapsed = now - this.countedSince;
    if (elapsed < 1000) return;
    const { skipped } = this;
    useRuntimeStore.setState((state) => ({
      renderFps: Math.round((this.frames * 10_000) / elapsed) / 10,
      skippedFrames: state.skippedFrames + skipped,
    }));
    this.frames = this.skipped = 0;
    this.countedSince = now;
  }
}

export const compositor = new Compositor();
