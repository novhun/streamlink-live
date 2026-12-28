import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { DEFAULT_EFFECTS } from '../lib/effects';
import { canvasSizeFor, fitToCanvas, freeSpot, NO_CROP, remapBoxForCanvas, toggleResolutionOrientation } from '../lib/geometry';
import { DEFAULT_HOTKEYS } from '../lib/hotkeys';
import { layoutText } from '../lib/text';
import {
  type AudioChannel,
  type ChannelId,
  type HotkeyAction,
  isCamera,
  MAX_PHONES,
  type Scene,
  type Source,
  type SourceEffects,
  type SourceType,
  type StudioSettings,
  type TextSettings,
  type Transform,
  type TransitionType,
} from '../types';
import { createScene, createSource, defaultConfig, fullRect, newId, restoreConfig, type StudioConfig } from './defaults';

const HISTORY_LIMIT = 60;

export type Dialog =
  | { kind: 'settings'; tab?: SettingsTab }
  | { kind: 'source'; sourceId: string }
  | { kind: 'transform'; sourceId: string }
  | { kind: 'effects'; sourceId: string }
  | { kind: 'certificate' }
  | { kind: 'updates' }
  | { kind: 'profiles' }
  | { kind: 'help' };
export type SettingsTab = 'stream' | 'video' | 'recording' | 'audio' | 'appearance' | 'camera' | 'hotkeys';

interface RunningTransition {
  fromSceneId: string;
  startedAt: number;
  duration: number;
}

export interface StudioState extends StudioConfig {
  loaded: boolean;
  /** The scene being edited while studio mode is on. */
  previewSceneId: string;
  selectedSourceId: string | null;
  renamingSceneId: string | null;
  renamingSourceId: string | null;
  dialog: Dialog | null;
  running: RunningTransition | null;
  past: Scene[][];
  future: Scene[][];

  load(saved: unknown): void;
  toConfig(): StudioConfig;

  /** Records an undo step. Call once before a drag. */
  checkpoint(): void;
  undo(): void;
  redo(): void;

  selectScene(id: string): void;
  /** Studio mode: sends the preview scene to the programme. */
  takePreview(type: TransitionType): void;
  finishTransition(): void;
  addScene(): void;
  duplicateScene(id: string): void;
  removeScene(id: string): void;
  renameScene(id: string, name: string): void;
  startRenaming(id: string | null): void;
  toggleSceneMute(id: string): void;

  selectSource(id: string | null): void;
  addSource(type: SourceType): void;
  addSceneAsSource(sceneId: string): void;
  duplicateSource(id: string): void;
  removeSource(id: string): void;
  moveSource(id: string, offset: -1 | 1): void;
  toggleVisible(id: string): void;
  toggleLocked(id: string): void;
  renameSource(id: string, name: string): void;
  startRenamingSource(id: string | null): void;
  updateSource(id: string, patch: { name?: string; settings?: Partial<Source['settings']> }): void;
  /** Doesn't record an undo step, so that a drag can call it for each move. */
  setTransform(id: string, patch: Partial<Transform>): void;
  setEffects(id: string, patch: Partial<SourceEffects>): void;
  resetEffects(id: string): void;
  adoptMediaSize(id: string, width: number, height: number): void;
  fitToScreen(id: string): void;

  setChannel(id: ChannelId, patch: Partial<AudioChannel>): void;
  setTransition(patch: Partial<StudioConfig['transition']>): void;
  setStudioMode(on: boolean): void;
  setArmed(patch: Partial<StudioConfig['armed']>): void;
  toggleSafeAreas(): void;
  toggleMultiview(): void;
  toggleOrientation(): void;
  setHotkey(action: HotkeyAction, combo: string): void;
  resetHotkeys(): void;
  updateSettings<K extends keyof StudioSettings>(section: K, patch: Partial<StudioSettings[K]>): void;
  openDialog(dialog: Dialog | null): void;
}

export const editSceneId = (state: StudioState) => (state.studioMode ? state.previewSceneId : state.activeSceneId);
export const editScene = (state: StudioState) => state.scenes.find((scene) => scene.id === editSceneId(state));
export const activeScene = (state: StudioState) => state.scenes.find((scene) => scene.id === state.activeSceneId);
export const selectedSource = (state: StudioState) =>
  editScene(state)?.sources.find((source) => source.id === state.selectedSourceId);

function mapSource(scenes: Scene[], id: string, change: (source: Source) => Source): Scene[] {
  return scenes.map((scene) =>
    scene.sources.some((source) => source.id === id)
      ? { ...scene, sources: scene.sources.map((source) => (source.id === id ? change(source) : source)) }
      : scene,
  );
}

function uniqueName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name;
  let number = 2;
  while (taken.includes(`${name} ${number}`)) number += 1;
  return `${name} ${number}`;
}

const copySource = (source: Source): Source => ({ ...structuredClone(source), id: newId() });

/** Keeps the size of the letters when the text itself changes. */
function resizeText(before: TextSettings, after: TextSettings, transform: Transform): Transform {
  const old = layoutText(before);
  const next = layoutText(after);
  return {
    ...transform,
    width: next.width * (transform.width / old.width),
    height: next.height * (transform.height / old.height),
  };
}

const initial = defaultConfig();

export const useStudioStore = create<StudioState>()(
  subscribeWithSelector((set, get) => {
    const withHistory = (state: StudioState) => ({ past: [...state.past, state.scenes].slice(-HISTORY_LIMIT), future: [] });
    const editScenes = (change: (scenes: Scene[], state: StudioState) => Scene[]) =>
      set((state) => ({ ...withHistory(state), scenes: change(state.scenes, state) }));
    const editSources = (change: (sources: Source[]) => Source[]) =>
      editScenes((scenes, state) =>
        scenes.map((scene) => (scene.id === editSceneId(state) ? { ...scene, sources: change(scene.sources) } : scene)),
      );

    /** After undo or a deletion, the scenes and the source in use may be gone. */
    const repair = (scenes: Scene[], state: StudioState) => {
      const exists = (id: string) => scenes.some((scene) => scene.id === id);
      const activeSceneId = exists(state.activeSceneId) ? state.activeSceneId : scenes[0]!.id;
      return {
        scenes,
        activeSceneId,
        previewSceneId: exists(state.previewSceneId) ? state.previewSceneId : activeSceneId,
        selectedSourceId: null,
        running: null,
      };
    };

    const go = (id: string, type: TransitionType) =>
      set((state) => {
        if (id === state.activeSceneId) return state;
        const running =
          type === 'fade' && state.transition.duration > 0
            ? { fromSceneId: state.activeSceneId, startedAt: performance.now(), duration: state.transition.duration }
            : null;
        return { activeSceneId: id, running };
      });

    return {
      ...initial,
      loaded: false,
      previewSceneId: initial.activeSceneId,
      selectedSourceId: null,
      renamingSceneId: null,
      renamingSourceId: null,
      dialog: null,
      running: null,
      past: [],
      future: [],

      load: (saved) => {
        const config = restoreConfig(saved);
        set({ ...config, previewSceneId: config.activeSceneId, loaded: true, past: [], future: [] });
      },
      toConfig: () => {
        const { version, scenes, activeSceneId, studioMode, audio, transition, armed, safeAreas, multiview, settings } = get();
        return { version, scenes, activeSceneId, studioMode, audio, transition, armed, safeAreas, multiview, settings };
      },

      checkpoint: () => set(withHistory),
      undo: () =>
        set((state) => {
          const scenes = state.past.at(-1);
          if (!scenes) return state;
          return { ...repair(scenes, state), past: state.past.slice(0, -1), future: [state.scenes, ...state.future] };
        }),
      redo: () =>
        set((state) => {
          const [scenes, ...future] = state.future;
          if (!scenes) return state;
          return { ...repair(scenes, state), past: [...state.past, state.scenes], future };
        }),

      selectScene: (id) => {
        set({ selectedSourceId: null });
        if (get().studioMode) set({ previewSceneId: id });
        else go(id, get().transition.type);
      },
      takePreview: (type) => go(get().previewSceneId, type),
      finishTransition: () => set({ running: null }),
      addScene: () => {
        const names = get().scenes.map((scene) => scene.name);
        const scene = createScene(uniqueName('New Scene', names));
        editScenes((scenes) => [...scenes, scene]);
        get().selectScene(scene.id);
        set({ renamingSceneId: scene.id });
      },
      duplicateScene: (id) => {
        const original = get().scenes.find((scene) => scene.id === id);
        if (!original) return;
        const names = get().scenes.map((scene) => scene.name);
        const copy: Scene = { ...original, id: newId(), name: uniqueName(original.name, names), sources: original.sources.map(copySource) };
        editScenes((scenes) => scenes.flatMap((scene) => (scene.id === id ? [scene, copy] : [scene])));
      },
      removeScene: (id) =>
        set((state) => {
          if (state.scenes.length < 2) return state;
          const scenes = state.scenes.filter((scene) => scene.id !== id);
          return { ...withHistory(state), ...repair(scenes, state) };
        }),
      renameScene: (id, name) => {
        const trimmed = name.trim();
        if (trimmed) editScenes((scenes) => scenes.map((scene) => (scene.id === id ? { ...scene, name: trimmed } : scene)));
        set({ renamingSceneId: null });
      },
      startRenaming: (id) => set({ renamingSceneId: id }),
      toggleSceneMute: (id) =>
        editScenes((scenes) => scenes.map((scene) => (scene.id === id ? { ...scene, muted: !scene.muted } : scene))),

      selectSource: (id) => set({ selectedSourceId: id }),
      addSource: (type) => {
        const existing = editScene(get())?.sources ?? [];
        const names = existing.map((source) => source.name);
        const canvas = canvasSizeFor(get().settings.video.resolution);
        const source = createSource(type, {}, canvas);
        if (source.type === 'wificam') {
          const used = existing.flatMap((item) => (item.type === 'wificam' ? [item.settings.slot] : []));
          const free = Array.from({ length: MAX_PHONES }, (_, index) => index + 1).find((slot) => !used.includes(slot));
          source.settings = { slot: free ?? 1 };
        }
        if (isCamera(source.type)) Object.assign(source.transform, freeSpot(source.transform, existing.map((item) => item.transform)));
        source.name = uniqueName(source.name, names);
        editSources((sources) => [source, ...sources]);
        set({ selectedSourceId: source.id, dialog: { kind: 'source', sourceId: source.id } });
      },
      addSceneAsSource: (targetSceneId) => {
        const state = get();
        const owner = editScene(state);
        const target = state.scenes.find((scene) => scene.id === targetSceneId);
        if (!owner || !target) return;
        const names = owner.sources.map((source) => source.name);
        const canvas = canvasSizeFor(state.settings.video.resolution);
        const source = createSource('scene', { name: target.name, settings: { sceneId: target.id } }, canvas);
        source.name = uniqueName(source.name, names);
        editSources((sources) => [source, ...sources]);
        set({ selectedSourceId: source.id });
      },
      duplicateSource: (id) => {
        const sources = editScene(get())?.sources ?? [];
        const original = sources.find((source) => source.id === id);
        if (!original) return;
        const copy = copySource(original);
        copy.name = uniqueName(original.name, sources.map((source) => source.name));
        copy.transform.x += 40;
        copy.transform.y += 40;
        editSources((list) => list.flatMap((source) => (source.id === id ? [copy, source] : [source])));
        set({ selectedSourceId: copy.id });
      },
      removeSource: (id) => {
        editSources((sources) => sources.filter((source) => source.id !== id));
        set({ selectedSourceId: null });
      },
      moveSource: (id, offset) => {
        const sources = editScene(get())?.sources ?? [];
        const from = sources.findIndex((source) => source.id === id);
        const to = from + offset;
        if (from < 0 || to < 0 || to >= sources.length) return;
        editSources((list) => {
          const next = [...list];
          next.splice(to, 0, ...next.splice(from, 1));
          return next;
        });
      },
      toggleVisible: (id) => editScenes((scenes) => mapSource(scenes, id, (source) => ({ ...source, visible: !source.visible }))),
      toggleLocked: (id) => editScenes((scenes) => mapSource(scenes, id, (source) => ({ ...source, locked: !source.locked }))),
      renameSource: (id, name) => {
        const trimmed = name.trim();
        if (trimmed) editScenes((scenes) => mapSource(scenes, id, (source) => ({ ...source, name: trimmed })));
        set({ renamingSourceId: null });
      },
      startRenamingSource: (id) => set({ renamingSourceId: id }),
      updateSource: (id, { name, settings }) =>
        editScenes((scenes) =>
          mapSource(scenes, id, (source) => {
            const next = { ...source, name: name?.trim() || source.name } as Source;
            if (settings) {
              next.settings = { ...source.settings, ...settings } as Source['settings'];
              if (source.type === 'text') {
                next.transform = resizeText(source.settings, next.settings as TextSettings, source.transform);
              } else if (source.type === 'image' || source.type === 'media') {
                if ('asset' in settings && settings.asset !== source.settings.asset) next.autoSize = true;
              } else if (!isCamera(source.type) && source.type !== 'scene') {
                next.autoSize = true;
              }
            }
            return next;
          }),
        ),
      setTransform: (id, patch) =>
        set((state) => ({
          scenes: mapSource(state.scenes, id, (source) => ({ ...source, transform: { ...source.transform, ...patch } })),
        })),
      setEffects: (id, patch) =>
        set((state) => ({
          scenes: mapSource(state.scenes, id, (source) => ({ ...source, effects: { ...source.effects, ...patch } })),
        })),
      resetEffects: (id) =>
        editScenes((scenes) => mapSource(scenes, id, (source) => ({ ...source, effects: { ...DEFAULT_EFFECTS } }))),
      adoptMediaSize: (id, width, height) =>
        set((state) => ({
          scenes: mapSource(state.scenes, id, (source) => {
            const { transform } = source;
            const { crop } = transform;
            const aspect = (width * (1 - crop.left - crop.right)) / (height * (1 - crop.top - crop.bottom));
            // Keep the area that the person gave the box, but in the shape of the media.
            const scale = Math.min(transform.width / aspect, transform.height);
            const next = { width: scale * aspect, height: scale };
            return {
              ...source,
              autoSize: false,
              transform: {
                ...transform,
                ...next,
                x: transform.x + (source.type === 'image' ? 0 : (transform.width - next.width) / 2),
                y: transform.y + (source.type === 'image' ? 0 : (transform.height - next.height) / 2),
              },
            };
          }),
        })),
      fitToScreen: (id) =>
        editScenes((scenes, state) => {
          const canvas = canvasSizeFor(state.settings.video.resolution);
          return mapSource(scenes, id, (source) => {
            const { transform } = source;
            const camera = isCamera(source.type);
            // Cameras fill the canvas. Other media keep their shape.
            const box = camera ? fullRect(canvas) : fitToCanvas(transform.width / transform.height, canvas);
            return { ...source, transform: { ...transform, ...box, ...(camera ? { crop: { ...NO_CROP }, radius: 0 } : {}) } };
          });
        }),

      setChannel: (id, patch) => set((state) => ({ audio: { ...state.audio, [id]: { ...state.audio[id], ...patch } } })),
      setTransition: (patch) => set((state) => ({ transition: { ...state.transition, ...patch } })),
      setStudioMode: (on) => set((state) => ({ studioMode: on, previewSceneId: state.activeSceneId, selectedSourceId: null })),
      setArmed: (patch) => set((state) => ({ armed: { ...state.armed, ...patch } })),
      toggleMultiview: () => set((state) => ({ multiview: !state.multiview })),
      toggleSafeAreas: () => set((state) => ({ safeAreas: !state.safeAreas })),
      toggleOrientation: () => {
        const next = toggleResolutionOrientation(get().settings.video.resolution);
        get().updateSettings('video', { resolution: next });
      },
      setHotkey: (action, combo) =>
        set((state) => ({
          settings: { ...state.settings, hotkeys: { ...state.settings.hotkeys, [action]: combo } },
        })),
      resetHotkeys: () =>
        set((state) => ({
          settings: { ...state.settings, hotkeys: { ...DEFAULT_HOTKEYS } },
        })),
      updateSettings: (section, patch) =>
        set((state) => {
          const nextSettings = { ...state.settings, [section]: { ...state.settings[section], ...patch } };
          if (section === 'video') {
            const from = canvasSizeFor(state.settings.video.resolution);
            const to = canvasSizeFor(nextSettings.video.resolution);
            if (from.width !== to.width || from.height !== to.height) {
              const scenes = state.scenes.map((scene) => ({
                ...scene,
                sources: scene.sources.map((source) => ({
                  ...source,
                  transform: { ...source.transform, ...remapBoxForCanvas(source.transform, from, to) },
                })),
              }));
              return { ...withHistory(state), scenes, settings: nextSettings };
            }
          }
          return { settings: nextSettings };
        }),
      openDialog: (dialog) => set({ dialog }),
    };
  }),
);
