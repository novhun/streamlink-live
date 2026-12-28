import { AppWindow, ArrowDown, ArrowUp, Camera, Cctv, Copy, Eye, EyeOff, Film, Globe, Image, Layers, Lock, type LucideIcon, Maximize, Minus, Monitor, Move, Pencil, Plus, Settings, Smartphone, Sparkles, Trash2, TriangleAlert, Type, Unlock } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../lang';
import { hasActiveEffects } from '../lib/effects';
import { mediaKey, needsSetup } from '../lib/media';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { editScene, useStudioStore } from '../store/useStudioStore';
import type { Source, SourceType } from '../types';
import { ContextMenu, Menu } from './Menu';
import { cx, IconButton, Panel } from './ui';

const ICONS: Record<SourceType, LucideIcon> = {
  display: Monitor,
  window: AppWindow,
  wificam: Smartphone,
  ipcam: Cctv,
  webcam: Camera,
  image: Image,
  media: Film,
  text: Type,
  browser: Globe,
  scene: Layers,
};

function SourceRow({ source, onContextMenu }: { source: Source; onContextMenu: (x: number, y: number) => void }) {
  const t = useT('sources');
  const { selectedSourceId, renamingSourceId, selectSource, renameSource, startRenamingSource, toggleLocked, toggleVisible, openDialog } = useStudioStore();
  const status = useRuntimeStore((state) => state.media[mediaKey(source) ?? '']);
  const phoneLive = useRuntimeStore((state) => source.type === 'wificam' && state.phones[source.settings.slot]?.status === 'connected');
  const live = phoneLive || (source.type === 'ipcam' && status?.state === 'ready');
  const Icon = ICONS[source.type];
  const selected = source.id === selectedSourceId;
  const problem = needsSetup(source) ? t('notSetUp') : status?.state === 'error' ? status.message : null;
  const fx = hasActiveEffects(source.effects);

  if (source.id === renamingSourceId) {
    return (
      <li>
        <input
          autoFocus
          aria-label={t('sourceName')}
          defaultValue={source.name}
          maxLength={60}
          className="field"
          onFocus={(event) => event.target.select()}
          onBlur={(event) => renameSource(source.id, event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') startRenamingSource(null);
          }}
        />
      </li>
    );
  }

  return (
    <li
      data-source-row="true"
      className={cx('flex h-8 items-center rounded-md pr-0.5', selected ? 'bg-accent/20' : 'hover:bg-raised')}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        selectSource(source.id);
        onContextMenu(event.clientX, event.clientY);
      }}
    >
      <button
        type="button"
        aria-pressed={selected}
        className={cx('flex h-full min-w-0 flex-1 items-center gap-2 pl-2.5 text-left', !source.visible && 'opacity-45')}
        onClick={() => selectSource(source.id)}
        onDoubleClick={() => openDialog({ kind: 'source', sourceId: source.id })}
      >
        <Icon size={15} className="shrink-0 text-muted" />
        <span className="truncate" title={t('rightClickHint', { name: source.name })}>
          {source.name}
        </span>
        {fx && (
          <span role="img" aria-label={t('effectsActive')} title={t('effectsActive')} className="shrink-0 text-accent">
            <Sparkles size={12} />
          </span>
        )}
        {live && <span role="img" aria-label={t('cameraConnected')} className="size-2 shrink-0 rounded-full bg-good" />}
        {problem && (
          <span role="img" aria-label={problem} title={problem} className="shrink-0 text-warn">
            <TriangleAlert size={13} />
          </span>
        )}
      </button>
      <IconButton label={source.visible ? t('hide') : t('show')} aria-pressed={!source.visible} className="size-6" onClick={() => toggleVisible(source.id)}>
        {source.visible ? <Eye size={14} /> : <EyeOff size={14} />}
      </IconButton>
      <IconButton label={source.locked ? t('unlock') : t('lock')} aria-pressed={source.locked} className={cx('size-6', source.locked && 'text-warn')} onClick={() => toggleLocked(source.id)}>
        {source.locked ? <Lock size={13} /> : <Unlock size={13} />}
      </IconButton>
    </li>
  );
}

export function SourceList() {
  const t = useT('sources');
  const state = useStudioStore();
  const sources = editScene(state)?.sources ?? [];
  const index = sources.findIndex((source) => source.id === state.selectedSourceId);
  const selected = sources[index];
  const [menu, setMenu] = useState<{ sourceId: string | null; x: number; y: number } | null>(null);
  const menuIndex = menu?.sourceId ? sources.findIndex((source) => source.id === menu.sourceId) : -1;
  const target = menuIndex >= 0 ? sources[menuIndex] : null;
  const addSourceEntries = (Object.keys(ICONS) as SourceType[]).map((type) => {
    const Icon = ICONS[type];
    return { label: t(`type_${type}`), icon: <Icon size={14} />, run: () => state.addSource(type) };
  });
  return (
    <Panel title={t('title')} className="flex-[1.35]">
      <ul
        className="min-h-0 flex-1 overflow-y-auto p-1.5"
        onContextMenu={(event) => {
          if ((event.target as HTMLElement).closest('li[data-source-row]')) return;
          event.preventDefault();
          setMenu({ sourceId: null, x: event.clientX, y: event.clientY });
        }}
      >
        {sources.map((source) => (
          <SourceRow key={source.id} source={source} onContextMenu={(x, y) => setMenu({ sourceId: source.id, x, y })} />
        ))}
        {sources.length === 0 && <li className="p-3 text-center text-pretty text-muted">{t('empty')}</li>}
      </ul>
      <footer className="flex items-center gap-0.5 border-t border-line p-1">
        <Menu
          label={t('addSource')}
          placement="above"
          trigger={<Plus size={16} />}
          triggerClass="grid size-7 place-items-center rounded-md text-muted hover:bg-raised hover:text-ink"
          entries={addSourceEntries}
        />
        <IconButton label={t('removeSource')} tone="danger" disabled={!selected} onClick={() => selected && state.removeSource(selected.id)}>
          <Minus size={16} />
        </IconButton>
        <IconButton label={t('moveUp')} disabled={index <= 0} onClick={() => selected && state.moveSource(selected.id, -1)}>
          <ArrowUp size={15} />
        </IconButton>
        <IconButton label={t('moveDown')} disabled={!selected || index === sources.length - 1} onClick={() => selected && state.moveSource(selected.id, 1)}>
          <ArrowDown size={15} />
        </IconButton>
        <span className="flex-1" />
        <IconButton label={t('sourceEffects')} disabled={!selected} onClick={() => selected && state.openDialog({ kind: 'effects', sourceId: selected.id })}>
          <Sparkles size={15} />
        </IconButton>
        <IconButton label={t('sourceSettings')} disabled={!selected} onClick={() => selected && state.openDialog({ kind: 'source', sourceId: selected.id })}>
          <Settings size={15} />
        </IconButton>
      </footer>
      <ContextMenu
        position={menu ? { x: menu.x, y: menu.y } : null}
        label={t('actions')}
        onClose={() => setMenu(null)}
        entries={
          target
            ? [
                { label: t('rename'), icon: <Pencil size={14} />, run: () => state.startRenamingSource(target.id) },
                { label: t('settings'), icon: <Settings size={14} />, run: () => state.openDialog({ kind: 'source', sourceId: target.id }) },
                { label: t('effects'), icon: <Sparkles size={14} />, run: () => state.openDialog({ kind: 'effects', sourceId: target.id }) },
                { label: t('transform'), icon: <Move size={14} />, run: () => state.openDialog({ kind: 'transform', sourceId: target.id }) },
                'separator',
                { label: t('fitToScreen'), icon: <Maximize size={14} />, disabled: target.locked, run: () => state.fitToScreen(target.id) },
                { label: t('duplicate'), icon: <Copy size={14} />, run: () => state.duplicateSource(target.id) },
                {
                  label: target.visible ? t('hide') : t('show'),
                  icon: target.visible ? <EyeOff size={14} /> : <Eye size={14} />,
                  run: () => state.toggleVisible(target.id),
                },
                {
                  label: target.locked ? t('unlock') : t('lock'),
                  icon: target.locked ? <Unlock size={14} /> : <Lock size={14} />,
                  run: () => state.toggleLocked(target.id),
                },
                { label: t('moveUp'), icon: <ArrowUp size={14} />, disabled: menuIndex <= 0, run: () => state.moveSource(target.id, -1) },
                { label: t('moveDown'), icon: <ArrowDown size={14} />, disabled: menuIndex >= sources.length - 1, run: () => state.moveSource(target.id, 1) },
                'separator',
                { label: t('remove'), icon: <Trash2 size={14} />, danger: true, run: () => state.removeSource(target.id) },
              ]
            : [{ label: t('addSource'), icon: <Plus size={14} />, submenu: addSourceEntries }]
        }
      />
    </Panel>
  );
}
