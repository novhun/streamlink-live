import { useEffect } from 'react';
import { toggleOutput } from '../lib/outputs';
import { selectedSource, useStudioStore } from '../store/useStudioStore';

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export const SHORTCUTS: [keys: string, action: string][] = [
  ['Mod+Shift+S', 'Start or stop streaming'],
  ['Mod+Shift+R', 'Start or stop recording'],
  ['Mod+Enter', 'Studio mode: send the preview live'],
  ['Mod+Shift+M', 'Show or hide the multiview'],
  ['1 to 9', 'Go to a scene by its place in the list'],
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

function handle(event: KeyboardEvent): boolean {
  const state = useStudioStore.getState();
  if (state.dialog || isTyping(event.target)) return false;
  const mod = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();
  const source = selectedSource(state);
  if (mod) {
    if (key === 'z') event.shiftKey ? state.redo() : state.undo();
    else if (key === 'y') state.redo();
    else if (key === 'd' && source) state.duplicateSource(source.id);
    else if (key === ',') state.openDialog({ kind: 'settings' });
    else if (key === 's' && event.shiftKey) toggleOutput('stream');
    else if (key === 'r' && event.shiftKey) toggleOutput('record');
    else if (key === 'm' && event.shiftKey) state.toggleMultiview();
    else if (key === 'enter' && state.studioMode) state.takePreview(state.transition.type);
    else return false;
    return true;
  }
  const scene = /^[1-9]$/.test(event.key) ? state.scenes[Number(event.key) - 1] : undefined;
  if (scene) {
    state.selectScene(scene.id);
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
