import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { cx, IconButton } from './ui';

const ICONS = { error: CircleAlert, success: CircleCheck, info: Info };

export function Toasts() {
  const { toasts, dismiss } = useRuntimeStore();
  return (
    <div role="log" aria-live="polite" className="pointer-events-none fixed bottom-10 left-1/2 z-40 grid w-[440px] -translate-x-1/2 gap-2">
      {toasts.map(({ id, tone, text, action }) => {
        const Icon = ICONS[tone];
        return (
          <div key={id} className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-edge bg-raised py-2 pr-2 pl-3 shadow-xl">
            <Icon size={17} className={cx('shrink-0', tone === 'error' ? 'text-bad' : tone === 'success' ? 'text-good' : 'text-accent')} />
            <span className="min-w-0 flex-1 break-words select-text">{text}</span>
            {action && (
              <button
                type="button"
                className="shrink-0 font-semibold text-blue-300 hover:underline"
                onClick={() => {
                  action.run();
                  dismiss(id);
                }}
              >
                {action.label}
              </button>
            )}
            <IconButton label="Dismiss" className="size-6" onClick={() => dismiss(id)}>
              <X size={14} />
            </IconButton>
          </div>
        );
      })}
    </div>
  );
}
