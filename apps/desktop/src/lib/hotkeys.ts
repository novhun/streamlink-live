import type { HotkeyAction, Hotkeys } from '../types';

export const DEFAULT_HOTKEYS: Hotkeys = {
  stream: 'Mod+Shift+S',
  record: 'Mod+Shift+R',
  virtualcam: '',
  transition: 'Mod+Enter',
  studioMode: '',
  multiview: 'Mod+Shift+M',
  portrait: '',
  muteScene: '',
  muteDesktop: '',
  muteMic: '',
  mutePhone: '',
  scene1: '1',
  scene2: '2',
  scene3: '3',
  scene4: '4',
  scene5: '5',
  scene6: '6',
  scene7: '7',
  scene8: '8',
  scene9: '9',
};

export interface HotkeyGroup {
  title: string;
  items: { action: HotkeyAction; label: string }[];
}

export const HOTKEY_GROUPS: readonly HotkeyGroup[] = [
  {
    title: 'Outputs',
    items: [
      { action: 'stream', label: 'Start / stop streaming' },
      { action: 'record', label: 'Start / stop recording' },
      { action: 'virtualcam', label: 'Toggle virtual camera' },
    ],
  },
  {
    title: 'Studio & View',
    items: [
      { action: 'transition', label: 'Studio mode: send preview live' },
      { action: 'studioMode', label: 'Toggle studio mode' },
      { action: 'multiview', label: 'Show / hide multiview' },
      { action: 'portrait', label: 'Switch 16:9 / 9:16 orientation' },
    ],
  },
  {
    title: 'Audio',
    items: [
      { action: 'muteScene', label: 'Mute / unmute active scene' },
      { action: 'muteDesktop', label: 'Mute / unmute desktop audio' },
      { action: 'muteMic', label: 'Mute / unmute microphone' },
      { action: 'mutePhone', label: 'Mute / unmute Wi-Fi camera audio' },
    ],
  },
  {
    title: 'Scenes',
    items: Array.from({ length: 9 }, (_, index) => ({
      action: `scene${index + 1}` as HotkeyAction,
      label: `Switch to scene ${index + 1}`,
    })),
  },
];

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

function normalizeKey(event: Pick<KeyboardEvent, 'key' | 'code'>): string | null {
  if (MODIFIER_KEYS.has(event.key)) return null;
  if (event.key === ' ') return 'Space';
  if (event.key === 'Enter') return 'Enter';
  if (event.key === 'Tab') return 'Tab';
  if (event.key === 'Backspace') return 'Backspace';
  if (event.key === 'Delete') return 'Delete';
  if (/^F([1-9]|1[0-2])$/i.test(event.key)) return event.key.toUpperCase();
  if (event.code.startsWith('Key') && event.code.length === 4) return event.code.slice(3).toUpperCase();
  if (event.code.startsWith('Digit') && event.code.length === 6) return event.code.slice(5);
  if (event.key.length === 1) return event.key.toUpperCase();
  return event.key;
}

export function eventToCombo(event: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>): string | null {
  const key = normalizeKey(event);
  if (!key) return null;
  const parts: string[] = [];
  if (event.metaKey || event.ctrlKey) parts.push('Mod');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

export function matchesCombo(
  event: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>,
  combo: string,
): boolean {
  if (!combo) return false;
  const current = eventToCombo(event);
  return current !== null && current.toLowerCase() === combo.toLowerCase();
}
