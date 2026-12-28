import type { AnimationType, EffectPreset, SourceEffects } from '../types';

export const DEFAULT_EFFECTS: SourceEffects = {
  preset: 'none',
  brightness: 100,
  contrast: 100,
  saturate: 100,
  hueRotate: 0,
  blur: 0,
  grayscale: 0,
  sepia: 0,
  invert: 0,
  vignette: 0,
  borderWidth: 0,
  borderColor: '#38bdf8',
  shadow: false,
  lightSweep: false,
  lightSweepColor: '#ffffff',
  lightSweepAngle: 30,
  lightSweepWidth: 22,
  lightSweepIntensity: 75,
  lightSweepSpeed: 1,
  animation: 'none',
  animationSpeed: 1,
  animationIntensity: 50,
};

export const ANIMATION_TYPES: readonly AnimationType[] = [
  'none',
  'float',
  'pulse',
  'bounce',
  'shake',
  'spin',
  'swing',
  'slideLeft',
  'slideRight',
  'fadeLoop',
];

export interface EffectPresetDef {
  id: EffectPreset;
  label: string;
  values: Partial<SourceEffects>;
}

export const EFFECT_PRESETS: readonly EffectPresetDef[] = [
  { id: 'none', label: 'None', values: {} },
  { id: 'vivid', label: 'Vivid', values: { brightness: 106, contrast: 115, saturate: 135 } },
  { id: 'warm', label: 'Warm', values: { brightness: 104, saturate: 118, sepia: 22, hueRotate: -6 } },
  { id: 'cool', label: 'Cool', values: { contrast: 108, saturate: 112, hueRotate: 14 } },
  { id: 'cinema', label: 'Cinema', values: { contrast: 122, saturate: 88, vignette: 45 } },
  { id: 'bw', label: 'B&W', values: { grayscale: 100, contrast: 118 } },
  { id: 'vintage', label: 'Vintage', values: { contrast: 92, saturate: 78, sepia: 45, vignette: 35 } },
  { id: 'soft', label: 'Soft Glow', values: { brightness: 108, contrast: 94, blur: 1 } },
  { id: 'neon', label: 'Neon Frame', values: { contrast: 110, saturate: 120, borderWidth: 6, borderColor: '#38bdf8', shadow: true } },
  { id: 'lightSweep', label: 'CC Light Sweep', values: { lightSweep: true, lightSweepColor: '#ffffff', lightSweepAngle: 30, lightSweepWidth: 22, lightSweepIntensity: 80, lightSweepSpeed: 1 } },
];

export function presetEffects(id: EffectPreset): SourceEffects {
  const found = EFFECT_PRESETS.find((preset) => preset.id === id);
  return { ...DEFAULT_EFFECTS, ...found?.values, preset: id };
}

export function hasActiveEffects(effects: SourceEffects | undefined): boolean {
  if (!effects) return false;
  return (
    effects.brightness !== 100 ||
    effects.contrast !== 100 ||
    effects.saturate !== 100 ||
    effects.hueRotate !== 0 ||
    effects.blur !== 0 ||
    effects.grayscale !== 0 ||
    effects.sepia !== 0 ||
    effects.invert !== 0 ||
    effects.vignette !== 0 ||
    effects.borderWidth > 0 ||
    effects.shadow ||
    effects.lightSweep ||
    (effects.animation !== undefined && effects.animation !== 'none')
  );
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return `rgba(255, 255, 255, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function cssFilterFor(effects: SourceEffects | undefined): string {
  if (!effects) return 'none';
  const parts: string[] = [];
  if (effects.brightness !== 100) parts.push(`brightness(${effects.brightness}%)`);
  if (effects.contrast !== 100) parts.push(`contrast(${effects.contrast}%)`);
  if (effects.saturate !== 100) parts.push(`saturate(${effects.saturate}%)`);
  if (effects.hueRotate !== 0) parts.push(`hue-rotate(${effects.hueRotate}deg)`);
  if (effects.blur > 0) parts.push(`blur(${effects.blur}px)`);
  if (effects.grayscale > 0) parts.push(`grayscale(${effects.grayscale}%)`);
  if (effects.sepia > 0) parts.push(`sepia(${effects.sepia}%)`);
  if (effects.invert > 0) parts.push(`invert(${effects.invert}%)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}
