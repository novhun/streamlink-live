import { Eye, EyeOff, FolderOpen, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMediaDevices } from '../hooks/useMediaDevices';
import { audioEngine } from '../lib/audioEngine';
import { clamp } from '../lib/geometry';
import { eventToCombo, HOTKEY_GROUPS } from '../lib/hotkeys';
import { STREAM_SERVERS } from '../store/defaults';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { type SettingsTab, useStudioStore } from '../store/useStudioStore';
import type { AudioBitrate, ChannelId, HotkeyAction, StreamService } from '../types';
import { shortcutText } from './Menu';
import { EncoderField, FormatFields, useOutputsBusy, VideoBitrateField } from './SettingsFields';
import { Button, cx, Field, IconButton, Modal, Switch } from './ui';

const TABS: [SettingsTab, string][] = [
  ['stream', 'Stream'],
  ['video', 'Video'],
  ['recording', 'Recording'],
  ['audio', 'Audio'],
  ['camera', 'Wi-Fi Camera'],
  ['hotkeys', 'Hotkeys'],
];

const AUDIO_BITRATES: AudioBitrate[] = [96, 128, 160, 192, 256, 320];
const CHANNEL_LABELS: Record<ChannelId, string> = {
  desktop: 'Desktop Audio',
  mic: 'Microphone',
  phone: 'Wi-Fi Camera Audio',
};

const SERVICES: Record<StreamService, { name: string; hint: string }> = {
  youtube: { name: 'YouTube Live', hint: 'Copy the stream key from YouTube Studio, Go live.' },
  facebook: { name: 'Facebook Live', hint: 'Copy the stream key from Facebook Live Producer.' },
  tiktok: { name: 'TikTok Live', hint: 'TikTok gives each account its own server URL and key, in LIVE Studio or the LIVE Center.' },
  custom: { name: 'Custom RTMP or SRT', hint: 'Use an address that starts with rtmp://, rtmps:// or srt://.' },
};

function StreamSettings() {
  const stream = useStudioStore((state) => state.settings.stream);
  const update = useStudioStore((state) => state.updateSettings);
  const protocols = useRuntimeStore((state) => state.info?.ffmpeg.protocols);
  const busy = useOutputsBusy();
  const [shown, setShown] = useState(false);
  const scheme = stream.server.split('://')[0] ?? '';
  const unsupported = ['rtmp', 'rtmps', 'srt'].includes(scheme) && protocols !== undefined && !protocols.includes(scheme);
  return (
    <>
      <Field label="Service">
        {(id) => (
          <select
            id={id}
            className="field"
            disabled={busy}
            value={stream.service}
            onChange={(event) => {
              const service = event.target.value as StreamService;
              // Keys belong to one service, so a change must not send the old key elsewhere.
              update('stream', { service, server: STREAM_SERVERS[service], key: '' });
            }}
          >
            {Object.entries(SERVICES).map(([value, { name }]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Server URL" hint={unsupported ? `The installed FFmpeg can’t send ${scheme.toUpperCase()}. See the README for a build that can.` : undefined}>
        {(id) => <input id={id} className="field font-mono text-xs" disabled={busy} placeholder="rtmp://" spellCheck={false} value={stream.server} onChange={(event) => update('stream', { server: event.target.value })} />}
      </Field>
      <Field label="Stream key" hint={SERVICES[stream.service].hint}>
        {(id) => (
          <div className="flex gap-1.5">
            <input id={id} type={shown ? 'text' : 'password'} className="field font-mono text-xs" disabled={busy} autoComplete="off" spellCheck={false} value={stream.key} onChange={(event) => update('stream', { key: event.target.value })} />
            <IconButton label={shown ? 'Hide key' : 'Show key'} className="size-8 border border-line" onClick={() => setShown(!shown)}>
              {shown ? <EyeOff size={15} /> : <Eye size={15} />}
            </IconButton>
          </div>
        )}
      </Field>
      <VideoBitrateField />
    </>
  );
}

function VideoSettings() {
  const ffmpeg = useRuntimeStore((state) => state.info?.ffmpeg);
  return (
    <>
      <FormatFields />
      <EncoderField />
      <p className="text-xs text-muted">{ffmpeg?.available ? `FFmpeg ${ffmpeg.version}` : 'FFmpeg was not found. Run the setup command from the README.'}</p>
    </>
  );
}

function RecordingSettings() {
  const recording = useStudioStore((state) => state.settings.recording);
  const update = useStudioStore((state) => state.updateSettings);
  const defaultDir = useRuntimeStore((state) => state.info?.defaultRecordDir) ?? '';
  const busy = useOutputsBusy();
  const directory = recording.directory || defaultDir;
  return (
    <>
      <Field label="Save recordings to">
        {(id) => (
          <div className="flex gap-1.5">
            <input id={id} readOnly className="field" value={directory} />
            <Button
              disabled={busy}
              onClick={() => {
                void window.streamlink.chooseFolder(directory).then((folder) => folder && update('recording', { directory: folder }));
              }}
            >
              <FolderOpen size={14} /> Choose
            </Button>
          </div>
        )}
      </Field>
      <Field label="Format" hint="An MKV stays playable if the computer loses power during a recording. An MP4 does not.">
        {(id) => (
          <select id={id} className="field" disabled={busy} value={recording.container} onChange={(event) => update('recording', { container: event.target.value as 'mp4' | 'mkv' })}>
            <option value="mp4">MP4</option>
            <option value="mkv">MKV</option>
          </select>
        )}
      </Field>
      <Field label={`Recording bitrate: ${recording.bitrate} kbps`}>
        {(id) => <input id={id} type="range" min={4000} max={40000} step={1000} disabled={busy} className="w-full accent-accent" value={recording.bitrate} onChange={(event) => update('recording', { bitrate: Number(event.target.value) })} />}
      </Field>
    </>
  );
}

function AudioSettings() {
  const inputs = useMediaDevices('audioinput');
  const audio = useStudioStore((state) => state.audio);
  const audioSettings = useStudioStore((state) => state.settings.audio);
  const setChannel = useStudioStore((state) => state.setChannel);
  const update = useStudioStore((state) => state.updateSettings);
  const channels = useRuntimeStore((state) => state.channels);
  const busy = useOutputsBusy();
  return (
    <>
      {(['desktop', 'mic'] as const).map((id) => {
        const status = channels[id];
        const known = ['loopback', 'default', 'none', ...inputs.map((input) => input.deviceId)].includes(audio[id].device);
        return (
          <div key={id} className="grid gap-2">
            <Field label={id === 'desktop' ? 'Desktop audio' : 'Microphone'}>
              {(field) => (
                <select id={field} className="field" value={audio[id].device} onChange={(event) => setChannel(id, { device: event.target.value })}>
                  {id === 'desktop' ? <option value="loopback">Computer sound</option> : <option value="default">System default</option>}
                  {inputs.map((input, index) => (
                    <option key={input.deviceId} value={input.deviceId}>
                      {input.label || `Input ${index + 1}`}
                    </option>
                  ))}
                  {!known && <option value={audio[id].device}>Disconnected device</option>}
                  <option value="none">Off</option>
                </select>
              )}
            </Field>
            {status.state === 'error' && (
              <div className="flex items-center justify-between gap-3 rounded-md border border-warn/40 bg-warn/10 p-2.5">
                <p className="text-pretty">{status.message}</p>
                <div className="flex gap-1.5">
                  {window.streamlink.platform === 'darwin' && (
                    <Button onClick={() => void window.streamlink.openPrivacySettings(id === 'desktop' ? 'screen' : 'microphone')}>Privacy settings</Button>
                  )}
                  <Button onClick={() => void audioEngine.reopen(id)}>Try again</Button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      <Field label="Audio bitrate" hint="Used for streaming and recording. All sound is mixed at 48 kHz.">
        {(id) => (
          <select id={id} className="field" disabled={busy} value={audioSettings.bitrate} onChange={(event) => update('audio', { bitrate: Number(event.target.value) as AudioBitrate })}>
            {AUDIO_BITRATES.map((kbps) => (
              <option key={kbps} value={kbps}>
                {kbps} kbps{kbps === 160 ? ' (Recommended)' : ''}
              </option>
            ))}
          </select>
        )}
      </Field>

      <div className="grid gap-2.5 border-t border-line pt-3">
        <div className="text-xs font-medium text-muted">Microphone processing</div>
        <div className="grid grid-cols-3 gap-2">
          <Switch compact label="Noise suppression" checked={audioSettings.noiseSuppression} onChange={(noiseSuppression) => update('audio', { noiseSuppression })} />
          <Switch compact label="Echo cancel" checked={audioSettings.echoCancellation} onChange={(echoCancellation) => update('audio', { echoCancellation })} />
          <Switch compact label="Auto gain" checked={audioSettings.autoGainControl} onChange={(autoGainControl) => update('audio', { autoGainControl })} />
        </div>
      </div>

      <div className="grid gap-2.5 border-t border-line pt-3">
        <div className="text-xs font-medium text-muted">Sync delay &amp; monitoring</div>
        <div className="grid gap-2">
          {(['desktop', 'mic', 'phone'] as const).map((id) => (
            <div key={id} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-md border border-line bg-well px-2.5 py-1.5">
              <span className="truncate text-xs font-medium">{CHANNEL_LABELS[id]}</span>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <span>Delay</span>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  step={10}
                  className="field h-7 w-20 text-right tabular-nums"
                  value={audio[id].delayMs}
                  onChange={(event) => {
                    const value = event.target.valueAsNumber;
                    if (Number.isFinite(value)) setChannel(id, { delayMs: clamp(Math.round(value), 0, 1000) });
                  }}
                />
                <span>ms</span>
              </label>
              <Switch compact label="Monitor" checked={audio[id].monitor} onChange={(monitor) => setChannel(id, { monitor })} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function HotkeysSettings() {
  const hotkeys = useStudioStore((state) => state.settings.hotkeys);
  const setHotkey = useStudioStore((state) => state.setHotkey);
  const resetHotkeys = useStudioStore((state) => state.resetHotkeys);
  const [recording, setRecording] = useState<HotkeyAction | null>(null);

  useEffect(() => {
    if (!recording) return;
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setRecording(null);
        return;
      }
      const combo = eventToCombo(event);
      if (!combo) return;
      setHotkey(recording, combo);
      setRecording(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recording, setHotkey]);

  const counts = new Map<string, number>();
  for (const combo of Object.values(hotkeys)) {
    if (!combo) continue;
    const key = combo.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted">Click a shortcut and press any key combination. Press Esc to cancel.</p>
        <Button onClick={resetHotkeys}>
          <RotateCcw size={13} /> Reset defaults
        </Button>
      </div>
      {HOTKEY_GROUPS.map((group) => (
        <section key={group.title} className="grid gap-1.5">
          <h3 className="text-xs font-semibold text-muted">{group.title}</h3>
          <div className="grid gap-1">
            {group.items.map(({ action, label }) => {
              const combo = hotkeys[action];
              const active = recording === action;
              const duplicate = Boolean(combo && (counts.get(combo.toLowerCase()) ?? 0) > 1);
              return (
                <div key={action} className="flex items-center justify-between gap-2 rounded-md border border-line bg-well px-2.5 py-1.5">
                  <span className="truncate text-xs">{label}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className={cx(
                        'h-7 min-w-28 rounded border px-2.5 text-center font-mono text-xs',
                        active
                          ? 'border-accent bg-accent/25 text-white'
                          : duplicate
                            ? 'border-warn/70 bg-warn/15 text-amber-200'
                            : combo
                              ? 'border-line bg-panel text-ink hover:border-edge'
                              : 'border-line bg-panel text-muted hover:border-edge',
                      )}
                      title={duplicate ? 'This shortcut is assigned to more than one action' : 'Click to record shortcut'}
                      onClick={() => setRecording(active ? null : action)}
                    >
                      {active ? 'Press keys…' : combo ? shortcutText(combo) : 'Not set'}
                    </button>
                    <IconButton label={`Clear ${label} shortcut`} disabled={!combo} className="size-7" onClick={() => setHotkey(action, '')}>
                      <X size={13} />
                    </IconButton>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function CameraSettings() {
  const info = useRuntimeStore((state) => state.info);
  const preferredIp = useStudioStore((state) => state.settings.network.preferredIp);
  const update = useStudioStore((state) => state.updateSettings);
  const openDialog = useStudioStore((state) => state.openDialog);
  return (
    <>
      <Field label="Network address for the phone" hint="If the phone can’t open the page, choose the address on the same Wi-Fi as the phone.">
        {(id) => (
          <select id={id} className="field" value={preferredIp} onChange={(event) => update('network', { preferredIp: event.target.value })}>
            <option value="">Automatic{info ? ` (${info.lan.ip})` : ''}</option>
            {info?.addresses.map((address) => (
              <option key={address.ip} value={address.ip}>
                {address.ip} ({address.interface})
              </option>
            ))}
          </select>
        )}
      </Field>
      <Button className="justify-self-start" onClick={() => openDialog({ kind: 'certificate' })}>
        How to trust the certificate
      </Button>
    </>
  );
}

const CONTENT: Record<SettingsTab, () => React.JSX.Element> = {
  stream: StreamSettings,
  video: VideoSettings,
  recording: RecordingSettings,
  audio: AudioSettings,
  camera: CameraSettings,
  hotkeys: HotkeysSettings,
};

export function SettingsDialog({ initialTab = 'stream', onClose }: { initialTab?: SettingsTab; onClose: () => void }) {
  const [tab, setTab] = useState(initialTab);
  const busy = useOutputsBusy();
  const Content = CONTENT[tab];
  return (
    <Modal
      title="Settings"
      width="max-w-2xl"
      onClose={onClose}
      footer={
        <Button tone="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="flex min-h-80 gap-5">
        <nav aria-label="Settings sections" className="grid w-36 shrink-0 content-start gap-1">
          {TABS.map(([id, name]) => (
            <button key={id} type="button" aria-current={tab === id} className={cx('h-8 rounded-md px-3 text-left', tab === id ? 'bg-accent/20 text-white' : 'text-muted hover:bg-raised hover:text-ink')} onClick={() => setTab(id)}>
              {name}
            </button>
          ))}
        </nav>
        <div className="grid max-h-[60vh] min-w-0 flex-1 content-start gap-4 overflow-y-auto pr-1">
          {busy && tab !== 'audio' && tab !== 'hotkeys' && tab !== 'camera' && (
            <p className="text-amber-300">Stop the stream and recording to change output settings.</p>
          )}
          <Content />
        </div>
      </div>
    </Modal>
  );
}
