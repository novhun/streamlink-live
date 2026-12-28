import { describe, expect, it } from 'vitest';
import { DEFAULT_HOTKEYS, eventToCombo, matchesCombo } from '../src/lib/hotkeys';

const keyEvent = (overrides: Partial<KeyboardEvent>) => ({
  key: '',
  code: '',
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...overrides,
});

describe('hotkeys', () => {
  it('formats modifier combos and ignores bare modifier keys', () => {
    expect(eventToCombo(keyEvent({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }))).toBeNull();
    expect(eventToCombo(keyEvent({ key: 's', code: 'KeyS', metaKey: true, shiftKey: true }))).toBe('Mod+Shift+S');
    expect(eventToCombo(keyEvent({ key: 'F5', code: 'F5' }))).toBe('F5');
    expect(eventToCombo(keyEvent({ key: ' ', code: 'Space', altKey: true }))).toBe('Alt+Space');
  });

  it('matches configured combos accurately', () => {
    expect(matchesCombo(keyEvent({ key: 's', code: 'KeyS', ctrlKey: true, shiftKey: true }), DEFAULT_HOTKEYS.stream)).toBe(true);
    expect(matchesCombo(keyEvent({ key: 's', code: 'KeyS', ctrlKey: true }), DEFAULT_HOTKEYS.stream)).toBe(false);
    expect(matchesCombo(keyEvent({ key: '1', code: 'Digit1' }), DEFAULT_HOTKEYS.scene1)).toBe(true);
    expect(matchesCombo(keyEvent({ key: '1', code: 'Digit1' }), '')).toBe(false);
  });
});
