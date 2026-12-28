import { QRCodeSVG } from 'qrcode.react';
import logo from '../assets/logo.webp';
import { SHORTCUTS } from '../hooks/useShortcuts';
import { useT } from '../lang';
import { HOTKEY_GROUPS } from '../lib/hotkeys';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { useStudioStore } from '../store/useStudioStore';
import { shortcutText } from './Menu';
import { Button, Modal } from './ui';

export function CertificateDialog({ onClose }: { onClose: () => void }) {
  const t = useT('updates');
  const info = useRuntimeStore((state) => state.info);
  const url = info ? `${info.baseUrl}/ca.crt` : '';
  return (
    <Modal title={t('certTitle')} width="max-w-2xl" onClose={onClose}>
      <div className="grid gap-5 select-text">
        <div className="flex items-center gap-4">
          <div className="shrink-0 rounded-md bg-white p-2">{url && <QRCodeSVG value={url} size={104} title="Certificate download" />}</div>
          <p className="text-pretty text-muted">
            This is optional. Without it, your phone shows a warning the first time: choose the advanced option, then continue to the page. To remove the warning, scan this code and install the certificate.
          </p>
        </div>
        <section>
          <h3 className="mb-1.5 font-semibold">iPhone and iPad (Safari)</h3>
          <ol className="grid list-decimal gap-1 pl-5 text-muted marker:text-ink">
            <li>Open the link and allow the profile download.</li>
            <li>In Settings, General, VPN &amp; Device Management, install the StreamLink Live profile.</li>
            <li>In Settings, General, About, Certificate Trust Settings, turn on StreamLink Live.</li>
          </ol>
        </section>
        <section>
          <h3 className="mb-1.5 font-semibold">Android (Chrome)</h3>
          <ol className="grid list-decimal gap-1 pl-5 text-muted marker:text-ink">
            <li>Open the link and download the file.</li>
            <li>In Settings, search for “CA certificate”, and choose to install it from storage.</li>
            <li>Select streamlink-live-ca.crt and confirm.</li>
          </ol>
        </section>
        <p className="text-xs text-muted">
          The certificate only works for private network addresses, not for websites. SHA-256: <span className="font-mono break-all">{info?.caFingerprint}</span>
        </p>
      </div>
    </Modal>
  );
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const t = useT('updates');
  const tCommon = useT('common');
  const info = useRuntimeStore((state) => state.info);
  const hotkeys = useStudioStore((state) => state.settings.hotkeys);
  const openDialog = useStudioStore((state) => state.openDialog);
  const bound = HOTKEY_GROUPS.flatMap((group) =>
    group.items
      .filter((item) => hotkeys[item.action])
      .map((item): [string, string] => [hotkeys[item.action], item.label]),
  );
  return (
    <Modal
      title={t('helpTitle')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={() => openDialog({ kind: 'updates' })}>{t('checkForUpdates')}</Button>
          <Button onClick={() => openDialog({ kind: 'settings', tab: 'hotkeys' })}>{t('customizeHotkeys')}</Button>
          <Button tone="primary" onClick={onClose}>
            {tCommon('done')}
          </Button>
        </>
      }
    >
      <div className="mb-5 flex items-center gap-3.5 border-b border-line pb-4">
        <img src={logo} alt="StreamLink Live" className="size-14 shrink-0 rounded-lg border border-line object-cover" />
        <div>
          <div className="font-semibold">StreamLink Live</div>
          <p className="text-xs text-muted">
            Version {info?.version ?? '1.0.0'} · FFmpeg {info?.ffmpeg.version ?? 'not found'}
          </p>
        </div>
      </div>
      <dl className="grid max-h-[50vh] grid-cols-[auto_1fr] gap-x-5 gap-y-2 overflow-y-auto pr-1">
        {[...bound, ...SHORTCUTS].map(([keys, action], index) => (
          <div key={keys + action + index} className="contents">
            <dt className="font-medium whitespace-nowrap">{shortcutText(keys)}</dt>
            <dd className="text-muted">{shortcutText(action)}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
