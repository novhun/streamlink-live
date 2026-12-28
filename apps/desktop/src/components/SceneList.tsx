import { Plus, Trash2 } from 'lucide-react';
import { editSceneId, useStudioStore } from '../store/useStudioStore';
import { cx, IconButton, Panel } from './ui';

export function SceneList() {
  const state = useStudioStore();
  const editing = editSceneId(state);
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
                title="Double-click to rename"
                className={cx('flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left', selected ? 'bg-accent/20 text-white' : 'text-muted hover:bg-raised hover:text-ink')}
                onClick={() => state.selectScene(scene.id)}
                onDoubleClick={() => state.startRenaming(scene.id)}
              >
                <span className="truncate">{scene.name}</span>
                {active && <span className="text-xs text-emerald-300">({state.studioMode ? 'Live' : 'Active'})</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
