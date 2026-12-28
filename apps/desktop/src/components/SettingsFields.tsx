import { useT } from '../lang';
import { isOutputActive, useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import type { EncoderChoice, Resolution } from '../types';
import { Field } from './ui';

const ENCODER_NAMES: Record<string, string> = {
  h264_videotoolbox: 'Apple VideoToolbox (hardware)',
  h264_nvenc: 'NVIDIA NVENC (hardware)',
  h264_amf: 'AMD AMF (hardware)',
  libx264: 'x264 (software)',
};

export const useOutputsBusy = () => useRuntimeStore((state) => Object.values(state.outputs).some(isOutputActive));

export function FormatFields() {
  const t = useT('settings');
  const video = useStudioStore((state) => state.settings.video);
  const update = useStudioStore((state) => state.updateSettings);
  const busy = useOutputsBusy();
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label={t('resolution')}>
        {(id) => (
          <select id={id} className="field" disabled={busy} value={video.resolution} onChange={(event) => update('video', { resolution: event.target.value as Resolution })}>
            <option value="1920x1080">1920 × 1080 (16:9 Landscape)</option>
            <option value="1280x720">1280 × 720 (16:9 Landscape)</option>
            <option value="1080x1920">1080 × 1920 (9:16 Portrait)</option>
            <option value="720x1280">720 × 1280 (9:16 Portrait)</option>
          </select>
        )}
      </Field>
      <Field label={t('frameRate')}>
        {(id) => (
          <select id={id} className="field" disabled={busy} value={video.fps} onChange={(event) => update('video', { fps: Number(event.target.value) as 30 | 60 })}>
            <option value={60}>60 fps</option>
            <option value={30}>30 fps</option>
          </select>
        )}
      </Field>
    </div>
  );
}

export function VideoBitrateField() {
  const t = useT('settings');
  const bitrate = useStudioStore((state) => state.settings.video.bitrate);
  const update = useStudioStore((state) => state.updateSettings);
  const busy = useOutputsBusy();
  return (
    <Field label={t('streamBitrate', { kbps: bitrate })}>
      {(id) => (
        <input id={id} type="range" min={2500} max={8000} step={100} disabled={busy} value={bitrate} className="w-full accent-accent" onChange={(event) => update('video', { bitrate: Number(event.target.value) })} />
      )}
    </Field>
  );
}

export function EncoderField() {
  const t = useT('settings');
  const encoder = useStudioStore((state) => state.settings.video.encoder);
  const update = useStudioStore((state) => state.updateSettings);
  const ffmpeg = useRuntimeStore((state) => state.info?.ffmpeg);
  const busy = useOutputsBusy();
  const best = ffmpeg?.encoders[0];
  const missing = encoder !== 'auto' && ffmpeg !== undefined && !ffmpeg.encoders.includes(encoder);
  return (
    <Field label={t('videoEncoder')} hint={missing ? 'This encoder doesn’t work on this computer. Choose Automatic.' : undefined}>
      {(id) => (
        <select id={id} className="field" disabled={busy} value={encoder} onChange={(event) => update('video', { encoder: event.target.value as EncoderChoice })}>
          <option value="auto">Automatic{best ? `: ${ENCODER_NAMES[best]}` : ''}</option>
          {ffmpeg?.encoders.map((name) => (
            <option key={name} value={name}>
              {ENCODER_NAMES[name]}
            </option>
          ))}
          {missing && <option value={encoder}>{ENCODER_NAMES[encoder]}</option>}
        </select>
      )}
    </Field>
  );
}
