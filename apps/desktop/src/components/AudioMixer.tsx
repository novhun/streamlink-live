import { Headphones, RotateCcw, Settings, TriangleAlert, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type MeterReading, useAudioMeter } from '../hooks/useAudioMeter';
import { useT } from '../lang';
import { decibels } from '../lib/format';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import type { ChannelId } from '../types';
import { ContextMenu } from './Menu';
import { cx, IconButton, Panel } from './ui';

const CHANNEL_IDS: ChannelId[] = ['desktop', 'mic', 'phone'];
const SCALE = [0, -12, -24, -36, -48, -60];
const FADER_MIN = -60;
const FADER_MAX = 6;

function Meter({ channel }: { channel: ChannelId }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useRef({ width: 0, height: 0 });
  const gradient = useRef<CanvasGradient | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      element.width = Math.round(element.clientWidth * devicePixelRatio);
      element.height = Math.round(element.clientHeight * devicePixelRatio);
      size.current = { width: element.width, height: element.height };
      const fill = element.getContext('2d')?.createLinearGradient(0, element.height, 0, 0) ?? null;
      const at = (db: number) => (db + 60) / 60;
      fill?.addColorStop(0, '#10b981');
      fill?.addColorStop(at(-20), '#10b981');
      fill?.addColorStop(at(-12), '#eab308');
      fill?.addColorStop(at(-4), '#ef4444');
      fill?.addColorStop(1, '#ef4444');
      gradient.current = fill;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useAudioMeter(channel, ({ level, hold }: MeterReading) => {
    const context = canvas.current?.getContext('2d');
    const { width, height } = size.current;
    if (!context || !gradient.current) return;
    const top = (db: number) => height * (-db / 60);
    context.fillStyle = '#0a0d12';
    context.fillRect(0, 0, width, height);
    context.fillStyle = gradient.current;
    context.fillRect(0, top(level), width, height - top(level));
    if (hold > -60) context.fillRect(0, Math.max(0, top(hold)), width, Math.max(1, 2 * devicePixelRatio));
  });

  return <canvas ref={canvas} aria-hidden="true" className="h-full w-2.5 rounded-sm" />;
}

function ChannelStrip({ id, name, onContextMenu }: { id: ChannelId; name: string; onContextMenu: (x: number, y: number) => void }) {
  const t = useT('audio');
  const channel = useStudioStore((state) => state.audio[id]);
  const setChannel = useStudioStore((state) => state.setChannel);
  const openDialog = useStudioStore((state) => state.openDialog);
  const status = useRuntimeStore((state) => state.channels[id]);
  return (
    <div
      role="group"
      aria-label={name}
      className={cx('flex min-w-0 flex-1 flex-col gap-1.5 border-r border-line px-3 py-2 last:border-r-0', status.state === 'off' && 'opacity-60')}
      onContextMenu={(event) => {
        event.preventDefault();
        onContextMenu(event.clientX, event.clientY);
      }}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="truncate font-medium" title={t('rightClickHint', { name })}>
          {name}
        </span>
        <span className="text-xs whitespace-nowrap text-muted tabular-nums">{channel.muted ? t('muted') : decibels(channel.volumeDb)}</span>
      </div>
      <div className="flex min-h-0 flex-1 items-stretch justify-center gap-2.5">
        <div className="flex gap-1.5">
          <div className="flex flex-col justify-between text-right text-[10px] leading-none text-muted tabular-nums">
            {SCALE.map((db) => (
              <span key={db}>{db}</span>
            ))}
          </div>
          <Meter channel={id} />
        </div>
        <input
          type="range"
          aria-label={name}
          aria-valuetext={decibels(channel.volumeDb)}
          title={t('resetVolumeHint')}
          min={FADER_MIN}
          max={FADER_MAX}
          step={0.5}
          value={channel.volumeDb}
          className="fader h-full"
          onChange={(event) => setChannel(id, { volumeDb: Number(event.target.value) })}
          onDoubleClick={() => setChannel(id, { volumeDb: 0 })}
        />
        <div className="flex flex-col justify-end gap-1">
          {status.state === 'error' && (
            <IconButton label={status.message} className="text-warn" onClick={() => openDialog({ kind: 'settings', tab: 'audio' })}>
              <TriangleAlert size={15} />
            </IconButton>
          )}
          <IconButton
            label={id === 'desktop' && channel.device === 'loopback' ? 'Monitoring disabled for computer sound (prevents echo)' : t('monitorAudio')}
            aria-pressed={channel.monitor}
            disabled={id === 'desktop' && channel.device === 'loopback'}
            className={cx('border border-line', channel.monitor && 'border-accent/60 bg-accent/20 text-sky-200')}
            onClick={() => setChannel(id, { monitor: !channel.monitor })}
          >
            <Headphones size={14} />
          </IconButton>
          <IconButton
            label={channel.muted ? t('unmute') : t('mute')}
            aria-pressed={channel.muted}
            className={cx('border border-line', channel.muted && 'border-bad/60 bg-bad/20 text-red-200')}
            onClick={() => setChannel(id, { muted: !channel.muted })}
          >
            {channel.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </IconButton>
        </div>
      </div>
    </div>
  );
}

export function AudioMixer() {
  const t = useT('audio');
  const audio = useStudioStore((state) => state.audio);
  const setChannel = useStudioStore((state) => state.setChannel);
  const openDialog = useStudioStore((state) => state.openDialog);
  const [menu, setMenu] = useState<{ id: ChannelId; x: number; y: number } | null>(null);
  const channel = menu ? audio[menu.id] : null;
  return (
    <Panel
      title={t('title')}
      className="min-w-0 flex-1"
      actions={
        <IconButton label={t('audioSettings')} onClick={() => openDialog({ kind: 'settings', tab: 'audio' })}>
          <Settings size={15} />
        </IconButton>
      }
    >
      <div className="flex min-h-0 flex-1">
        {CHANNEL_IDS.map((id) => (
          <ChannelStrip key={id} id={id} name={t(id)} onContextMenu={(x, y) => setMenu({ id, x, y })} />
        ))}
      </div>
      <ContextMenu
        position={menu ? { x: menu.x, y: menu.y } : null}
        label={t('channelActions')}
        onClose={() => setMenu(null)}
        entries={
          menu && channel
            ? [
                {
                  label: channel.muted ? t('unmute') : t('mute'),
                  icon: channel.muted ? <Volume2 size={14} /> : <VolumeX size={14} />,
                  run: () => setChannel(menu.id, { muted: !channel.muted }),
                },
                {
                  label: t('resetVolume'),
                  icon: <RotateCcw size={14} />,
                  run: () => setChannel(menu.id, { volumeDb: 0 }),
                },
                {
                  label: t('monitorAudio'),
                  checked: channel.monitor,
                  disabled: menu.id === 'desktop' && channel.device === 'loopback',
                  icon: <Headphones size={14} />,
                  run: () => setChannel(menu.id, { monitor: !channel.monitor }),
                },
                'separator',
                {
                  label: t('audioSettings'),
                  icon: <Settings size={14} />,
                  run: () => openDialog({ kind: 'settings', tab: 'audio' }),
                },
              ]
            : []
        }
      />
    </Panel>
  );
}
