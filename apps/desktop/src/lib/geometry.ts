import type { Crop, Resolution, Transform } from '../types';

export const CANVAS_WIDTH = 1920;
export const CANVAS_HEIGHT = 1080;
const MIN_SIZE = 24;
const MAX_CROP = 0.95;

export interface Size {
  width: number;
  height: number;
}

export const LANDSCAPE_CANVAS: Size = { width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
export const PORTRAIT_CANVAS: Size = { width: CANVAS_HEIGHT, height: CANVAS_WIDTH };

export function isPortraitResolution(resolution: Resolution): boolean {
  const [width = CANVAS_WIDTH, height = CANVAS_HEIGHT] = resolution.split('x').map(Number);
  return height > width;
}

export function canvasSizeFor(resolution: Resolution): Size {
  return isPortraitResolution(resolution) ? PORTRAIT_CANVAS : LANDSCAPE_CANVAS;
}

export function toggleResolutionOrientation(resolution: Resolution): Resolution {
  const map: Record<Resolution, Resolution> = {
    '1920x1080': '1080x1920',
    '1280x720': '720x1280',
    '1080x1920': '1920x1080',
    '720x1280': '1280x720',
  };
  return map[resolution];
}

export function remapBoxForCanvas(box: Rect, from: Size, to: Size): Rect {
  if (from.width === to.width && from.height === to.height) return box;
  const fullCover = box.width >= from.width * 0.95 && box.height >= from.height * 0.95 && Math.abs(box.x) <= 20 && Math.abs(box.y) <= 20;
  if (fullCover) return { x: 0, y: 0, width: to.width, height: to.height };
  const aspect = box.width / Math.max(1, box.height);
  const relCx = (box.x + box.width / 2) / from.width;
  const relCy = (box.y + box.height / 2) / from.height;
  const relW = box.width / from.width;
  const maxW = to.width * Math.min(1, relW);
  const maxH = to.height * 0.85;
  let width = Math.max(MIN_SIZE, maxW);
  let height = width / aspect;
  if (height > maxH) {
    height = maxH;
    width = height * aspect;
  }
  const x = clamp(relCx * to.width - width / 2, 0, Math.max(0, to.width - width));
  const y = clamp(relCy * to.height - height / 2, 0, Math.max(0, to.height - height));
  return { x, y, width, height };
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export type Fit = 'stretch' | 'contain' | 'cover';

export const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 };

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Where to read from in the media, and where to draw it in the box. */
export function placeMedia(
  media: { width: number; height: number },
  box: Rect,
  crop: Crop,
  fit: Fit,
): { source: Rect; target: Rect } {
  const source: Rect = {
    x: media.width * crop.left,
    y: media.height * crop.top,
    width: media.width * (1 - crop.left - crop.right),
    height: media.height * (1 - crop.top - crop.bottom),
  };
  const target: Rect = { x: box.x, y: box.y, width: box.width, height: box.height };
  if (fit === 'cover') {
    const scale = Math.max(box.width / source.width, box.height / source.height);
    const width = box.width / scale;
    const height = box.height / scale;
    source.x += (source.width - width) / 2;
    source.y += (source.height - height) / 2;
    source.width = width;
    source.height = height;
  } else if (fit === 'contain') {
    const scale = Math.min(box.width / source.width, box.height / source.height);
    target.width = source.width * scale;
    target.height = source.height * scale;
    target.x += (box.width - target.width) / 2;
    target.y += (box.height - target.height) / 2;
  }
  return { source, target };
}

export function fitToCanvas(aspect: number, canvas: Size = LANDSCAPE_CANVAS): Rect {
  const width = Math.min(canvas.width, canvas.height * aspect);
  const height = width / aspect;
  return { x: (canvas.width - width) / 2, y: (canvas.height - height) / 2, width, height };
}

/** Moves a new box left, then up, until it doesn't start where another one does. */
export function freeSpot({ x, y, width, height }: Rect, others: Rect[], gap = 20): Point {
  for (let top = y; top >= 0; top -= height + gap) {
    for (let left = x; left >= 0; left -= width + gap) {
      if (!others.some((other) => Math.abs(other.x - left) < width / 2 && Math.abs(other.y - top) < height / 2)) return { x: left, y: top };
    }
  }
  return { x, y };
}

/** The number of columns that makes canvas-shaped tiles as large as possible. */
export function gridColumns(count: number, width: number, height: number, gap: number, canvas: Size = LANDSCAPE_CANVAS): number {
  let best = { columns: 1, tile: 0 };
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    const byWidth = (width - gap * (columns - 1)) / columns;
    const byHeight = (((height - gap * (rows - 1)) / rows) * canvas.width) / canvas.height;
    const tile = Math.min(byWidth, byHeight);
    if (tile > best.tile) best = { columns, tile };
  }
  return best.columns;
}

export function handlePosition(box: Rect, handle: Handle): Point {
  const x = handle.includes('w') ? box.x : handle.includes('e') ? box.x + box.width : box.x + box.width / 2;
  const y = handle.includes('n') ? box.y : handle.includes('s') ? box.y + box.height : box.y + box.height / 2;
  return { x, y };
}

export function handleAt(point: Point, box: Rect, reach: number): Handle | null {
  // Corners first: on a small box they overlap the edges.
  const ordered: Handle[] = ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'];
  return (
    ordered.find((handle) => {
      const at = handlePosition(box, handle);
      return Math.abs(at.x - point.x) <= reach && Math.abs(at.y - point.y) <= reach;
    }) ?? null
  );
}

export function contains(box: Rect, point: Point): boolean {
  return point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;
}

/** Snaps an axis when its start, middle or end is near the canvas's. */
function snapAxis(start: number, size: number, limit: number, reach: number): number {
  const candidates = [0, (limit - size) / 2, limit - size];
  return candidates.find((candidate) => Math.abs(candidate - start) <= reach) ?? start;
}

export function moveBox(box: Rect, dx: number, dy: number, snap: number, canvas: Size = LANDSCAPE_CANVAS): Rect {
  return {
    ...box,
    x: snapAxis(box.x + dx, box.width, canvas.width, snap),
    y: snapAxis(box.y + dy, box.height, canvas.height, snap),
  };
}

/** Corners keep the aspect ratio, unless `free`. Edges stretch one side. */
export function resizeBox(box: Rect, handle: Handle, dx: number, dy: number, free: boolean): Rect {
  const west = handle.includes('w');
  const north = handle.includes('n');
  const horizontal = west || handle.includes('e');
  const vertical = north || handle.includes('s');
  let width = horizontal ? Math.max(MIN_SIZE, box.width + (west ? -dx : dx)) : box.width;
  let height = vertical ? Math.max(MIN_SIZE, box.height + (north ? -dy : dy)) : box.height;
  if (horizontal && vertical && !free) {
    const smallest = MIN_SIZE / Math.min(box.width, box.height);
    const scale = Math.max(width / box.width, height / box.height, smallest);
    width = box.width * scale;
    height = box.height * scale;
  }
  return {
    x: west ? box.x + box.width - width : box.x,
    y: north ? box.y + box.height - height : box.y,
    width,
    height,
  };
}

/** Moves an edge of the box and hides that part of the media, without scaling the rest. */
export function cropBox(transform: Transform, handle: Handle, dx: number, dy: number): Pick<Transform, 'x' | 'y' | 'width' | 'height' | 'crop'> {
  const { crop } = transform;
  const fullWidth = transform.width / (1 - crop.left - crop.right);
  const fullHeight = transform.height / (1 - crop.top - crop.bottom);
  const next = { ...crop };
  if (handle.includes('w')) next.left = clamp(crop.left + dx / fullWidth, 0, MAX_CROP - crop.right);
  if (handle.includes('e')) next.right = clamp(crop.right - dx / fullWidth, 0, MAX_CROP - crop.left);
  if (handle.includes('n')) next.top = clamp(crop.top + dy / fullHeight, 0, MAX_CROP - crop.bottom);
  if (handle.includes('s')) next.bottom = clamp(crop.bottom - dy / fullHeight, 0, MAX_CROP - crop.top);
  return {
    crop: next,
    x: transform.x + (next.left - crop.left) * fullWidth,
    y: transform.y + (next.top - crop.top) * fullHeight,
    width: fullWidth * (1 - next.left - next.right),
    height: fullHeight * (1 - next.top - next.bottom),
  };
}
