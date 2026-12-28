import { useEffect } from 'react';
import { matchesCombo } from '../lib/hotkeys';
import { toggleOutput } from '../lib/outputs';
import { isOutputActive, useRuntimeStore } from '../store/useRuntimeStore';
import { selectedSource, useStudioStore } from '../store/useStudioStore';
import type { HotkeyAction } from '../types';

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export const SHORTCUTS: [keys: string, action: string][] = [
  ['Mod+Z', 'Undo'],
  ['Mod+Shift+Z', 'Redo'],
  ['Mod+D', 'Duplicate the selected source'],
  ['Mod+,', 'Open settings'],
  ['Delete', 'Remove the selected source'],
  ['Arrow keys', 'Move the selected source by 1 px, or 10 px with Shift'],
  ['Drag', 'Move a source. Hold Mod to turn off snapping'],
  ['Shift+drag a corner', 'Resize without keeping the shape'],
  ['Alt+drag a handle', 'Crop'],
];

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.matches('input:not([type=range]):not([type=checkbox]), textarea, select');

function runHotkey(action: HotkeyAction): boolean {
  const state = useStudioStore.getState();
  switch (action) {
    case 'stream':
      toggleOutput('stream');
      return true;
    case 'record':
      toggleOutput('record');
      return true;
    case 'virtualcam':
      toggleOutput('virtualcam');
      return true;
    case 'transition':
      if (!state.studioMode) return false;
      state.takePreview(state.transition.type);
      return true;
    case 'studioMode':
      state.setStudioMode(!state.studioMode);
      return true;
    case 'multiview':
      state.toggleMultiview();
      return true;
    case 'portrait': {
      const busy = Object.values(useRuntimeStore.getState().outputs).some(isOutputActive);
      if (busy) return false;
      state.toggleOrientation();
      return true;
    }
    case 'muteScene':
      state.toggleSceneMute(state.activeSceneId);
      return true;
    case 'muteDesktop':
      state.setChannel('desktop', { muted: !state.audio.desktop.muted });
      return true;
    case 'muteMic':
      state.setChannel('mic', { muted: !state.audio.mic.muted });
      return true;
    case 'mutePhone':
      state.setChannel('phone', { muted: !state.audio.phone.muted });
      return true;
    default: {
      if (action.startsWith('scene')) {
        const index = Number(action.slice(5)) - 1;
        const scene = state.scenes[index];
        if (!scene) return false;
        state.selectScene(scene.id);
        return true;
      }
      return false;
    }
  }
}

function handle(event: KeyboardEvent): boolean {
  const state = useStudioStore.getState();
  if (state.dialog || isTyping(event.target)) return false;

  // Check user-configured hotkeys first.
  const entries = Object.entries(state.settings.hotkeys) as [HotkeyAction, string][];
  for (const [action, combo] of entries) {
    if (combo && matchesCombo(event, combo)) {
      if (runHotkey(action)) return true;
    }
  }

  const mod = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();
  const source = selectedSource(state);
  if (mod) {
    if (key === 'z') event.shiftKey ? state.redo() : state.undo();
    else if (key === 'y') state.redo();
    else if (key === 'd' && source) state.duplicateSource(source.id);
    else if (key === ',') state.openDialog({ kind: 'settings' });
    else return false;
    return true;
  }
  if (!source || (event.target instanceof HTMLElement && event.target.matches('input, [role=menuitem]'))) return false;
  if (key === 'delete' || key === 'backspace') {
    state.removeSource(source.id);
    return true;
  }
  const arrow = ARROWS[event.key];
  if (arrow && !source.locked) {
    if (!event.repeat) state.checkpoint();
    const step = event.shiftKey ? 10 : 1;
    state.setTransform(source.id, { x: source.transform.x + arrow[0] * step, y: source.transform.y + arrow[1] * step });
    return true;
  }
  return false;
}

export function useShortcuts(): void {
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (handle(event)) event.preventDefault();
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}
