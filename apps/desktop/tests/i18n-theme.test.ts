import { describe, expect, it } from 'vitest';
import { LOCALES, translate, type LangNamespace } from '../src/lang/core';
import { resolveTheme } from '../src/lib/theme';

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
