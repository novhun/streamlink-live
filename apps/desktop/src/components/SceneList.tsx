import { Copy, Layers, Pencil, Plus, Trash2, Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../lang';
import { wouldCycleScene } from '../lib/sceneGraph';
import { editSceneId, useStudioStore } from '../store/useStudioStore';
import { ContextMenu } from './Menu';
import { cx, IconButton, Panel } from './ui';

export function SceneList() {
  const t = useT('scenes');
  const state = useStudioStore();
  const editing = editSceneId(state);
  const [menu, setMenu] = useState<{ sceneId: string; x: number; y: number } | null>(null);
  const target = menu ? state.scenes.find((scene) => scene.id === menu.sceneId) : null;
  return (
    <Panel
      title={t('title')}
      className="flex-1"
      actions={
        <>
          <IconButton label={t('addScene')} onClick={state.addScene}>
            <Plus size={16} />
          </IconButton>
          <IconButton label={t('deleteScene')} tone="danger" disabled={state.scenes.length < 2} onClick={() => state.removeScene(editing)}>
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
                  aria-label={t('sceneName')}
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
                title={t('rowHint')}
                className={cx('flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left', selected ? 'bg-accent/20 text-white' : 'text-muted hover:bg-raised hover:text-ink')}
                onClick={() => state.selectScene(scene.id)}
                onDoubleClick={() => state.startRenaming(scene.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMenu({ sceneId: scene.id, x: event.clientX, y: event.clientY });
                }}
              >
                <span className="truncate">{scene.name}</span>
                {scene.muted && <VolumeX size={13} className="shrink-0 text-bad" />}
                {active && <span className="text-xs text-emerald-300">({state.studioMode ? t('live') : t('active')})</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <ContextMenu
        position={target && menu ? { x: menu.x, y: menu.y } : null}
        label={t('actions')}
        onClose={() => setMenu(null)}
        entries={
          target
            ? [
                { label: t('rename'), icon: <Pencil size={14} />, run: () => state.startRenaming(target.id) },
                { label: t('duplicate'), icon: <Copy size={14} />, run: () => state.duplicateScene(target.id) },
                {
                  label: t('addAsSource'),
                  icon: <Layers size={14} />,
                  disabled: wouldCycleScene(state.scenes, editing, target.id),
                  run: () => state.addSceneAsSource(target.id),
                },
                {
                  label: target.muted ? t('unmuteScene') : t('muteScene'),
                  icon: target.muted ? <Volume2 size={14} /> : <VolumeX size={14} />,
                  run: () => state.toggleSceneMute(target.id),
                },
                'separator',
                {
                  label: t('deleteScene'),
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
