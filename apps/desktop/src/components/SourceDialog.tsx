import { Pause, Play, RefreshCw, RotateCcw, Upload } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { CaptureTarget, MediaAccess } from '../../electron/shared';
import { useMediaDevices } from '../hooks/useMediaDevices';
import { api } from '../lib/api';
import { errorText } from '../lib/format';
import { clamp } from '../lib/geometry';
import { mediaKey, mediaManager } from '../lib/media';
import { wouldCycleScene } from '../lib/sceneGraph';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { editSceneId, useStudioStore } from '../store/useStudioStore';
import { MAX_PHONES, type Source, type SourceOf, type TextSettings } from '../types';
import { IpCameraFields } from './IpCameraFields';
import { Button, cx, Field, Modal, Switch } from './ui';

const FONTS = [
  ['system-ui, sans-serif', 'System'],
  ['Arial, Helvetica, sans-serif', 'Arial'],
  ['Georgia, serif', 'Georgia'],
  ['Impact, "Arial Narrow", sans-serif', 'Impact'],
  ['"Courier New", monospace', 'Courier New'],
] as const;

function CapturePicker({ source }: { source: SourceOf<'display'> | SourceOf<'window'> }) {
  const update = useStudioStore((state) => state.updateSource);
  const [targets, setTargets] = useState<CaptureTarget[] | null>(null);
  const [access, setAccess] = useState<MediaAccess>('granted');
  const [error, setError] = useState('');
  const kind = source.type === 'display' ? 'screen' : 'window';
  const refresh = useCallback(async () => {
    try {
      setTargets(await window.streamlink.listCaptureTargets(kind, true));
      setError('');
    } catch (failure) {
      setTargets([]);
      setError(errorText(failure));
    }
    // macOS asks for permission during the first listing, so check after it.
    setAccess(await window.streamlink.screenAccess());
  }, [kind]);
  useEffect(() => void refresh(), [refresh]);

  return (
    <div className="grid gap-3">
      {access !== 'granted' && (
        <div className="grid gap-2 rounded-md border border-warn/40 bg-warn/10 p-3">
          <p>Allow screen recording for this app in System Settings, then quit and open it again.</p>
          <Button className="justify-self-start" onClick={() => void window.streamlink.openPrivacySettings('screen')}>
            Open privacy settings
          </Button>
        </div>
      )}
      {error && <p className="text-red-300">{error}</p>}
      <div className="grid grid-cols-3 gap-2.5">
        {targets?.map((target) => (
          <button
            key={target.id}
            type="button"
            aria-pressed={source.settings.targetId === target.id}
            className={cx('grid gap-1.5 rounded-lg border p-1.5 text-left', source.settings.targetId === target.id ? 'border-accent bg-accent/15' : 'border-line hover:border-edge')}
            onClick={() => update(source.id, { settings: { targetId: target.id, displayId: target.displayId, targetName: target.name } })}
          >
            <span className="grid aspect-video place-items-center overflow-hidden rounded bg-black">
              {target.thumbnail && <img src={target.thumbnail} alt="" className="max-h-full max-w-full" />}
            </span>
            <span className="truncate" title={target.name}>
              {target.name}
            </span>
          </button>
        ))}
      </div>
      {targets?.length === 0 && !error && <p className="text-muted">Nothing to capture was found.</p>}
      <Button className="justify-self-start" onClick={() => void refresh()}>
        <RefreshCw size={13} /> Refresh
      </Button>
    </div>
  );
}

function WebcamPicker({ source }: { source: SourceOf<'webcam'> }) {
  const update = useStudioStore((state) => state.updateSource);
  const cameras = useMediaDevices('videoinput');
  return (
    <Field label="Camera" hint={cameras.length === 0 ? 'No camera was found. Connect one, or allow camera access.' : undefined}>
      {(id) => (
        <select
          id={id}
          className="field"
          value={source.settings.deviceId ?? ''}
          onChange={({ target }) => {
            const camera = cameras.find((device) => device.deviceId === target.value);
            update(source.id, { settings: { deviceId: camera?.deviceId ?? null, deviceName: camera?.label ?? '' } });
          }}
        >
          <option value="">Choose a camera</option>
          {cameras.map((camera, index) => (
            <option key={camera.deviceId} value={camera.deviceId}>
              {camera.label || `Camera ${index + 1}`}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

function ImagePicker({ source }: { source: SourceOf<'image'> }) {
  const update = useStudioStore((state) => state.updateSource);
  const [error, setError] = useState('');
  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      update(source.id, { settings: { asset: await api.uploadImage(file), fileName: file.name } });
      setError('');
    } catch (failure) {
      setError(errorText(failure));
    }
  };
  return (
    <div className="grid gap-3">
      <Field label="Image / Animated GIF" hint="PNG, JPEG, WebP or animated GIF, up to 40 MB. The app keeps its own copy.">
        {(id) => (
          <div className="grid gap-2">
            <label className="flex h-20 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-edge hover:border-accent has-focus-visible:border-accent">
              <Upload size={16} /> {source.settings.fileName || 'Choose an image or GIF'}
              <input id={id} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(event) => void upload(event.target.files?.[0])} />
            </label>
            {error && <p className="text-red-300">{error}</p>}
          </div>
        )}
      </Field>
      <Switch
        compact
        label="Loop animation (GIF / WebP)"
        checked={source.settings.loop !== false}
        onChange={(loop) => update(source.id, { settings: { loop } })}
      />
    </div>
  );
}

function MediaFields({ source }: { source: SourceOf<'media'> }) {
  const update = useStudioStore((state) => state.updateSource);
  const { settings } = source;
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(() => mediaManager.isMediaPaused(source.id));

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const uploaded = await api.uploadMedia(file);
      const isDefaultName = /^Video \/ Audio( \d+)?$/.test(source.name);
      const baseName = file.name.replace(/\.[^.]+$/, '');
      update(source.id, {
        ...(isDefaultName && baseName ? { name: baseName } : {}),
        settings: { asset: uploaded.asset, fileName: file.name, kind: uploaded.kind },
      });
      setPaused(false);
      setError('');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setUploading(false);
    }
  };

  const set = (patch: Partial<SourceOf<'media'>['settings']>) => update(source.id, { settings: patch });

  return (
    <div className="grid gap-3">
      <Field label="Video or Audio file" hint="MP4, WebM, MOV, MP3, WAV, OGG, M4A, AAC or FLAC, up to 250 MB. Supports looping & audio mixing.">
        {(id) => (
          <div className="grid gap-2">
            <label className="flex h-20 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-edge hover:border-accent has-focus-visible:border-accent">
              <Upload size={16} /> {uploading ? 'Uploading…' : settings.fileName || 'Choose a video or audio file'}
              <input
                id={id}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/ogg,audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/aac,audio/flac,.mp4,.m4v,.webm,.mov,.ogv,.mp3,.wav,.ogg,.m4a,.aac,.flac"
                className="sr-only"
                onChange={(event) => void upload(event.target.files?.[0])}
              />
            </label>
            {error && <p className="text-red-300">{error}</p>}
          </div>
        )}
      </Field>

      {settings.asset && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => {
              mediaManager.toggleMediaPlay(source.id);
              setPaused(mediaManager.isMediaPaused(source.id));
            }}
          >
            {paused ? <Play size={13} /> : <Pause size={13} />}
            {paused ? 'Play' : 'Pause'}
          </Button>
          <Button
            onClick={() => {
              mediaManager.restartMedia(source.id);
              setPaused(false);
            }}
          >
            <RotateCcw size={13} /> Restart
          </Button>
          <span className="ml-auto text-xs text-muted uppercase">{settings.kind}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Switch compact label="Loop playback" checked={settings.loop} onChange={(loop) => set({ loop })} />
        <Switch compact label="Mute audio" checked={settings.muted} onChange={(muted) => set({ muted })} />
        <Switch compact label="Restart when shown" checked={settings.restartOnShow} onChange={(restartOnShow) => set({ restartOnShow })} />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Field label={`Volume: ${Math.round((settings.volume ?? 1) * 100)}%`}>
          {(id) => (
            <input
              id={id}
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={settings.volume ?? 1}
              className="w-full accent-accent"
              onChange={(event) => set({ volume: Number(event.target.value) })}
            />
          )}
        </Field>
        <Field label={`Playback speed: ${(settings.playbackRate ?? 1).toFixed(2)}×`}>
          {(id) => (
            <input
              id={id}
              type="range"
              min={0.5}
              max={2}
              step={0.05}
              value={settings.playbackRate ?? 1}
              className="w-full accent-accent"
              onChange={(event) => set({ playbackRate: Number(event.target.value) })}
            />
          )}
        </Field>
      </div>
    </div>
  );
}

function TextFields({ source }: { source: SourceOf<'text'> }) {
  const update = useStudioStore((state) => state.updateSource);
  const { settings } = source;
  const set = (patch: Partial<TextSettings>) => update(source.id, { settings: patch });
  return (
    <>
      <Field label="Text">
        {(id) => <textarea id={id} rows={3} className="field h-auto py-2" value={settings.text} onChange={(event) => set({ text: event.target.value })} />}
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Font">
          {(id) => (
            <select id={id} className="field" value={settings.fontFamily} onChange={(event) => set({ fontFamily: event.target.value })}>
              {FONTS.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Size">
          {(id) => (
            <input id={id} type="number" min={8} max={400} className="field" value={settings.fontSize} onChange={(event) => set({ fontSize: clamp(Number(event.target.value) || 8, 8, 400) })} />
          )}
        </Field>
        <Field label="Alignment">
          {(id) => (
            <select id={id} className="field" value={settings.align} onChange={(event) => set({ align: event.target.value as TextSettings['align'] })}>
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
            </select>
          )}
        </Field>
        <Field label="Color">
          {(id) => <input id={id} type="color" className="field p-1" value={settings.color} onChange={(event) => set({ color: event.target.value })} />}
        </Field>
        <Field label="Background">
          {(id) => (
            <input id={id} type="color" className="field p-1 disabled:opacity-40" disabled={!settings.background} value={settings.background ?? '#000000'} onChange={(event) => set({ background: event.target.value })} />
          )}
        </Field>
      </div>
      <div className="flex gap-6">
        <Switch compact label="Bold" checked={settings.bold} onChange={(bold) => set({ bold })} />
        <Switch compact label="Show background" checked={settings.background !== null} onChange={(on) => set({ background: on ? '#0f131a' : null })} />
      </div>
    </>
  );
}

function BrowserFields({ source }: { source: SourceOf<'browser'> }) {
  const update = useStudioStore((state) => state.updateSource);
  const [draft, setDraft] = useState({ url: source.settings.url, width: source.settings.width, height: source.settings.height });
  const [error, setError] = useState('');
  const apply = () => {
    const text = draft.url.trim();
    try {
      const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('protocol');
      setError('');
      const size = { width: clamp(Math.round(draft.width) || 1280, 16, 1920), height: clamp(Math.round(draft.height) || 720, 16, 1080) };
      setDraft({ url: url.href, ...size });
      update(source.id, { settings: { url: url.href, ...size } });
    } catch {
      setError('Enter a web address, such as https://example.com/overlay.');
    }
  };
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
    >
      <Field label="Web address" hint="The page is shown without its sound. Transparent pages keep their transparency.">
        {(id) => <input id={id} className="field" placeholder="https://" value={draft.url} onChange={(event) => setDraft({ ...draft, url: event.target.value })} />}
      </Field>
      {error && <p className="text-red-300">{error}</p>}
      <div className="grid grid-cols-3 items-end gap-3">
        <Field label="Width">
          {(id) => <input id={id} type="number" min={16} max={1920} className="field" value={draft.width} onChange={(event) => setDraft({ ...draft, width: Number(event.target.value) })} />}
        </Field>
        <Field label="Height">
          {(id) => <input id={id} type="number" min={16} max={1080} className="field" value={draft.height} onChange={(event) => setDraft({ ...draft, height: Number(event.target.value) })} />}
        </Field>
        <Button type="submit">Load page</Button>
      </div>
    </form>
  );
}

function PhoneFields({ source }: { source: SourceOf<'wificam'> }) {
  const update = useStudioStore((state) => state.updateSource);
  const phones = useRuntimeStore((state) => state.phones);
  return (
    <Field label="Phone" hint="Phones get their number in the order that they scan the QR code. Choose the size, frame rate and lens on the phone.">
      {(id) => (
        <select id={id} className="field" value={source.settings.slot} onChange={(event) => update(source.id, { settings: { slot: Number(event.target.value) } })}>
          {Array.from({ length: MAX_PHONES }, (_, index) => index + 1).map((slot) => (
            <option key={slot} value={slot}>
              Camera {slot}: {phones[slot]?.deviceName ?? 'not connected'}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

function SceneFields({ source }: { source: SourceOf<'scene'> }) {
  const scenes = useStudioStore((state) => state.scenes);
  const update = useStudioStore((state) => state.updateSource);
  const ownerId =
    scenes.find((scene) => scene.sources.some((item) => item.id === source.id))?.id ?? editSceneId(useStudioStore.getState());
  const available = scenes.filter((scene) => !wouldCycleScene(scenes, ownerId, scene.id));
  const missing = Boolean(source.settings.sceneId && !scenes.some((scene) => scene.id === source.settings.sceneId));

  return (
    <Field
      label="Scene"
      hint={
        available.length === 0
          ? 'Create another scene first to nest it here.'
          : 'The selected scene renders live inside this source with transparency, transforms, and effects.'
      }
    >
      {(id) => (
        <select
          id={id}
          className="field"
          value={source.settings.sceneId ?? ''}
          onChange={(event) => {
            const sceneId = event.target.value || null;
            const picked = scenes.find((scene) => scene.id === sceneId);
            const autoName = /^Scene( \d+)?$/.test(source.name) && picked ? picked.name : undefined;
            update(source.id, { ...(autoName ? { name: autoName } : {}), settings: { sceneId } });
          }}
        >
          <option value="">Choose a scene</option>
          {missing && <option value={source.settings.sceneId ?? ''}>Deleted scene</option>}
          {available.map((scene) => (
            <option key={scene.id} value={scene.id}>
              {scene.name} ({scene.sources.length} {scene.sources.length === 1 ? 'source' : 'sources'})
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

function SourceFields({ source }: { source: Source }) {
  switch (source.type) {
    case 'display':
    case 'window':
      return <CapturePicker source={source} />;
    case 'webcam':
      return <WebcamPicker source={source} />;
    case 'image':
      return <ImagePicker source={source} />;
    case 'media':
      return <MediaFields source={source} />;
    case 'text':
      return <TextFields source={source} />;
    case 'browser':
      return <BrowserFields source={source} />;
    case 'ipcam':
      return <IpCameraFields source={source} />;
    case 'wificam':
      return <PhoneFields source={source} />;
    case 'scene':
      return <SceneFields source={source} />;
  }
}

export function SourceDialog({ source, onClose }: { source: Source; onClose: () => void }) {
  const update = useStudioStore((state) => state.updateSource);
  const status = useRuntimeStore((state) => state.media[mediaKey(source) ?? '']);
  return (
    <Modal
      title={source.name}
      width={source.type === 'display' || source.type === 'window' ? 'max-w-3xl' : 'max-w-xl'}
      onClose={onClose}
      footer={
        <Button tone="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="grid gap-4">
        <Field label="Name">
          {(id) => <input id={id} className="field" maxLength={60} defaultValue={source.name} onBlur={(event) => event.target.value.trim() !== source.name && update(source.id, { name: event.target.value })} />}
        </Field>
        <SourceFields source={source} />
        {status?.state === 'error' && (
          <div className="flex items-center justify-between gap-3 rounded-md border border-bad/40 bg-bad/10 p-3">
            <p>{status.message}</p>
            <Button onClick={() => mediaManager.retry(source)}>Try again</Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
