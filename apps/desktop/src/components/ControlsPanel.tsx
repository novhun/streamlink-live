import { Radio, Settings, Square } from 'lucide-react';
import { useElapsed } from '../hooks/useElapsed';
import { useT } from '../lang';
import { clock } from '../lib/format';
import { toggleOutput } from '../lib/outputs';
import { isOutputActive, type OutputView, useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import { cx, Panel, Switch } from './ui';

const BUTTON = 'flex h-10 items-center justify-center gap-2 rounded-md font-semibold tabular-nums disabled:pointer-events-none disabled:opacity-40';

export function ControlsPanel() {
  const t = useT('controls');
  const { stream, record, virtualcam } = useRuntimeStore((state) => state.outputs);
  const online = useRuntimeStore((state) => state.online);
  const { armed, studioMode, setStudioMode, openDialog } = useStudioStore();
  const streaming = isOutputActive(stream);
  const recording = isOutputActive(record);
  const streamTime = useElapsed(stream.startedAt);
  const recordTime = useElapsed(record.startedAt);

  const labelFor = (output: OutputView, kind: 'Streaming' | 'Recording', elapsed: number) => {
    if (output.reconnecting) return t('reconnecting');
    if (output.state === 'starting') return t(`starting${kind}`);
    if (output.state === 'stopping') return t(`finishing${kind}`);
    if (output.state === 'running') return t(`stop${kind}`, { time: clock(elapsed) });
    return t(`start${kind}`);
  };

  return (
    <Panel title={t('controlsTitle')} className="shrink-0">
      <div className="grid gap-2.5 p-3">
        <button
          type="button"
          disabled={!online || stream.state === 'stopping' || (!armed.stream && !streaming)}
          className={cx(BUTTON, 'text-white hover:brightness-110', streaming ? 'bg-red-600' : 'bg-accent')}
          onClick={() => toggleOutput('stream')}
        >
          {streaming ? <Square size={14} fill="currentColor" /> : <Radio size={16} />}
          {labelFor(stream, 'Streaming', streamTime)}
        </button>
        <button
          type="button"
          disabled={!online || record.state === 'stopping' || (!armed.record && !recording)}
          className={cx(BUTTON, 'border', recording ? 'border-bad bg-bad/20 text-red-100' : 'border-edge bg-raised hover:border-muted')}
          onClick={() => toggleOutput('record')}
        >
          <span className="size-2.5 rounded-full bg-bad" />
          {!recording && <span className="text-xs text-red-300">REC</span>}
          {labelFor(record, 'Recording', recordTime)}
        </button>
        <div className="grid gap-2.5 py-1">
          <Switch
            label={t('virtualCamera')}
            checked={isOutputActive(virtualcam)}
            disabled={!online || virtualcam.state === 'starting' || virtualcam.state === 'stopping'}
            onChange={() => toggleOutput('virtualcam')}
          />
          <Switch label={t('studioMode')} checked={studioMode} onChange={setStudioMode} />
        </div>
        <button type="button" className={cx(BUTTON, 'border border-line bg-raised hover:border-edge')} onClick={() => openDialog({ kind: 'settings' })}>
          <Settings size={15} /> {t('settings')}
        </button>
      </div>
    </Panel>
  );
}
