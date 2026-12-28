import { ArrowUpCircle, CheckCircle2, Download, ExternalLink, RefreshCw } from 'lucide-react';
import { useEffect } from 'react';
import type { ReleaseEntry } from '../../electron/shared';
import logo from '../assets/logo.webp';
import bundledReleases from '../assets/releases.json';
import { useT } from '../lang';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { Button, cx, Modal } from './ui';

interface BundledRelease {
  version: string;
  tag: string;
  date: string;
  source?: string;
  notes: string;
}

const REPO_URL = 'https://github.com/novhun/streamlink-live';

function formatBytes(bytes: number): string {
  if (!bytes) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function mergeReleases(github: ReleaseEntry[], local: BundledRelease[]): ReleaseEntry[] {
  const seen = new Set(github.map((r) => r.tag));
  const merged = [...github];
  for (const item of local) {
    if (seen.has(item.tag)) continue;
    merged.push({
      version: item.version,
      tag: item.tag,
      name: `StreamLink Live ${item.tag}`,
      date: item.date,
      notes: item.notes,
      htmlUrl: `${REPO_URL}/releases/tag/${item.tag}`,
      assets: [],
      recommendedAsset: null,
    });
  }
  return merged;
}

export function UpdatesDialog({ onClose }: { onClose: () => void }) {
  const t = useT('updates');
  const tCommon = useT('common');
  const updates = useRuntimeStore((state) => state.updates);
  const checking = useRuntimeStore((state) => state.checkingUpdates);
  const checkUpdates = useRuntimeStore((state) => state.checkUpdates);
  const backendVersion = useRuntimeStore((state) => state.info?.version);

  useEffect(() => {
    if (!updates && !checking) void checkUpdates();
  }, [updates, checking, checkUpdates]);

  const currentVersion = updates?.currentVersion ?? backendVersion ?? '1.0.0';
  const releases = mergeReleases(updates?.releases ?? [], bundledReleases as BundledRelease[]);
  const latest = updates?.releases[0] ?? null;
  const repoUrl = updates?.repoUrl ?? REPO_URL;

  const openDownloadWindow = (url: string) => {
    void window.streamlink.openExternal(url);
  };

  return (
    <Modal
      title={t('title')}
      width="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          <Button disabled={checking} onClick={() => void checkUpdates()}>
            <RefreshCw size={14} className={checking ? 'animate-spin' : undefined} />
            {checking ? t('checking') : t('checkAgain')}
          </Button>
          <Button onClick={() => openDownloadWindow(`${repoUrl}/releases`)}>
            <ExternalLink size={14} /> {t('allGithubReleases')}
          </Button>
          <Button tone="primary" onClick={onClose}>
            {tCommon('done')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {/* Status summary banner */}
        <div
          className={cx(
            'flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3.5',
            updates?.updateAvailable ? 'border-accent/60 bg-accent/15' : 'border-line bg-well',
          )}
        >
          <div className="flex items-center gap-3">
            <img src={logo} alt="StreamLink Live" className="size-12 shrink-0 rounded-lg border border-line object-cover" />
            <div>
              <div className="flex items-center gap-2 font-semibold">
                {updates?.updateAvailable ? (
                  <>
                    <ArrowUpCircle size={16} className="text-sky-300" />
                    <span>{t('updateAvailable', { version: updates.latestVersion ?? '' })}</span>
                  </>
                ) : checking ? (
                  <span>{t('checkingGithub')}</span>
                ) : (
                  <>
                    <CheckCircle2 size={16} className="text-good" />
                    <span>StreamLink Live v{currentVersion}</span>
                  </>
                )}
              </div>
              <p className="text-xs text-muted">
                {updates?.updateAvailable
                  ? t('updateSubtext', { current: currentVersion })
                  : updates?.error
                    ? updates.error
                    : updates?.latestVersion
                      ? t('upToDate', { latest: updates.latestVersion })
                      : t('currentVersion', { current: currentVersion })}
              </p>
            </div>
          </div>
          {updates?.updateAvailable && latest && (
            <Button
              tone="primary"
              onClick={() => openDownloadWindow(latest.recommendedAsset?.url ?? latest.htmlUrl)}
            >
              <Download size={14} /> {t('downloadAndUpdate', { tag: latest.tag })}
            </Button>
          )}
        </div>

        {/* Version list & release notes */}
        <section className="grid gap-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{t('releaseHistory', { count: releases.length })}</h3>
            <span className="text-xs text-muted">{t('syncedHint')}</span>
          </div>
          <div className="grid gap-2.5">
            {releases.map((release, index) => {
              const isCurrent = release.version === currentVersion;
              const isLatest = index === 0 && Boolean(updates?.releases.length);
              return (
                <article key={release.tag} className="grid gap-2.5 rounded-lg border border-line bg-well p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{release.tag}</span>
                      {release.date && <span className="text-xs text-muted">{release.date}</span>}
                      {isCurrent && (
                        <span className="rounded-full border border-good/40 bg-good/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                          {t('installed')}
                        </span>
                      )}
                      {isLatest && !isCurrent && (
                        <span className="rounded-full border border-accent/50 bg-accent/20 px-2 py-0.5 text-[11px] font-medium text-sky-200">
                          {t('latest')}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {release.recommendedAsset && (
                        <Button
                          tone={isLatest && !isCurrent ? 'primary' : 'default'}
                          onClick={() => openDownloadWindow(release.recommendedAsset!.url)}
                        >
                          <Download size={13} />
                          {t('download', { ext: release.recommendedAsset.name.split('.').at(-1)?.toUpperCase() ?? '' })}
                          {release.recommendedAsset.size > 0 && ` · ${formatBytes(release.recommendedAsset.size)}`}
                        </Button>
                      )}
                      <Button onClick={() => openDownloadWindow(release.htmlUrl)}>
                        <ExternalLink size={13} /> {t('openRelease')}
                      </Button>
                    </div>
                  </div>
                  {release.notes && (
                    <pre className="m-0 max-h-48 overflow-y-auto rounded-md border border-line/70 bg-panel/70 p-2.5 font-sans text-xs leading-relaxed whitespace-pre-wrap text-ink/90 select-text">
                      {release.notes}
                    </pre>
                  )}
                  {release.assets.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {release.assets.map((asset) => (
                        <button
                          key={asset.name}
                          type="button"
                          className="inline-flex items-center gap-1 rounded border border-line bg-panel px-2 py-1 text-[11px] text-muted hover:border-edge hover:text-ink"
                          onClick={() => openDownloadWindow(asset.url)}
                        >
                          <Download size={11} />
                          <span>{asset.name}</span>
                          {asset.size > 0 && <span className="opacity-70">({formatBytes(asset.size)})</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      </div>
    </Modal>
  );
}
