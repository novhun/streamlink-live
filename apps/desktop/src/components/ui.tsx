import { X } from 'lucide-react';
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef } from 'react';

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

export function Modal({ title, width = 'max-w-xl', onClose, footer, children }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      className={cx('m-auto w-full rounded-xl border border-edge bg-panel text-ink shadow-2xl backdrop:bg-black/60', width)}
    >
      <div className="flex max-h-[84vh] flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-line pr-2.5 pl-4">
          <h2 id={titleId} className="text-[15px] font-semibold">
            {title}
          </h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </header>
        <div className="min-h-0 overflow-y-auto p-4">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-line p-3">{footer}</footer>}
      </div>
    </dialog>
  );
}
