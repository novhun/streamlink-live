import type { TextSettings } from '../types';

export interface TextLayout {
  lines: string[];
  width: number;
  height: number;
  lineHeight: number;
  padding: number;
  font: string;
}

const LINE_HEIGHT = 1.25;
const PADDING = 0.3;
let measuring: CanvasRenderingContext2D | null = null;

export function layoutText(settings: TextSettings): TextLayout {
  measuring ??= document.createElement('canvas').getContext('2d');
  if (!measuring) throw new Error('Text can’t be drawn: no 2D canvas');
  const font = `${settings.bold ? '700' : '400'} ${settings.fontSize}px ${settings.fontFamily}`;
  measuring.font = font;
  const lines = (settings.text || ' ').split('\n');
  const context = measuring;
  const padding = Math.round(settings.fontSize * PADDING);
  const lineHeight = Math.round(settings.fontSize * LINE_HEIGHT);
  const widest = Math.max(...lines.map((line) => context.measureText(line).width), 1);
  return {
    lines,
    font,
    padding,
    lineHeight,
    width: Math.ceil(widest) + padding * 2,
    height: lines.length * lineHeight + padding * 2,
  };
}

const rendered = new WeakMap<TextSettings, HTMLCanvasElement>();

/** Draws the text once per settings object. The store replaces the object on each change. */
export function renderText(settings: TextSettings): HTMLCanvasElement {
  const cached = rendered.get(settings);
  if (cached) return cached;
  const layout = layoutText(settings);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const context = canvas.getContext('2d');
  if (context) {
    if (settings.background) {
      context.fillStyle = settings.background;
      context.beginPath();
      context.roundRect(0, 0, layout.width, layout.height, layout.padding * 0.6);
      context.fill();
    }
    context.font = layout.font;
    context.fillStyle = settings.color;
    context.textAlign = settings.align;
    context.textBaseline = 'middle';
    const x = { left: layout.padding, center: layout.width / 2, right: layout.width - layout.padding }[settings.align];
    layout.lines.forEach((line, index) => {
      context.fillText(line, x, layout.padding + layout.lineHeight * (index + 0.5));
    });
  }
  rendered.set(settings, canvas);
  return canvas;
}
