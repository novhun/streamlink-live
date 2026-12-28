import { Radar } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { errorText } from '../lib/format';
import { mediaKey } from '../lib/media';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import type { CameraStream, FoundCamera, SourceOf } from '../types';
import { Button, cx, Field } from './ui';

const BRANDS: Record<string, { name: string; address: (ip: string) => string; hint?: string }> = {
  tapo: {
    name: 'TP-Link Tapo',
    address: (ip) => `rtsp://${ip}:554/stream1`,
    hint: 'First create a camera account in the Tapo app: camera settings, Advanced Settings, Camera Account.',
  },
  reolink: { name: 'Reolink', address: (ip) => `rtsp://${ip}:554/Preview_01_main`, hint: 'Turn on RTSP in the camera’s network settings. Battery models don’t have it.' },
  hikvision: { name: 'Hikvision', address: (ip) => `rtsp://${ip}:554/Streaming/Channels/101` },
  dahua: { name: 'Dahua', address: (ip) => `rtsp://${ip}:554/cam/realmonitor?channel=1&subtype=0` },
  ezviz: { name: 'EZVIZ', address: (ip) => `rtsp://${ip}:554/ch1/main`, hint: 'The username is admin, and the password is the code on the camera’s label.' },
  ipwebcam: { name: '“IP Webcam” app (Android)', address: (ip) => `http://${ip}:8080/video` },
};

export function IpCameraFields({ source }: { source: SourceOf<'ipcam'> }) {
  const update = useStudioStore((state) => state.updateSource);
  const status = useRuntimeStore((state) => state.media[mediaKey(source) ?? '']);
  const [draft, setDraft] = useState(source.settings);
  const [brand, setBrand] = useState('');
  const [ip, setIp] = useState('');
  const [found, setFound] = useState<FoundCamera[] | null>(null);
  const [selected, setSelected] = useState<FoundCamera | null>(null);
  const [streams, setStreams] = useState<CameraStream[]>([]);
  const [busy, setBusy] = useState<'search' | 'streams' | null>(null);
  const [error, setError] = useState('');

  const connect = (settings = draft) => {
    const address = settings.url.trim();
    if (!/^(rtsps?|rtmps?|https?|srt):\/\/[^/]/i.test(address)) {
      setError('Enter an address that starts with rtsp://, http://, rtmp:// or srt://.');
      return;
    }
    setError('');
    update(source.id, { settings: { ...settings, url: address } });
  };
  const run = async (task: 'search' | 'streams', work: () => Promise<void>) => {
    setBusy(task);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(null);
    }
  };
  const search = () => run('search', async () => setFound(await api.findCameras()));
  const useFound = (camera: FoundCamera) =>
    run('streams', async () => {
      setSelected(camera);
      setStreams([]);
      const offered = await api.cameraStreams(camera.service, draft.username, draft.password);
      setStreams(offered);
      const settings = { ...draft, url: offered[0]?.url ?? draft.url };
      setDraft(settings);
      connect(settings);
    });
  const fillAddress = (nextBrand: string, nextIp: string) => {
    setBrand(nextBrand);
    setIp(nextIp);
    const make = BRANDS[nextBrand]?.address;
    if (make && nextIp.trim()) setDraft({ ...draft, url: make(nextIp.trim()) });
  };

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        connect();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Camera username">
          {(id) => <input id={id} className="field" autoComplete="off" spellCheck={false} value={draft.username} onChange={(event) => setDraft({ ...draft, username: event.target.value })} />}
        </Field>
        <Field label="Camera password">
          {(id) => <input id={id} type="password" className="field" autoComplete="off" value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} />}
        </Field>
      </div>

      <section className="grid gap-2 rounded-lg border border-line p-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted">Find ONVIF cameras on your Wi-Fi. Enter the login first if the camera has one.</p>
          <Button disabled={busy !== null} onClick={() => void search()}>
            <Radar size={14} /> {busy === 'search' ? 'Searching…' : 'Search'}
          </Button>
        </div>
        {found?.length === 0 && <p>No camera answered. Some have ONVIF turned off, so enter the address below.</p>}
        {found?.map((camera) => (
          <button
            key={camera.service}
            type="button"
            disabled={busy !== null}
            aria-pressed={selected?.service === camera.service}
            className={cx('flex h-9 items-center gap-3 rounded-md border px-3 text-left', selected?.service === camera.service ? 'border-accent bg-accent/15' : 'border-line hover:border-edge')}
            onClick={() => void useFound(camera)}
          >
            <span className="flex-1 truncate">{camera.name}</span>
            <span className="text-muted tabular-nums">{busy === 'streams' && selected?.service === camera.service ? 'Connecting…' : camera.ip}</span>
          </button>
        ))}
        {streams.length > 1 && (
          <Field label="Stream" hint="A smaller stream uses less of your computer and Wi-Fi.">
            {(id) => (
              <select
                id={id}
                className="field"
                value={draft.url}
                onChange={(event) => {
                  const settings = { ...draft, url: event.target.value };
                  setDraft(settings);
                  connect(settings);
                }}
              >
                {streams.map((stream) => (
                  <option key={stream.url} value={stream.url}>
                    {stream.name}
                    {stream.width > 0 && ` (${stream.width} × ${stream.height})`}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Camera type">
          {(id) => (
            <select id={id} className="field" value={brand} onChange={(event) => fillAddress(event.target.value, ip)}>
              <option value="">Other</option>
              {Object.entries(BRANDS).map(([value, { name }]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Camera IP address">
          {(id) => <input id={id} className="field" placeholder="192.168.1.50" disabled={!brand} value={ip} onChange={(event) => fillAddress(brand, event.target.value)} />}
        </Field>
      </div>
      {BRANDS[brand]?.hint && <p className="text-xs text-pretty text-muted">{BRANDS[brand].hint}</p>}

      <Field label="Stream address" hint="RTSP, MJPEG, HLS, RTMP or SRT. The picture is shown without the camera’s sound.">
        {(id) => (
          <div className="flex gap-1.5">
            <input id={id} className="field font-mono text-xs" placeholder="rtsp://192.168.1.50:554/stream1" spellCheck={false} value={draft.url} onChange={(event) => setDraft({ ...draft, url: event.target.value })} />
            <Button type="submit" tone="primary">
              Connect
            </Button>
          </div>
        )}
      </Field>
      {error && <p className="text-red-300">{error}</p>}
      {status && status.state !== 'error' && (
        <p role="status" className="flex items-center gap-2">
          <span className={cx('size-2 rounded-full', status.state === 'ready' ? 'bg-good' : 'bg-warn')} />
          {status.state === 'ready' ? 'Connected' : 'Connecting…'}
        </p>
      )}
    </form>
  );
}
