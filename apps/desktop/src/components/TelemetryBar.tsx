import type { ReactNode } from 'react';
import { useElapsed } from '../hooks/useElapsed';
import { useT } from '../lang';
import { clock } from '../lib/format';
import { phoneList, useRuntimeStore } from '../store/useRuntimeStore';
import { cx } from './ui';

function Item({ label, alert, children }: { label: string; alert?: boolean; children: ReactNode }) {
  return (
    <span className={cx('whitespace-nowrap', alert && 'text-amber-300')}>
      <span className={alert ? '' : 'text-muted'}>{label}</span> {children}
    </span>
  );
}

export function TelemetryBar() {
  const t = useT('controls');
  const { outputs, encoderCpu, cpu, renderFps, skippedFrames, phones } = useRuntimeStore();
  const { stream, record } = outputs;
  const main = stream.state === 'running' ? stream : record.state === 'running' ? record : null;
  const live = useElapsed(stream.startedAt);
  const recording = useElapsed(record.startedAt);
  const dropped = stream.droppedFrames + record.droppedFrames + (main ? skippedFrames : 0);
  const connected = phoneList(phones).filter(([, phone]) => phone.status === 'connected');
  const stats = connected[0]?.[1].stats;
  const more = connected.length > 1 ? ` + ${connected.length - 1}` : '';
  return (
    <footer aria-label="Statistics" className="flex h-7 shrink-0 items-center gap-5 overflow-hidden border-t border-line bg-panel px-3 text-xs tabular-nums">
      <Item label={t('statLive')}>{clock(live)}</Item>
      <Item label={t('statRec')}>{clock(recording)}</Item>
      <Item label={t('statCpu')} alert={cpu > 90}>
        {cpu.toFixed(0)}% ({t('statEncoder')} {encoderCpu.toFixed(0)}%)
      </Item>
      <Item label={t('statFps')}>{(main?.fps || renderFps).toFixed(1)}</Item>
      <Item label={t('statBitrate')}>{Math.round(main?.bitrate ?? 0)} kbps</Item>
      <Item label={t('statDropped')} alert={dropped > 0}>
        {dropped}
      </Item>
      <span className="flex-1" />
      <Item label={t('statWifiCam')}>
        {stats?.height ? `${Math.min(stats.width, stats.height)}p @ ${stats.fps}fps (${stats.latencyMs ?? '–'} ms)${more}` : t('notConnected')}
      </Item>
    </footer>
  );
}
