import { Check, ChevronRight } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './ui';

export type MenuEntry =
  | 'separator'
  | {
      label: string;
      run?: () => void;
      submenu?: MenuEntry[];
      icon?: ReactNode;
      shortcut?: string;
      checked?: boolean;
      disabled?: boolean;
      danger?: boolean;
    };

interface MenuProps {
  trigger: ReactNode;
  label: string;
  entries: MenuEntry[];
  placement?: 'below' | 'above';
  align?: 'left' | 'right';
  triggerClass?: string;
  /** In a menu bar: opens on hover while another menu is open. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onHover?: () => void;
}

const isMac = window.streamlink.platform === 'darwin';

export function shortcutText(shortcut: string): string {
  if (!isMac) return shortcut.replaceAll('Mod', 'Ctrl');
  return shortcut.replaceAll('Mod', '⌘').replaceAll('Shift', '⇧').replaceAll('Alt', '⌥').replace(/(?<=[⌘⇧⌥])\+/g, '');
}

function MenuItems({ entries, onClose }: { entries: MenuEntry[]; onClose: () => void }) {
  const [openSub, setOpenSub] = useState<number | null>(null);
  return (
    <>
      {entries.map((entry, index) => {
        if (entry === 'separator') return <hr key={index} className="mx-1 my-1 border-line" />;
        const hasSubmenu = Boolean(entry.submenu && entry.submenu.length > 0);
        return (
          <div
            key={entry.label + index}
            className="relative"
            onPointerEnter={() => setOpenSub(hasSubmenu && !entry.disabled ? index : null)}
            onPointerLeave={() => hasSubmenu && setOpenSub((curr) => (curr === index ? null : curr))}
          >
            <button
              type="button"
              role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={entry.checked}
              aria-haspopup={hasSubmenu ? 'menu' : undefined}
              aria-expanded={hasSubmenu ? openSub === index : undefined}
              disabled={entry.disabled}
              className={cx(
                'flex h-7 w-full items-center gap-2 rounded px-2 text-left whitespace-nowrap focus-visible:text-white disabled:pointer-events-none disabled:opacity-40',
                entry.danger
                  ? 'text-red-300 hover:bg-bad hover:text-white focus-visible:bg-bad'
                  : 'hover:bg-accent hover:text-white focus-visible:bg-accent',
              )}
              onClick={() => {
                if (hasSubmenu) {
                  setOpenSub(openSub === index ? null : index);
                  return;
                }
                onClose();
                entry.run?.();
              }}
            >
              {entry.checked !== undefined && <span className="w-3.5 shrink-0">{entry.checked && <Check size={14} />}</span>}
              {entry.icon && <span className="shrink-0 opacity-85">{entry.icon}</span>}
              <span className="flex-1">{entry.label}</span>
              {entry.shortcut && <span className="pl-6 text-xs opacity-65">{shortcutText(entry.shortcut)}</span>}
              {hasSubmenu && <ChevronRight size={13} className="ml-2 shrink-0 opacity-70" />}
            </button>
            {hasSubmenu && openSub === index && (
              <div
                role="menu"
                aria-label={entry.label}
                className="absolute top-0 left-full z-50 ml-1 min-w-48 rounded-lg border border-edge bg-panel p-1 shadow-2xl"
              >
                <MenuItems entries={entry.submenu!} onClose={onClose} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

export function Menu({ trigger, label, entries, placement = 'below', align = 'left', triggerClass, open: controlled, onOpenChange, onHover }: MenuProps) {
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const root = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);
  const setOpen = (next: boolean) => {
    setOwn(next);
    onOpenChange?.(next);
  };
  const close = useRef(() => setOpen(false));
  useEffect(() => {
    close.current = () => setOpen(false);
  });

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    const triggerEl = root.current;
    const menuEl = menuRef.current;
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const menuW = menuEl?.offsetWidth ?? 190;
    const menuH = menuEl?.offsetHeight ?? 200;
    const rawLeft = align === 'right' ? rect.right - menuW : rect.left;
    const rawTop = placement === 'above' ? rect.top - menuH - 4 : rect.bottom + 4;
    const left = Math.max(8, Math.min(rawLeft, window.innerWidth - menuW - 8));
    const top = Math.max(8, Math.min(rawTop, window.innerHeight - menuH - 8));
    setCoords({ left, top });
  }, [open, align, placement]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !menuRef.current?.contains(target)) close.current();
    };
    const onResize = () => close.current();
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open) {
      setOpen(false);
      root.current?.querySelector('button')?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!open) return setOpen(true);
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^=menuitem]:not(:disabled)') ?? [])];
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? current + 1 : current <= 0 ? items.length - 1 : current - 1;
    items[next % items.length]?.focus();
  };

  return (
    <div ref={root} className="relative" onKeyDown={onKeyDown} onPointerEnter={onHover}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        className={cx(triggerClass, open && 'bg-raised text-ink')}
        onClick={() => setOpen(!open)}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={label}
            style={coords ? { left: coords.left, top: coords.top } : { left: -9999, top: -9999 }}
            className="fixed z-[100] min-w-44 rounded-lg border border-edge bg-panel p-1 shadow-2xl"
          >
            <MenuItems entries={entries} onClose={() => setOpen(false)} />
          </div>,
          document.body,
        )}
    </div>
  );
}

interface ContextMenuProps {
  position: { x: number; y: number } | null;
  label: string;
  entries: MenuEntry[];
  onClose: () => void;
}

export function ContextMenu({ position, label, entries, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const px = position?.x ?? null;
  const py = position?.y ?? null;
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    if (px === null || py === null) {
      setCoords(null);
      return;
    }
    const el = menuRef.current;
    if (!el) {
      setCoords({ x: px, y: py });
      return;
    }
    const { width, height } = el.getBoundingClientRect();
    const x = Math.max(8, Math.min(px, window.innerWidth - width - 8));
    const y = Math.max(8, Math.min(py, window.innerHeight - height - 8));
    setCoords({ x, y });
  }, [px, py]);

  useEffect(() => {
    if (px === null || py === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onCloseRef.current();
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    const onBlur = () => onCloseRef.current();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
    };
  }, [px, py]);

  if (px === null || py === null) return null;
  const style = coords ?? { x: px, y: py };
  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      style={{ left: style.x, top: style.y }}
      className="fixed z-[100] min-w-52 rounded-lg border border-edge bg-panel p-1 shadow-2xl"
      onContextMenu={(event) => event.preventDefault()}
    >
      <MenuItems entries={entries} onClose={() => onCloseRef.current()} />
    </div>,
    document.body,
  );
}
