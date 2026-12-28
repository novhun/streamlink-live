import { useRuntimeStore } from '../store/useRuntimeStore';
import { activeScene, useStudioStore } from '../store/useStudioStore';
import type { Scene, Source } from '../types';
import { cssFilterFor } from './effects';
import { CANVAS_HEIGHT, CANVAS_WIDTH, canvasSizeFor, type Fit, placeMedia, type Size } from './geometry';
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
  const { transform, effects } = source;
  if (!picture || transform.opacity <= 0) return;
  const { source: from, target: to } = placeMedia(picture, transform, transform.crop, FIT[source.type]);
  if (from.width <= 0 || from.height <= 0) return;

  // Drop shadow behind the source shape (drawn before clipping so the shadow extends outside).
  if (effects?.shadow) {
    context.save();
    context.globalAlpha = transform.opacity;
    context.shadowColor = 'rgba(0, 0, 0, 0.72)';
    context.shadowBlur = 28;
    context.shadowOffsetX = 0;
    context.shadowOffsetY = 10;
    context.fillStyle = '#000';
    context.beginPath();
    if (transform.radius > 0) context.roundRect(to.x, to.y, to.width, to.height, transform.radius);
    else context.rect(to.x, to.y, to.width, to.height);
    context.fill();
    context.restore();
  }

  context.save();
  context.globalAlpha = transform.opacity;
  if (transform.radius > 0) {
    context.beginPath();
    context.roundRect(to.x, to.y, to.width, to.height, transform.radius);
    context.clip();
  }
  const filter = cssFilterFor(effects);
  if (filter !== 'none') context.filter = filter;
  if (transform.flipH) {
    context.save();
    context.translate(to.x * 2 + to.width, 0);
    context.scale(-1, 1);
    context.drawImage(picture.image, from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height);
    context.restore();
  } else {
    context.drawImage(picture.image, from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height);
  }
  if (filter !== 'none') context.filter = 'none';

  if (effects && effects.vignette > 0) {
    const cx = to.x + to.width / 2;
    const cy = to.y + to.height / 2;
    const radius = Math.hypot(to.width, to.height) / 2;
    const gradient = context.createRadialGradient(cx, cy, radius * 0.35, cx, cy, radius);
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(1, `rgba(0, 0, 0, ${(effects.vignette / 100) * 0.85})`);
    context.fillStyle = gradient;
    context.fillRect(to.x, to.y, to.width, to.height);
  }
  context.restore();

  if (effects && effects.borderWidth > 0) {
    context.save();
    context.globalAlpha = transform.opacity;
    context.strokeStyle = effects.borderColor;
    context.lineWidth = effects.borderWidth;
    const inset = effects.borderWidth / 2;
    context.beginPath();
    if (transform.radius > 0) {
      context.roundRect(to.x + inset, to.y + inset, Math.max(0, to.width - effects.borderWidth), Math.max(0, to.height - effects.borderWidth), Math.max(0, transform.radius - inset));
    } else {
      context.rect(to.x + inset, to.y + inset, Math.max(0, to.width - effects.borderWidth), Math.max(0, to.height - effects.borderWidth));
    }
    context.stroke();
    context.restore();
  }
}

function drawScene(context: CanvasRenderingContext2D, scene: Scene | undefined, size: Size): void {
  context.fillStyle = '#000';
  context.fillRect(0, 0, size.width, size.height);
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
    this.syncSize(canvasSizeFor(useStudioStore.getState().settings.video.resolution));
    const ticker = new Ticker(() => this.tick());
    useStudioStore.subscribe((state) => state.settings.video.fps, (fps) => ticker.setRate(fps), { fireImmediately: true });
    useStudioStore.subscribe(
      (state) => state.settings.video.resolution,
      (resolution) => this.syncSize(canvasSizeFor(resolution)),
    );
  }

  private syncSize(size: Size): void {
    for (const surface of [this.program, this.preview, this.incoming]) {
      if (surface.canvas.width !== size.width || surface.canvas.height !== size.height) {
        surface.canvas.width = size.width;
        surface.canvas.height = size.height;
      }
    }
    this.program.context.imageSmoothingQuality = 'high';
  }

  /** Calls the viewer after each frame. */
  watch(viewer: () => void): () => void {
    this.viewers.add(viewer);
    return () => this.viewers.delete(viewer);
  }

  /** Draws any scene into a small canvas, for the multiview. */
  drawThumbnail(context: CanvasRenderingContext2D, scene: Scene): void {
    const size = canvasSizeFor(useStudioStore.getState().settings.video.resolution);
    const { width, height } = context.canvas;
    context.setTransform(width / size.width, 0, 0, height / size.height, 0, 0);
    drawScene(context, scene, size);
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
    const size = canvasSizeFor(state.settings.video.resolution);
    this.syncSize(size);
    const { context } = this.program;
    const scene = activeScene(state);
    const { running } = state;
    const progress = running ? (now - running.startedAt) / running.duration : 1;
    if (running && progress < 1) {
      drawScene(context, state.scenes.find((item) => item.id === running.fromSceneId), size);
      drawScene(this.incoming.context, scene, size);
      context.globalAlpha = Math.max(0, progress);
      context.drawImage(this.incoming.canvas, 0, 0);
      context.globalAlpha = 1;
    } else {
      drawScene(context, scene, size);
      if (running) state.finishTransition();
    }
    if (state.studioMode) {
      drawScene(this.preview.context, state.scenes.find((item) => item.id === state.previewSceneId), size);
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
