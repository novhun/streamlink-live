import { X } from 'lucide-react';
import { type ButtonHTMLAttributes, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useT } from '../lang';

export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  tone?: 'default' | 'danger';
}

export function IconButton({ label, tone = 'default', className, children, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-raised disabled:pointer-events-none disabled:opacity-35',
        tone === 'danger' ? 'hover:text-bad' : 'hover:text-ink',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'default' | 'primary' | 'danger';
}

export function Button({ tone = 'default', className, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border px-3 font-medium whitespace-nowrap disabled:pointer-events-none disabled:opacity-40',
        tone === 'default' && 'border-line bg-raised hover:border-edge',
        tone === 'primary' && 'border-accent bg-accent text-white hover:brightness-110',
        tone === 'danger' && 'border-bad/50 bg-bad/15 text-red-200 hover:bg-bad/25',
        className,
      )}
      {...props}
    />
  );
}

interface PanelProps {
  title: string;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function Panel({ title, actions, className, children }: PanelProps) {
  return (
    <section aria-label={title} className={cx('flex min-h-0 flex-col rounded-lg border border-line bg-panel', className)}>
      <header className="flex h-9 shrink-0 items-center gap-1 border-b border-line pr-1.5 pl-3">
        <h2 className="flex-1 truncate font-semibold">{title}</h2>
        {actions}
      </header>
      {children}
    </section>
  );
}

interface SwitchProps {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  compact?: boolean;
}

export function Switch({ label, checked, disabled, onChange, compact }: SwitchProps) {
  return (
    <label className={cx('flex items-center gap-2', !compact && 'justify-between', disabled && 'opacity-50')}>
      <span className="whitespace-nowrap">{label}</span>
      <span className="relative inline-flex">
        <input
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
          className="peer h-[18px] w-8 appearance-none rounded-full bg-edge transition-colors checked:bg-accent"
        />
        <span className="pointer-events-none absolute top-0.5 left-0.5 size-3.5 rounded-full bg-white transition-transform peer-checked:translate-x-3.5" />
      </span>
    </label>
  );
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  children: (id: string) => ReactNode;
}

export function Field({ label, hint, children }: FieldProps) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-muted">
        {label}
      </label>
      {children(id)}
      {hint && <p className="text-xs text-pretty text-muted">{hint}</p>}
    </div>
  );
}

interface ModalProps {
  title: string;
  width?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const RESIZE_HANDLES: { edge: ResizeEdge; className: string }[] = [
  { edge: 'n', className: 'top-0 right-2 left-2 h-1.5 cursor-ns-resize' },
  { edge: 's', className: 'right-2 bottom-0 left-2 h-1.5 cursor-ns-resize' },
  { edge: 'e', className: 'top-2 right-0 bottom-2 w-1.5 cursor-ew-resize' },
  { edge: 'w', className: 'top-2 bottom-2 left-0 w-1.5 cursor-ew-resize' },
  { edge: 'nw', className: 'top-0 left-0 size-3 cursor-nwse-resize' },
  { edge: 'ne', className: 'top-0 right-0 size-3 cursor-nesw-resize' },
  { edge: 'sw', className: 'bottom-0 left-0 size-3 cursor-nesw-resize' },
  { edge: 'se', className: 'right-0 bottom-0 size-3.5 cursor-nwse-resize' },
];

const MIN_MODAL_W = 360;
const MIN_MODAL_H = 220;

interface ModalRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function Modal({ title, width = 'max-w-xl', onClose, footer, children }: ModalProps) {
  const tCommon = useT('common');
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [rect, setRect] = useState<ModalRect | null>(null);
  const action = useRef<{
    kind: 'move' | ResizeEdge;
    startX: number;
    startY: number;
    origin: ModalRect;
  } | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const currentRect = (): ModalRect | null => {
    if (rect) return rect;
    const el = dialog.current;
    if (!el) return null;
    const box = el.getBoundingClientRect();
    return { x: box.left, y: box.top, width: box.width, height: box.height };
  };

  const startAction = (kind: 'move' | ResizeEdge, event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const origin = currentRect();
    if (!origin) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    action.current = { kind, startX: event.clientX, startY: event.clientY, origin };
    setRect(origin);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const active = action.current;
    if (!active) return;
    const dx = event.clientX - active.startX;
    const dy = event.clientY - active.startY;
    const { origin, kind } = active;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (kind === 'move') {
      const x = Math.min(vw - 120, Math.max(-origin.width + 120, origin.x + dx));
      const y = Math.min(vh - 48, Math.max(0, origin.y + dy));
      setRect({ ...origin, x, y });
      return;
    }

    let { x, y, width: w, height: h } = origin;
    if (kind.includes('e')) w = Math.min(vw - x - 8, Math.max(MIN_MODAL_W, origin.width + dx));
    if (kind.includes('s')) h = Math.min(vh - y - 8, Math.max(MIN_MODAL_H, origin.height + dy));
    if (kind.includes('w')) {
      const nextW = Math.min(origin.x + origin.width - 8, Math.max(MIN_MODAL_W, origin.width - dx));
      x = origin.x + (origin.width - nextW);
      w = nextW;
    }
    if (kind.includes('n')) {
      const nextH = Math.min(origin.y + origin.height - 8, Math.max(MIN_MODAL_H, origin.height - dy));
      y = origin.y + (origin.height - nextH);
      h = nextH;
    }
    setRect({ x, y, width: w, height: h });
  };

  const endAction = () => {
    action.current = null;
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        if (event.target !== dialog.current) return;
        const box = dialog.current.getBoundingClientRect();
        const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
        if (!inside) onClose();
      }}
      style={rect ? { position: 'fixed', left: rect.x, top: rect.y, width: rect.width, height: rect.height, margin: 0, maxWidth: 'none', maxHeight: 'none' } : undefined}
      className={cx(
        'overflow-visible rounded-xl border border-edge bg-panel text-ink shadow-2xl backdrop:bg-black/40',
        !rect && cx('m-auto w-full', width),
      )}
    >
      <div className={cx('relative flex flex-col', rect ? 'size-full' : 'max-h-[84vh]')}>
        <header
          title={tCommon('modalDragHint')}
          className="flex h-12 shrink-0 cursor-move items-center justify-between border-b border-line pr-2.5 pl-4 select-none"
          onPointerDown={(event) => {
            if ((event.target as HTMLElement).closest('button')) return;
            startAction('move', event);
          }}
          onPointerMove={onPointerMove}
          onPointerUp={endAction}
          onPointerCancel={endAction}
          onDoubleClick={(event) => {
            if ((event.target as HTMLElement).closest('button')) return;
            setRect(null);
          }}
        >
          <h2 id={titleId} className="truncate text-[15px] font-semibold">
            {title}
          </h2>
          <IconButton label={tCommon('close')} onClick={onClose}>
            <X size={16} />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <footer className="flex shrink-0 justify-end gap-2 border-t border-line p-3">{footer}</footer>}

        {RESIZE_HANDLES.map(({ edge, className }) => (
          <div
            key={edge}
            aria-hidden="true"
            className={cx('absolute z-10', className)}
            onPointerDown={(event) => startAction(edge, event)}
            onPointerMove={onPointerMove}
            onPointerUp={endAction}
            onPointerCancel={endAction}
          />
        ))}
        <svg
          aria-hidden="true"
          viewBox="0 0 12 12"
          className="pointer-events-none absolute right-1 bottom-1 size-3 text-muted/60"
        >
          <path d="M11 3L3 11M11 7L7 11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </div>
    </dialog>
  );
}
