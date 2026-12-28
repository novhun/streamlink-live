import { describe, expect, it } from 'vitest';
import { cropBox, fitToCanvas, freeSpot, gridColumns, handleAt, moveBox, NO_CROP, placeMedia, resizeBox } from '../src/lib/geometry';
import type { Transform } from '../src/types';

const box = { x: 100, y: 100, width: 400, height: 200 };
const transform: Transform = { ...box, crop: { ...NO_CROP }, opacity: 1, flipH: false, radius: 0 };

describe('placeMedia', () => {
  it('fills the box with a tall phone picture, from its middle', () => {
    const { source, target } = placeMedia({ width: 1080, height: 1920 }, box, NO_CROP, 'cover');
    expect(target).toEqual(box);
    expect(source).toEqual({ x: 0, y: 690, width: 1080, height: 540 });
  });
  it('shows all of a window without stretching it', () => {
    const { target } = placeMedia({ width: 1000, height: 1000 }, box, NO_CROP, 'contain');
    expect(target).toEqual({ x: 200, y: 100, width: 200, height: 200 });
  });
});

describe('resizeBox', () => {
  it('keeps the shape at a corner, and the opposite corner in place', () => {
    const next = resizeBox(box, 'nw', -200, 0, false);
    expect(next).toEqual({ x: -100, y: 0, width: 600, height: 300 });
    expect([next.x + next.width, next.y + next.height]).toEqual([500, 300]);
  });
  it('stretches one side at an edge', () => {
    expect(resizeBox(box, 'e', 50, 999, false)).toEqual({ ...box, width: 450 });
  });
  it('never collapses or turns inside out', () => {
    for (const handle of ['nw', 'se', 'e', 'n'] as const) {
      const next = resizeBox(box, handle, handle === 'nw' || handle === 'n' ? 5000 : -5000, handle === 'se' ? -5000 : 5000, false);
      expect(Math.min(next.width, next.height)).toBeGreaterThanOrEqual(24);
    }
  });
});

describe('cropBox', () => {
  it('hides a side without moving the rest of the picture', () => {
    const next = cropBox(transform, 'w', 100, 0);
    expect(next.crop.left).toBeCloseTo(0.25);
    expect(next).toMatchObject({ x: 200, width: 300, height: 200 });
    // Dragging back restores the picture.
    expect(cropBox({ ...transform, ...next }, 'w', -100, 0)).toMatchObject({ x: 100, width: 400, crop: NO_CROP });
  });
});

it('snaps to the edges and the middle', () => {
  expect(moveBox(box, -95, 0, 10).x).toBe(0);
  expect(moveBox(box, 665, 0, 10).x).toBe(760);
  expect(moveBox(box, -95, 0, 0).x).toBe(5);
});

it('prefers corners on a small box', () => {
  expect(handleAt({ x: 100, y: 100 }, { x: 100, y: 100, width: 10, height: 10 }, 12)).toBe('nw');
});

it('fits any shape to the canvas', () => {
  expect(fitToCanvas(4 / 3)).toEqual({ x: 240, y: 0, width: 1440, height: 1080 });
  expect(fitToCanvas(32 / 9)).toEqual({ x: 0, y: 270, width: 1920, height: 540 });
});

it('chooses the grid with the largest tiles', () => {
  expect(gridColumns(5, 840, 240, 8)).toBe(3);
  expect(gridColumns(5, 1600, 160, 8)).toBe(5);
  expect(gridColumns(1, 100, 100, 8)).toBe(1);
  expect(gridColumns(4, 0, 0, 8)).toBe(1);
});

it('puts a new camera beside the ones already there', () => {
  const box = { x: 1400, y: 760, width: 480, height: 270 };
  expect(freeSpot(box, [])).toEqual({ x: 1400, y: 760 });
  expect(freeSpot(box, [box])).toEqual({ x: 900, y: 760 });
  const row = [box, { ...box, x: 900 }, { ...box, x: 400 }];
  expect(freeSpot(box, row)).toEqual({ x: 1400, y: 470 });
});
