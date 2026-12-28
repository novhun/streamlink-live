import { describe, expect, it } from 'vitest';
import { LOCALES, translate, type LangNamespace } from '../src/lang/core';
import { ANIMATION_TYPES, DEFAULT_EFFECTS, hasActiveEffects } from '../src/lib/effects';
import { wouldCycleScene } from '../src/lib/sceneGraph';
import { resolveTheme } from '../src/lib/theme';
import type { Scene } from '../src/types';

const NAMESPACES: LangNamespace[] = [
  'common',
  'menubar',
  'toolbar',
  'canvas',
  'scenes',
  'sources',
  'audio',
  'controls',
  'settings',
  'effects',
  'transform',
  'updates',
];

describe('i18n modular lang JSON files', () => {
  it('loads all 5 locales across every page/modal namespace', () => {
    expect(LOCALES.map((l) => l.code)).toEqual(['en', 'km', 'zh', 'lo', 'vi']);
    for (const locale of LOCALES) {
      expect(translate(locale.code, 'common', 'done')).not.toBe('done');
      expect(translate(locale.code, 'menubar', 'file')).toBeTruthy();
      expect(translate(locale.code, 'settings', 'title')).toBeTruthy();
      expect(translate(locale.code, 'effects', 'lightSweep')).toBeTruthy();
      for (const ns of NAMESPACES) {
        expect(translate(locale.code, ns, '__missing_key__')).toBe('__missing_key__');
      }
    }
  });

  it('interpolates variables in translated strings', () => {
    expect(translate('en', 'effects', 'title', { name: 'Logo' })).toBe('Effects: Logo');
    expect(translate('zh', 'effects', 'title', { name: 'Logo' })).toBe('特效：Logo');
    expect(translate('km', 'updates', 'updateAvailable', { version: '1.2.0' })).toContain('1.2.0');
    expect(translate('lo', 'toolbar', 'updatePill', { version: '1.2.0' })).toContain('1.2.0');
    expect(translate('vi', 'canvas', 'portrait')).toContain('9:16');
  });
});

describe('theme modes', () => {
  it('resolves dark, light, system, and liquid glass correctly', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('glass', false)).toBe('glass');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });
});

describe('nested scene cycle detection', () => {
  it('blocks self-nesting and indirect cycles while allowing valid nested scenes', () => {
    const scenes = [
      { id: 'a', name: 'A', muted: false, sources: [{ id: 's1', type: 'scene', settings: { sceneId: 'b' } }] },
      { id: 'b', name: 'B', muted: false, sources: [{ id: 's2', type: 'scene', settings: { sceneId: 'c' } }] },
      { id: 'c', name: 'C', muted: false, sources: [] },
      { id: 'd', name: 'D', muted: false, sources: [] },
    ] as unknown as Scene[];

    expect(wouldCycleScene(scenes, 'a', 'a')).toBe(true);
    expect(wouldCycleScene(scenes, 'c', 'a')).toBe(true);
    expect(wouldCycleScene(scenes, 'b', 'a')).toBe(true);
    expect(wouldCycleScene(scenes, 'a', 'd')).toBe(false);
    expect(wouldCycleScene(scenes, 'c', 'd')).toBe(false);
  });
});

describe('source animations & media i18n', () => {
  it('detects active animations in hasActiveEffects', () => {
    expect(hasActiveEffects(DEFAULT_EFFECTS)).toBe(false);
    for (const anim of ANIMATION_TYPES) {
      expect(hasActiveEffects({ ...DEFAULT_EFFECTS, animation: anim })).toBe(anim !== 'none');
    }
  });

  it('includes animation and media source keys across all 5 locales', () => {
    for (const locale of LOCALES) {
      expect(translate(locale.code, 'sources', 'type_media')).not.toBe('type_media');
      expect(translate(locale.code, 'effects', 'animation')).not.toBe('animation');
      expect(translate(locale.code, 'effects', 'animationSpeed')).not.toBe('animationSpeed');
      expect(translate(locale.code, 'effects', 'animationIntensity')).not.toBe('animationIntensity');
      for (const anim of ANIMATION_TYPES) {
        const key = `anim_${anim}`;
        expect(translate(locale.code, 'effects', key)).not.toBe(key);
      }
    }
  });
});
