import { Check, Eye, EyeOff, FolderOpen, Monitor, Moon, RotateCcw, Sparkles, Sun, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useMediaDevices } from '../hooks/useMediaDevices';
import { LOCALES, useT } from '../lang';
import { audioEngine } from '../lib/audioEngine';
import { clamp } from '../lib/geometry';
import { eventToCombo, HOTKEY_GROUPS } from '../lib/hotkeys';
import { STREAM_SERVERS } from '../store/defaults';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { type SettingsTab, useStudioStore } from '../store/useStudioStore';
import type { AudioBitrate, ChannelId, HotkeyAction, StreamService, ThemeMode } from '../types';
import { shortcutText } from './Menu';
import { EncoderField, FormatFields, useOutputsBusy, VideoBitrateField } from './SettingsFields';
import { Button, cx, Field, IconButton, Modal, Switch } from './ui';

const TAB_KEYS: [SettingsTab, string][] = [
  ['stream', 'tabStream'],
  ['video', 'tabVideo'],
  ['recording', 'tabRecording'],
  ['audio', 'tabAudio'],
  ['appearance', 'tabAppearance'],
  ['camera', 'tabCamera'],
  ['hotkeys', 'tabHotkeys'],
];

const AUDIO_BITRATES: AudioBitrate[] = [96, 128, 160, 192, 256, 320];

const SERVICES: Record<StreamService, { name: string; hint: string }> = {
  youtube: { name: 'YouTube Live', hint: 'Copy the stream key from YouTube Studio, Go live.' },
  facebook: { name: 'Facebook Live', hint: 'Copy the stream key from Facebook Live Producer.' },
  tiktok: { name: 'TikTok Live', hint: 'TikTok gives each account its own server URL and key, in LIVE Studio or the LIVE Center.' },
  custom: { name: 'Custom RTMP or SRT', hint: 'Use an address that starts with rtmp://, rtmps:// or srt://.' },
};

function StreamSettings() {
  const t = useT('settings');
  const stream = useStudioStore((state) => state.settings.stream);
  const video = useStudioStore((state) => state.settings.video);
  const update = useStudioStore((state) => state.updateSettings);
  const protocols = useRuntimeStore((state) => state.info?.ffmpeg.protocols);
  const busy = useOutputsBusy();
  const [shown, setShown] = useState(false);
  const scheme = stream.server.split('://')[0] ?? '';
  const unsupported = ['rtmp', 'rtmps', 'srt'].includes(scheme) && protocols !== undefined && !protocols.includes(scheme);
  const isFacebook = stream.service === 'facebook' || stream.server.includes('facebook.com');
  const fbHighSettings = isFacebook && (video.fps > 30 || video.bitrate > 4000);
  const isPortrait = video.resolution === '1080x1920' || video.resolution === '720x1280';
  return (
    <>
      <Field label={t('service')}>
        {(id) => (
          <select
            id={id}
            className="field"
            disabled={busy}
            value={stream.service}
            onChange={(event) => {
              const service = event.target.value as StreamService;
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
      <Field label={t('serverUrl')} hint={unsupported ? `The installed FFmpeg can’t send ${scheme.toUpperCase()}. See the README for a build that can.` : undefined}>
        {(id) => <input id={id} className="field font-mono text-xs" disabled={busy} placeholder="rtmp://" spellCheck={false} value={stream.server} onChange={(event) => update('stream', { server: event.target.value })} />}
      </Field>
      <Field label={t('streamKey')} hint={SERVICES[stream.service].hint}>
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
      {isFacebook && (
        <div className={cx('grid gap-2 rounded-md border p-3 text-xs', fbHighSettings ? 'border-warn/50 bg-warn/10' : 'border-line bg-well')}>
          <p className="text-pretty">
            <strong>Facebook Live:</strong> Audio is automatically encoded at 44.1 kHz / 128 kbps with 2s keyframes.
            {fbHighSettings
              ? ' Standard Facebook accounts may reject streams above 720p 30 fps or 4000 kbps.'
              : ' Ready for Facebook Live Producer.'}
          </p>
          {fbHighSettings && (
            <Button
              disabled={busy}
              className="justify-self-start"
              onClick={() =>
                update('video', {
                  resolution: isPortrait ? '720x1280' : '1280x720',
                  fps: 30,
                  bitrate: 3500,
                })
              }
            >
              Apply Facebook Recommended ({isPortrait ? '720×1280' : '1280×720'} · 30 fps · 3500 kbps)
            </Button>
          )}
        </div>
      )}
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
  const t = useT('settings');
  const recording = useStudioStore((state) => state.settings.recording);
  const update = useStudioStore((state) => state.updateSettings);
  const defaultDir = useRuntimeStore((state) => state.info?.defaultRecordDir) ?? '';
  const busy = useOutputsBusy();
  const directory = recording.directory || defaultDir;
  return (
    <>
      <Field label={t('saveRecordingsTo')}>
        {(id) => (
          <div className="flex gap-1.5">
            <input id={id} readOnly className="field" value={directory} />
            <Button
              disabled={busy}
              onClick={() => {
                void window.streamlink.chooseFolder(directory).then((folder) => folder && update('recording', { directory: folder }));
              }}
            >
              <FolderOpen size={14} /> {t('choose')}
            </Button>
          </div>
        )}
      </Field>
      <Field label={t('format')} hint="An MKV stays playable if the computer loses power during a recording. An MP4 does not.">
        {(id) => (
          <select id={id} className="field" disabled={busy} value={recording.container} onChange={(event) => update('recording', { container: event.target.value as 'mp4' | 'mkv' })}>
            <option value="mp4">MP4</option>
            <option value="mkv">MKV</option>
          </select>
        )}
      </Field>
      <Field label={t('recordingBitrate', { kbps: recording.bitrate })}>
        {(id) => <input id={id} type="range" min={4000} max={40000} step={1000} disabled={busy} className="w-full accent-accent" value={recording.bitrate} onChange={(event) => update('recording', { bitrate: Number(event.target.value) })} />}
      </Field>
    </>
  );
}

function AudioSettings() {
  const t = useT('settings');
  const tAudio = useT('audio');
  const inputs = useMediaDevices('audioinput');
  const audio = useStudioStore((state) => state.audio);
  const audioSettings = useStudioStore((state) => state.settings.audio);
  const setChannel = useStudioStore((state) => state.setChannel);
  const update = useStudioStore((state) => state.updateSettings);
  const channels = useRuntimeStore((state) => state.channels);
  const busy = useOutputsBusy();
  const channelLabel = (id: ChannelId) => tAudio(id);
  return (
    <>
      {(['desktop', 'mic'] as const).map((id) => {
        const status = channels[id];
        const known = ['loopback', 'default', 'none', ...inputs.map((input) => input.deviceId)].includes(audio[id].device);
        return (
          <div key={id} className="grid gap-2">
            <Field label={id === 'desktop' ? t('desktopAudio') : t('microphone')}>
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

      <Field label={t('audioBitrate')} hint={t('audioBitrateHint')}>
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
        <div className="text-xs font-medium text-muted">{t('micProcessing')}</div>
        <div className="grid grid-cols-3 gap-2">
          <Switch compact label={t('noiseSuppression')} checked={audioSettings.noiseSuppression} onChange={(noiseSuppression) => update('audio', { noiseSuppression })} />
          <Switch compact label={t('echoCancel')} checked={audioSettings.echoCancellation} onChange={(echoCancellation) => update('audio', { echoCancellation })} />
          <Switch compact label={t('autoGain')} checked={audioSettings.autoGainControl} onChange={(autoGainControl) => update('audio', { autoGainControl })} />
        </div>
      </div>

      <div className="grid gap-2.5 border-t border-line pt-3">
        <div className="text-xs font-medium text-muted">{t('syncMonitoring')}</div>
        <div className="grid gap-2">
          {(['desktop', 'mic', 'phone'] as const).map((id) => (
            <div key={id} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-md border border-line bg-well px-2.5 py-1.5">
              <span className="truncate text-xs font-medium">{channelLabel(id)}</span>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <span>{t('delay')}</span>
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
              <Switch
                compact
                label={t('monitor')}
                checked={audio[id].monitor}
                disabled={id === 'desktop' && audio[id].device === 'loopback'}
                onChange={(monitor) => setChannel(id, { monitor })}
              />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function AppearanceSettings() {
  const t = useT('settings');
  const tCommon = useT('common');
  const { theme, language } = useStudioStore((state) => state.settings.ui);
  const update = useStudioStore((state) => state.updateSettings);

  const themes: { id: ThemeMode; label: string; desc: string; icon: React.JSX.Element; preview: string }[] = [
    {
      id: 'dark',
      label: tCommon('themeDark'),
      desc: t('themeDescDark'),
      icon: <Moon size={15} />,
      preview: 'bg-[#0f131a] border-[#35415a]',
    },
    {
      id: 'light',
      label: tCommon('themeLight'),
      desc: t('themeDescLight'),
      icon: <Sun size={15} />,
      preview: 'bg-[#f8fafc] border-[#cbd5e1]',
    },
    {
      id: 'system',
      label: tCommon('themeSystem'),
      desc: t('themeDescSystem'),
      icon: <Monitor size={15} />,
      preview: 'bg-gradient-to-r from-[#0f131a] 50% to-[#f8fafc] 50% border-[#64748b]',
    },
    {
      id: 'glass',
      label: tCommon('themeGlass'),
      desc: t('themeDescGlass'),
      icon: <Sparkles size={15} />,
      preview: 'bg-gradient-to-br from-sky-500/45 via-teal-500/35 to-indigo-500/45 border-white/30',
    },
  ];

  return (
    <div className="grid gap-5">
      <section className="grid gap-2">
        <div className="text-xs font-medium text-muted">{t('themeMode')}</div>
        <div className="grid grid-cols-2 gap-2.5">
          {themes.map((item) => {
            const active = theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                className={cx(
                  'flex items-start gap-3 rounded-lg border p-3 text-left transition-colors',
                  active ? 'border-accent bg-accent/20' : 'border-line bg-well hover:border-edge hover:bg-raised',
                )}
                onClick={() => update('ui', { theme: item.id })}
              >
                <span className={cx('mt-0.5 size-7 shrink-0 rounded-md border', item.preview)} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    {item.icon}
                    <span>{item.label}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted">{item.desc}</p>
                </div>
                {active && <Check size={15} className="shrink-0 text-accent" />}
              </button>
            );
          })}
        </div>
      </section>

      <section className="grid gap-2 border-t border-line pt-4">
        <div className="text-xs font-medium text-muted">{t('interfaceLanguage')}</div>
        <div className="grid grid-cols-2 gap-2">
          {LOCALES.map((loc) => {
            const active = language === loc.code;
            return (
              <button
                key={loc.code}
                type="button"
                aria-pressed={active}
                className={cx(
                  'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors duration-150',
                  active ? 'border-accent bg-accent/20' : 'border-line bg-well hover:border-edge hover:bg-raised',
                )}
                onClick={() => update('ui', { language: loc.code })}
              >
                <span className="truncate font-medium">{loc.nativeName}</span>
                <span className="rounded bg-panel px-1.5 py-0.5 font-mono text-[11px] text-muted">{loc.short}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted">{t('languageHint')}</p>
      </section>
    </div>
  );
}

function HotkeysSettings() {
  const t = useT('settings');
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
        <p className="text-xs text-muted">{t('hotkeysHint')}</p>
        <Button onClick={resetHotkeys}>
          <RotateCcw size={13} /> {t('resetDefaults')}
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
                      {active ? t('pressKeys') : combo ? shortcutText(combo) : t('notSet')}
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
  const t = useT('settings');
  const info = useRuntimeStore((state) => state.info);
  const preferredIp = useStudioStore((state) => state.settings.network.preferredIp);
  const update = useStudioStore((state) => state.updateSettings);
  const openDialog = useStudioStore((state) => state.openDialog);
  return (
    <>
      <Field label={t('networkAddress')} hint="If the phone can’t open the page, choose the address on the same Wi-Fi as the phone.">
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
        {t('trustCertButton')}
      </Button>
    </>
  );
}

const CONTENT: Record<SettingsTab, () => React.JSX.Element> = {
  stream: StreamSettings,
  video: VideoSettings,
  recording: RecordingSettings,
  audio: AudioSettings,
  appearance: AppearanceSettings,
  camera: CameraSettings,
  hotkeys: HotkeysSettings,
};

export function SettingsDialog({ initialTab = 'stream', onClose }: { initialTab?: SettingsTab; onClose: () => void }) {
  const t = useT('settings');
  const tCommon = useT('common');
  const tProf = useT('profiles');
  const openDialog = useStudioStore((state) => state.openDialog);
  const [tab, setTab] = useState(initialTab);
  const busy = useOutputsBusy();
  const Content = CONTENT[tab];
  return (
    <Modal
      title={t('title')}
      width="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          <Button onClick={() => openDialog({ kind: 'profiles' })}>{tProf('manage')}</Button>
          <Button tone="primary" onClick={onClose}>
            {tCommon('done')}
          </Button>
        </>
      }
    >
      <div className="flex min-h-80 gap-5">
        <nav aria-label={t('title')} className="grid w-36 shrink-0 content-start gap-1">
          {TAB_KEYS.map(([id, key]) => (
            <button key={id} type="button" aria-current={tab === id} className={cx('h-8 rounded-md px-3 text-left', tab === id ? 'bg-accent/20 text-white' : 'text-muted hover:bg-raised hover:text-ink')} onClick={() => setTab(id)}>
              {t(key)}
            </button>
          ))}
        </nav>
        <div className="grid max-h-[60vh] min-w-0 flex-1 content-start gap-4 overflow-y-auto pr-1">
          {busy && tab !== 'audio' && tab !== 'hotkeys' && tab !== 'camera' && tab !== 'appearance' && (
            <p className="text-amber-300">{t('stopOutputsHint')}</p>
          )}
          <Content />
        </div>
      </div>
    </Modal>
  );
}
