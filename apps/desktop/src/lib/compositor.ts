import { useRuntimeStore } from '../store/useRuntimeStore';
import { activeScene, useStudioStore } from '../store/useStudioStore';
import type { Scene, Source, SourceEffects } from '../types';
import { cssFilterFor, hexToRgba } from './effects';
import { CANVAS_HEIGHT, CANVAS_WIDTH, canvasSizeFor, type Fit, placeMedia, type Rect, type Size } from './geometry';
import { mediaManager, type Picture } from './media';
import { renderText } from './text';
import { Ticker } from './ticker';

const MAX_NEST_DEPTH = 6;
let sweepSurface: { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null = null;
const nestedPool: ({ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | undefined)[] = [];

function getNestedSurface(depth: number, size: Size): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
  let surface = nestedPool[depth];
  if (!surface) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: true });
    if (!context) return null;
    surface = { canvas, context };
    nestedPool[depth] = surface;
  }
  if (surface.canvas.width !== size.width || surface.canvas.height !== size.height) {
    surface.canvas.width = size.width;
    surface.canvas.height = size.height;
  }
  return surface;
}

function getSweepSurface(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null {
  const w = Math.max(1, Math.ceil(width));
  const h = Math.max(1, Math.ceil(height));
  if (!sweepSurface) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) return null;
    sweepSurface = { canvas, context };
  }
  if (sweepSurface.canvas.width !== w || sweepSurface.canvas.height !== h) {
    sweepSurface.canvas.width = w;
    sweepSurface.canvas.height = h;
  }
  return sweepSurface;
}

/** Draws an After Effects-style CC Light Sweep masked to the source's alpha channel. */
function drawLightSweep(
  context: CanvasRenderingContext2D,
  picture: Picture,
  from: Rect,
  to: Rect,
  flipH: boolean,
  effects: SourceEffects,
  now: number,
): void {
  const speed = Math.max(0.1, effects.lightSweepSpeed || 1);
  const cycleMs = 2600 / speed;
  const phase = (now % cycleMs) / cycleMs;
  // Sweep smoothly during the first 58% of each cycle, then pause briefly before repeating.
  const activeSpan = 0.58;
  if (phase > activeSpan) return;
  const t = phase / activeSpan;
  // Smooth ease-in-out
  const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

  const surface = getSweepSurface(to.width, to.height);
  if (!surface) return;
  const { canvas: offCanvas, context: off } = surface;
  const w = offCanvas.width;
  const h = offCanvas.height;

  const angleRad = ((effects.lightSweepAngle ?? 30) * Math.PI) / 180;
  const dirX = Math.cos(angleRad);
  const dirY = Math.sin(angleRad);
  const diag = Math.hypot(w, h);
  const bandHalf = (diag * Math.max(5, effects.lightSweepWidth ?? 22)) / 200;
  const travel = diag * 0.65 + bandHalf;
  const pos = -travel + eased * (travel * 2);

  const cx = w / 2 + dirX * pos;
  const cy = h / 2 + dirY * pos;
  const gx0 = cx - dirX * bandHalf;
  const gy0 = cy - dirY * bandHalf;
  const gx1 = cx + dirX * bandHalf;
  const gy1 = cy + dirY * bandHalf;

  const alpha = Math.min(1, Math.max(0, (effects.lightSweepIntensity ?? 75) / 100));
  const color = effects.lightSweepColor || '#ffffff';

  off.save();
  off.globalCompositeOperation = 'source-over';
  off.clearRect(0, 0, w, h);

  const gradient = off.createLinearGradient(gx0, gy0, gx1, gy1);
  gradient.addColorStop(0, hexToRgba(color, 0));
  gradient.addColorStop(0.32, hexToRgba(color, alpha * 0.4));
  gradient.addColorStop(0.5, hexToRgba('#ffffff', Math.min(1, alpha * 1.05)));
  gradient.addColorStop(0.68, hexToRgba(color, alpha * 0.4));
  gradient.addColorStop(1, hexToRgba(color, 0));
  off.fillStyle = gradient;
  off.fillRect(0, 0, w, h);

  // Mask strictly to the source's visible pixels (handles transparent PNG logos & text cleanly).
  off.globalCompositeOperation = 'destination-in';
  if (flipH) {
    off.translate(w, 0);
    off.scale(-1, 1);
  }
  off.drawImage(picture.image, from.x, from.y, from.width, from.height, 0, 0, w, h);
  off.restore();

  context.save();
  context.globalCompositeOperation = 'screen';
  context.drawImage(offCanvas, to.x, to.y, to.width, to.height);
  context.restore();
}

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
  media: 'contain',
  text: 'stretch',
  browser: 'stretch',
  scene: 'stretch',
};

interface AnimationDelta {
  dx: number;
  dy: number;
  scale: number;
  rotation: number;
  opacityMul: number;
}

const NO_ANIM: AnimationDelta = { dx: 0, dy: 0, scale: 1, rotation: 0, opacityMul: 1 };

export function computeAnimation(effects: SourceEffects | undefined, box: Rect, canvas: Size, now: number): AnimationDelta {
  const kind = effects?.animation;
  if (!kind || kind === 'none') return NO_ANIM;
  const speed = Math.max(0.1, effects.animationSpeed || 1);
  const strength = Math.max(0.1, Math.min(1, (effects.animationIntensity ?? 50) / 100));
  const t = (now / 1000) * speed;

  switch (kind) {
    case 'float':
      return { ...NO_ANIM, dy: Math.sin(t * 2.4) * (28 * strength) };
    case 'pulse':
      return { ...NO_ANIM, scale: 1 + Math.sin(t * 3.0) * (0.14 * strength) };
    case 'bounce': {
      const wave = Math.abs(Math.sin(t * 3.2));
      return { ...NO_ANIM, dy: -wave * (48 * strength), scale: 1 + (1 - wave) * (0.04 * strength) };
    }
    case 'shake':
      return {
        ...NO_ANIM,
        dx: Math.sin(t * 28) * (12 * strength),
        dy: Math.cos(t * 23) * (6 * strength),
        rotation: Math.sin(t * 25) * (0.05 * strength),
      };
    case 'spin':
      return { ...NO_ANIM, rotation: (t * Math.PI * 0.8 * (0.5 + strength)) % (Math.PI * 2) };
    case 'swing':
      return { ...NO_ANIM, rotation: Math.sin(t * 2.5) * (0.28 * strength) };
    case 'slideLeft': {
      const span = canvas.width + box.width;
      const offset = ((t * (180 + 260 * strength)) % span);
      return { ...NO_ANIM, dx: canvas.width - box.x - offset };
    }
    case 'slideRight': {
      const span = canvas.width + box.width;
      const offset = ((t * (180 + 260 * strength)) % span);
      return { ...NO_ANIM, dx: -box.x - box.width + offset };
    }
    case 'fadeLoop':
      return { ...NO_ANIM, opacityMul: 1 - strength * 0.85 * ((1 - Math.cos(t * 2.6)) / 2) };
    default:
      return NO_ANIM;
  }
}

function pictureOf(
  source: Source,
  scenes: readonly Scene[],
  size: Size,
  now: number,
  visited: ReadonlySet<string>,
  depth: number,
): Picture | null {
  if (source.type === 'text') {
    const canvas = renderText(source.settings);
    return { image: canvas, width: canvas.width, height: canvas.height };
  }
  if (source.type === 'scene') {
    const targetId = source.settings.sceneId;
    if (!targetId || depth >= MAX_NEST_DEPTH || visited.has(targetId)) return null;
    const nested = scenes.find((item) => item.id === targetId);
    if (!nested) return null;
    const surface = getNestedSurface(depth, size);
    if (!surface) return null;
    surface.context.setTransform(1, 0, 0, 1, 0, 0);
    surface.context.clearRect(0, 0, size.width, size.height);
    const nextVisited = new Set(visited);
    nextVisited.add(nested.id);
    for (const child of nested.sources.toReversed()) {
      if (child.visible) drawSource(surface.context, child, scenes, size, now, nextVisited, depth + 1);
    }
    return { image: surface.canvas, width: size.width, height: size.height };
  }
  return mediaManager.pictureFor(source);
}

function drawSource(
  context: CanvasRenderingContext2D,
  source: Source,
  scenes: readonly Scene[],
  size: Size,
  now: number,
  visited: ReadonlySet<string>,
  depth: number,
): void {
  const picture = pictureOf(source, scenes, size, now, visited, depth);
  const { transform, effects } = source;
  if (!picture || transform.opacity <= 0) return;
  const { source: from, target: to } = placeMedia(picture, transform, transform.crop, FIT[source.type]);
  if (from.width <= 0 || from.height <= 0) return;

  const anim = computeAnimation(effects, to, size, now);
  const effectiveOpacity = transform.opacity * anim.opacityMul;
  if (effectiveOpacity <= 0) return;

  const hasMotion = anim.dx !== 0 || anim.dy !== 0 || anim.scale !== 1 || anim.rotation !== 0;
  if (hasMotion) {
    const cx = to.x + to.width / 2;
    const cy = to.y + to.height / 2;
    context.save();
    context.translate(cx + anim.dx, cy + anim.dy);
    if (anim.rotation !== 0) context.rotate(anim.rotation);
    if (anim.scale !== 1) context.scale(anim.scale, anim.scale);
    context.translate(-cx, -cy);
  }

  // Drop shadow behind the source shape (drawn before clipping so the shadow extends outside).
  if (effects?.shadow) {
    context.save();
    context.globalAlpha = effectiveOpacity;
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
  context.globalAlpha = effectiveOpacity;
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
  if (effects?.lightSweep) {
    drawLightSweep(context, picture, from, to, transform.flipH, effects, now);
  }
  context.restore();

  if (effects && effects.borderWidth > 0) {
    context.save();
    context.globalAlpha = effectiveOpacity;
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

  if (hasMotion) {
    context.restore();
  }
}

function drawScene(context: CanvasRenderingContext2D, scene: Scene | undefined, scenes: readonly Scene[], size: Size, now: number): void {
  context.fillStyle = '#000';
  context.fillRect(0, 0, size.width, size.height);
  if (!scene) return;
  const visited = new Set<string>([scene.id]);
  for (const source of scene.sources.toReversed()) {
    if (source.visible) drawSource(context, source, scenes, size, now, visited, 0);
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
    const state = useStudioStore.getState();
    const size = canvasSizeFor(state.settings.video.resolution);
    const { width, height } = context.canvas;
    context.setTransform(width / size.width, 0, 0, height / size.height, 0, 0);
    drawScene(context, scene, state.scenes, size, performance.now());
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
      drawScene(context, state.scenes.find((item) => item.id === running.fromSceneId), state.scenes, size, now);
      drawScene(this.incoming.context, scene, state.scenes, size, now);
      context.globalAlpha = Math.max(0, progress);
      context.drawImage(this.incoming.canvas, 0, 0);
      context.globalAlpha = 1;
    } else {
      drawScene(context, scene, state.scenes, size, now);
      if (running) state.finishTransition();
    }
    if (state.studioMode) {
      drawScene(this.preview.context, state.scenes.find((item) => item.id === state.previewSceneId), state.scenes, size, now);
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
