import { Cctv, Copy, ShieldCheck, Unplug } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef } from 'react';
import { disconnectPhone } from '../hooks/useWebRTC';
import { phoneList, type PhoneState, useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import { copyCameraLink } from './MenuBar';
import { Button, cx, IconButton, Panel } from './ui';

const STATUS: Record<PhoneState['status'], string> = {
  connecting: 'Connecting',
  connected: 'Connected',
  reconnecting: 'Reconnecting',
};

function Thumbnail({ stream, latency }: { stream: MediaStream; latency: number | null | undefined }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
  }, [stream]);
  return (
    <div className="relative aspect-video overflow-hidden rounded-md bg-black">
      {/* Muted: the mixer handles the phone's sound. */}
      <video ref={video} autoPlay muted playsInline aria-label="Phone camera" className="size-full object-contain" />
      <span title="Network round trip to the phone" className="absolute right-1 bottom-1 rounded bg-black/70 px-1.5 py-0.5 text-xs tabular-nums">
        Delay: {latency == null ? '–' : `${latency}ms`}
      </span>
    </div>
  );
}

/** One phone gets the full width. More phones share the width in pairs. */
function Phone({ slot, phone, compact }: { slot: number; phone: PhoneState; compact: boolean }) {
  return (
    <div role="group" aria-label={`Camera ${slot}`} className="grid min-w-0 content-start gap-1.5">
      <div className="flex h-7 items-center gap-2">
        <span className={cx('size-2 shrink-0 rounded-full', phone.status === 'connected' ? 'bg-good' : 'bg-warn')} />
        <span role="status" title={`${STATUS[phone.status]}: ${phone.deviceName}`} className="min-w-0 flex-1 truncate">
          {compact ? `${slot}` : STATUS[phone.status]}
          <span className="text-muted"> · {phone.deviceName}</span>
        </span>
        {compact ? (
          <IconButton label={`Disconnect camera ${slot}`} className="size-6" onClick={() => disconnectPhone(slot)}>
            <Unplug size={13} />
          </IconButton>
        ) : (
          <Button className="h-7 px-2" onClick={() => disconnectPhone(slot)}>
            <Unplug size={13} /> Disconnect
          </Button>
        )}
      </div>
      {phone.stream && <Thumbnail stream={phone.stream} latency={phone.stats?.latencyMs} />}
    </div>
  );
}

export function WifiCamCard() {
  const info = useRuntimeStore((state) => state.info);
  const phones = phoneList(useRuntimeStore((state) => state.phones));
  const addSource = useStudioStore((state) => state.addSource);
  const openDialog = useStudioStore((state) => state.openDialog);
  return (
    <Panel
      title="Wi-Fi Camera"
      className="shrink-0"
      actions={
        <IconButton label="How to trust the certificate" onClick={() => openDialog({ kind: 'certificate' })}>
          <ShieldCheck size={15} />
        </IconButton>
      }
    >
      <div className="grid gap-2.5 p-3">
        <div className="flex gap-3">
          <div className="size-[116px] shrink-0 rounded-md bg-white p-2">
            {info && <QRCodeSVG value={info.pairingUrl} size={100} level="M" title="Scan to connect a phone camera" />}
          </div>
          <div className="grid min-w-0 content-center gap-1.5">
            <p className="text-pretty text-muted">Scan with up to 4 phones on the same Wi-Fi.</p>
            <p className="text-muted">
              Code{' '}
              <output aria-label="Pairing code" className="font-mono text-[15px] font-semibold text-ink select-text">
                {info?.pairingCode ?? '······'}
              </output>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 rounded-md bg-base pl-2.5">
          <span className="min-w-0 flex-1 truncate font-mono text-xs select-text">{info?.baseUrl ?? 'Starting…'}</span>
          <IconButton label="Copy camera link" disabled={!info} onClick={() => void copyCameraLink()}>
            <Copy size={13} />
          </IconButton>
        </div>
        {phones.length === 0 ? (
          <div role="status" className="flex h-7 items-center gap-2">
            <span className="size-2 rounded-full bg-muted" /> Waiting for a phone
          </div>
        ) : (
          <div className={cx('grid gap-2.5', phones.length > 1 && 'grid-cols-2')}>
            {phones.map(([slot, phone]) => (
              <Phone key={slot} slot={slot} phone={phone} compact={phones.length > 1} />
            ))}
          </div>
        )}
        <Button onClick={() => addSource('ipcam')}>
          <Cctv size={14} /> Add network camera
        </Button>
      </div>
    </Panel>
  );
}
