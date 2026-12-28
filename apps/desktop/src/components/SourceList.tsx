import { AppWindow, ArrowDown, ArrowUp, Camera, Cctv, Eye, EyeOff, Globe, Image, Lock, type LucideIcon, Minus, Monitor, Plus, Settings, Smartphone, TriangleAlert, Type, Unlock } from 'lucide-react';
import { mediaKey, needsSetup } from '../lib/media';
import { SOURCE_NAMES } from '../store/defaults';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { editScene, useStudioStore } from '../store/useStudioStore';
import type { Source, SourceType } from '../types';
import { Menu } from './Menu';
import { cx, IconButton, Panel } from './ui';

const ICONS: Record<SourceType, LucideIcon> = {
  display: Monitor,
  window: AppWindow,
  wificam: Smartphone,
  ipcam: Cctv,
  webcam: Camera,
  image: Image,
  text: Type,
  browser: Globe,
};

function SourceRow({ source }: { source: Source }) {
  const { selectedSourceId, selectSource, toggleLocked, toggleVisible, openDialog } = useStudioStore();
  const status = useRuntimeStore((state) => state.media[mediaKey(source) ?? '']);
  const phoneLive = useRuntimeStore((state) => source.type === 'wificam' && state.phones[source.settings.slot]?.status === 'connected');
  const live = phoneLive || (source.type === 'ipcam' && status?.state === 'ready');
  const Icon = ICONS[source.type];
  const selected = source.id === selectedSourceId;
  const problem = needsSetup(source) ? 'Not set up yet. Double-click to choose.' : status?.state === 'error' ? status.message : null;
  return (
    <li className={cx('flex h-8 items-center rounded-md pr-0.5', selected ? 'bg-accent/20' : 'hover:bg-raised')}>
      <button
        type="button"
        aria-pressed={selected}
        className={cx('flex h-full min-w-0 flex-1 items-center gap-2 pl-2.5 text-left', !source.visible && 'opacity-45')}
        onClick={() => selectSource(source.id)}
        onDoubleClick={() => openDialog({ kind: 'source', sourceId: source.id })}
      >
        <Icon size={15} className="shrink-0 text-muted" />
        <span className="truncate" title={source.name}>
          {source.name}
        </span>
        {live && <span role="img" aria-label="Camera connected" className="size-2 shrink-0 rounded-full bg-good" />}
        {problem && (
          <span role="img" aria-label={problem} title={problem} className="shrink-0 text-warn">
            <TriangleAlert size={13} />
          </span>
        )}
      </button>
      <IconButton label={source.visible ? 'Hide' : 'Show'} aria-pressed={!source.visible} className="size-6" onClick={() => toggleVisible(source.id)}>
        {source.visible ? <Eye size={14} /> : <EyeOff size={14} />}
      </IconButton>
      <IconButton label={source.locked ? 'Unlock' : 'Lock'} aria-pressed={source.locked} className={cx('size-6', source.locked && 'text-warn')} onClick={() => toggleLocked(source.id)}>
        {source.locked ? <Lock size={13} /> : <Unlock size={13} />}
      </IconButton>
    </li>
  );
}

export function SourceList() {
  const state = useStudioStore();
  const sources = editScene(state)?.sources ?? [];
  const index = sources.findIndex((source) => source.id === state.selectedSourceId);
  const selected = sources[index];
  return (
    <Panel title="Sources" className="flex-[1.35]">
      <ul className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {sources.map((source) => (
          <SourceRow key={source.id} source={source} />
        ))}
        {sources.length === 0 && <li className="p-3 text-center text-pretty text-muted">This scene is empty. Add a source with the + button.</li>}
      </ul>
      <footer className="flex items-center gap-0.5 border-t border-line p-1">
        <Menu
          label="Add source"
          placement="above"
          trigger={<Plus size={16} />}
          triggerClass="grid size-7 place-items-center rounded-md text-muted hover:bg-raised hover:text-ink"
          entries={(Object.keys(ICONS) as SourceType[]).map((type) => {
            const Icon = ICONS[type];
            return { label: SOURCE_NAMES[type], icon: <Icon size={14} />, run: () => state.addSource(type) };
          })}
        />
        <IconButton label="Remove source" tone="danger" disabled={!selected} onClick={() => selected && state.removeSource(selected.id)}>
          <Minus size={16} />
        </IconButton>
        <IconButton label="Move up" disabled={index <= 0} onClick={() => selected && state.moveSource(selected.id, -1)}>
          <ArrowUp size={15} />
        </IconButton>
        <IconButton label="Move down" disabled={!selected || index === sources.length - 1} onClick={() => selected && state.moveSource(selected.id, 1)}>
          <ArrowDown size={15} />
        </IconButton>
        <span className="flex-1" />
        <IconButton label="Source settings" disabled={!selected} onClick={() => selected && state.openDialog({ kind: 'source', sourceId: selected.id })}>
          <Settings size={15} />
        </IconButton>
      </footer>
    </Panel>
  );
}
