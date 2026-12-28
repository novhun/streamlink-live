import { SlidersHorizontal, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { isOutputActive, type OutputView, useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import { EncoderField, FormatFields, VideoBitrateField } from './SettingsFields';
import { Button, cx, Switch } from './ui';

function statusText(online: boolean, stream: OutputView, record: OutputView): string {
  if (!online) return 'Starting';
  if (stream.reconnecting) return 'Reconnecting';
  if (stream.state === 'starting') return 'Connecting';
  const parts = [stream.state === 'running' && 'Streaming', record.state === 'running' && 'Recording'].filter(Boolean);
  return parts.join(' + ') || 'Ready';
}

function QuickSettings() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const openDialog = useStudioStore((state) => state.openDialog);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const outside = event instanceof PointerEvent && !root.current?.contains(event.target as Node);
      if (outside || (event instanceof KeyboardEvent && event.key === 'Escape')) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <Button aria-expanded={open} className="h-7" onClick={() => setOpen(!open)}>
        <SlidersHorizontal size={14} /> Quick Settings
      </Button>
      {open && (
        <div role="dialog" aria-label="Quick settings" className="absolute top-full right-0 z-50 mt-1.5 grid w-80 gap-4 rounded-lg border border-edge bg-panel p-4 shadow-xl">
          <FormatFields />
          <VideoBitrateField />
          <EncoderField />
          <Button
            onClick={() => {
              setOpen(false);
              openDialog({ kind: 'settings' });
            }}
          >
            All settings
          </Button>
        </div>
      )}
    </div>
  );
}

export function StatusRow() {
  const { info, online, outputs } = useRuntimeStore();
  const armed = useStudioStore((state) => state.armed);
  const setArmed = useStudioStore((state) => state.setArmed);
  const connected = online && info !== null && info.lan.interface !== 'offline';
  return (
    <div className="flex h-10 shrink-0 items-center gap-4 border-y border-line bg-panel px-3 whitespace-nowrap">
      <span role="status">
        <span className="text-muted">Status:</span> {statusText(online, outputs.stream, outputs.record)}
      </span>
      <span className="h-4 w-px bg-edge" />
      <span className="flex items-center gap-1.5">
        {connected ? <Wifi size={14} className="text-muted" /> : <WifiOff size={14} className="text-warn" />}
        <span className="text-muted">Wi-Fi Network:</span>
        <span className="tabular-nums">{connected ? info.lan.ip : online ? 'No network' : 'Detecting'}</span>
      </span>
      <span
        className={cx(
          'flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold',
          connected ? 'bg-good/15 text-emerald-300' : 'bg-warn/15 text-amber-300',
        )}
      >
        <span className={cx('size-1.5 rounded-full', connected ? 'bg-good' : 'bg-warn')} />
        {connected ? 'Active' : 'Inactive'}
      </span>
      <span className="flex-1" />
      <Switch
        compact
        label="Stream Mode"
        checked={armed.stream}
        disabled={isOutputActive(outputs.stream)}
        onChange={(stream) => setArmed({ stream })}
      />
      <Switch
        compact
        label="Recording Mode"
        checked={armed.record}
        disabled={isOutputActive(outputs.record)}
        onChange={(record) => setArmed({ record })}
      />
      <QuickSettings />
    </div>
  );
}
