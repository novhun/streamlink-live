import { Copy, ShieldCheck, Unplug } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef } from 'react';
import { disconnectPhone } from '../hooks/useWebRTC';
import { type PhoneState, useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import { copyCameraLink } from './MenuBar';
import { Button, cx, IconButton, Panel } from './ui';

const STATUS: Record<PhoneState['status'], string> = {
  waiting: 'Waiting for a phone',
  connecting: 'Connecting',
  connected: 'Connected',
  reconnecting: 'Reconnecting',
};

function Thumbnail({ stream }: { stream: MediaStream }) {
  const video = useRef<HTMLVideoElement>(null);
  const latency = useRuntimeStore((state) => state.phone.stats?.latencyMs);
  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
  }, [stream]);
  return (
    <div className="relative aspect-video overflow-hidden rounded-md bg-black">
      {/* Muted: the mixer handles the phone's sound. */}
      <video ref={video} autoPlay muted playsInline aria-label="Phone camera" className="size-full object-contain" />
      <span title="Network round trip to the phone" className="absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1.5 py-0.5 text-xs tabular-nums">
        Delay: {latency == null ? '–' : `${latency}ms`}
      </span>
    </div>
  );
}

export function WifiCamCard() {
  const info = useRuntimeStore((state) => state.info);
  const phone = useRuntimeStore((state) => state.phone);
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
            <p className="text-pretty text-muted">Scan with your phone’s camera, on the same Wi-Fi.</p>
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
        <div className="flex h-7 items-center gap-2">
          <span className={cx('size-2 shrink-0 rounded-full', phone.status === 'connected' ? 'bg-good' : phone.status === 'waiting' ? 'bg-muted' : 'bg-warn')} />
          <span role="status" className="min-w-0 flex-1 truncate">
            {STATUS[phone.status]}
            {phone.deviceName && <span className="text-muted"> · {phone.deviceName}</span>}
          </span>
          {phone.status !== 'waiting' && (
            <Button className="h-7 px-2" onClick={disconnectPhone}>
              <Unplug size={13} /> Disconnect
            </Button>
          )}
        </div>
        {phone.stream && <Thumbnail stream={phone.stream} />}
      </div>
    </Panel>
  );
}
