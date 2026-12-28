import { Copy, Pencil, Plus, Trash2, Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { editSceneId, useStudioStore } from '../store/useStudioStore';
import { ContextMenu } from './Menu';
import { cx, IconButton, Panel } from './ui';

export function SceneList() {
  const state = useStudioStore();
  const editing = editSceneId(state);
  const [menu, setMenu] = useState<{ sceneId: string; x: number; y: number } | null>(null);
  const target = menu ? state.scenes.find((scene) => scene.id === menu.sceneId) : null;
  return (
    <Panel
      title="Scenes"
      className="flex-1"
      actions={
        <>
          <IconButton label="Add scene" onClick={state.addScene}>
            <Plus size={16} />
          </IconButton>
          <IconButton label="Delete scene" tone="danger" disabled={state.scenes.length < 2} onClick={() => state.removeScene(editing)}>
            <Trash2 size={15} />
          </IconButton>
        </>
      }
    >
      <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {state.scenes.map((scene) => {
          const active = scene.id === state.activeSceneId;
          const selected = scene.id === editing;
          if (scene.id === state.renamingSceneId) {
            return (
              <li key={scene.id}>
                <input
                  autoFocus
                  aria-label="Scene name"
                  defaultValue={scene.name}
                  maxLength={60}
                  className="field"
                  onFocus={(event) => event.target.select()}
                  onBlur={(event) => state.renameScene(scene.id, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                    if (event.key === 'Escape') state.startRenaming(null);
                  }}
                />
              </li>
            );
          }
          return (
            <li key={scene.id}>
              <button
                type="button"
                aria-current={active}
                title="Double-click to rename · Right-click for options"
                className={cx('flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left', selected ? 'bg-accent/20 text-white' : 'text-muted hover:bg-raised hover:text-ink')}
                onClick={() => state.selectScene(scene.id)}
                onDoubleClick={() => state.startRenaming(scene.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  state.selectScene(scene.id);
                  setMenu({ sceneId: scene.id, x: event.clientX, y: event.clientY });
                }}
              >
                <span className="truncate">{scene.name}</span>
                {scene.muted && <VolumeX size={13} className="shrink-0 text-bad" />}
                {active && <span className="text-xs text-emerald-300">({state.studioMode ? 'Live' : 'Active'})</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <ContextMenu
        position={target && menu ? { x: menu.x, y: menu.y } : null}
        label="Scene actions"
        onClose={() => setMenu(null)}
        entries={
          target
            ? [
                { label: 'Rename', icon: <Pencil size={14} />, run: () => state.startRenaming(target.id) },
                { label: 'Duplicate', icon: <Copy size={14} />, run: () => state.duplicateScene(target.id) },
                {
                  label: target.muted ? 'Unmute scene' : 'Mute scene',
                  icon: target.muted ? <Volume2 size={14} /> : <VolumeX size={14} />,
                  run: () => state.toggleSceneMute(target.id),
                },
                'separator',
                {
                  label: 'Delete scene',
                  icon: <Trash2 size={14} />,
                  danger: true,
                  disabled: state.scenes.length < 2,
                  run: () => state.removeScene(target.id),
                },
              ]
            : []
        }
      />
    </Panel>
  );
}
