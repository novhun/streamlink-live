import { Check, Copy, Download, FolderPlus, Pencil, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../lang';
import { createNewProfile, deleteProfile, duplicateProfile, exportProfile, importProfile, renameProfile, switchProfile } from '../lib/profiles';
import { useRuntimeStore } from '../store/useRuntimeStore';
import { useOutputsBusy } from './SettingsFields';
import { Button, cx, IconButton, Modal, Switch } from './ui';

export function ProfilesDialog({ onClose }: { onClose: () => void }) {
  const t = useT('profiles');
  const tCommon = useT('common');
  const profiles = useRuntimeStore((state) => state.profiles);
  const activeId = useRuntimeStore((state) => state.activeProfileId);
  const busy = useOutputsBusy();

  const [newName, setNewName] = useState('');
  const [copyCurrent, setCopyCurrent] = useState(true);
  const [includeStreamKey, setIncludeStreamKey] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newName.trim() || working || busy) return;
    setWorking(true);
    try {
      const ok = await createNewProfile(newName.trim(), copyCurrent);
      if (ok) setNewName('');
    } finally {
      setWorking(false);
    }
  };

  return (
    <Modal
      title={t('title')}
      width="max-w-2xl"
      onClose={onClose}
      footer={
        <>
          <Button disabled={busy || working} onClick={() => void importProfile()}>
            <Upload size={14} /> {t('importProfile')}
          </Button>
          <Button disabled={working} onClick={() => void exportProfile(activeId, { includeStreamKey })}>
            <Download size={14} /> {t('exportCurrent')}
          </Button>
          <Button tone="primary" onClick={onClose}>
            {tCommon('done')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="text-xs text-muted">{t('subtitle')}</p>
        {busy && <p className="text-xs text-amber-300">{t('busyHint')}</p>}

        {/* Create new profile */}
        <form onSubmit={(event) => void handleCreate(event)} className="grid gap-2.5 rounded-lg border border-line bg-well p-3">
          <div className="flex gap-2">
            <input
              type="text"
              className="field flex-1"
              maxLength={60}
              disabled={busy || working}
              placeholder={t('newProfilePlaceholder')}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
            />
            <Button type="submit" tone="primary" disabled={busy || working || !newName.trim()}>
              <FolderPlus size={14} /> {t('create')}
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Switch compact label={t('copyCurrent')} checked={copyCurrent} disabled={busy} onChange={setCopyCurrent} />
            <Switch compact label={t('includeStreamKey')} checked={includeStreamKey} onChange={setIncludeStreamKey} />
          </div>
        </form>

        {/* Saved profiles list */}
        <section className="grid gap-1.5">
          <div className="text-xs font-semibold tracking-wide text-muted uppercase">
            {t('savedProfiles', { count: profiles.length })}
          </div>
          <div className="grid gap-1.5">
            {profiles.map((profile) => {
              const active = profile.id === activeId;
              const isRenaming = renamingId === profile.id;
              return (
                <div
                  key={profile.id}
                  className={cx(
                    'flex items-center gap-2 rounded-lg border px-3 py-2',
                    active ? 'border-accent bg-accent/15' : 'border-line bg-well',
                  )}
                >
                  {isRenaming ? (
                    <input
                      autoFocus
                      aria-label={t('rename')}
                      defaultValue={profile.name}
                      maxLength={60}
                      className="field h-7 flex-1"
                      onFocus={(event) => event.target.select()}
                      onBlur={(event) => {
                        const val = event.target.value.trim();
                        setRenamingId(null);
                        if (val && val !== profile.name) void renameProfile(profile.id, val);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur();
                        if (event.key === 'Escape') setRenamingId(null);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={busy || active}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      onClick={() => void switchProfile(profile.id)}
                    >
                      <span className="truncate font-medium">{profile.name}</span>
                      {active && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-good/40 bg-good/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                          <Check size={11} /> {t('active')}
                        </span>
                      )}
                    </button>
                  )}

                  {!active && (
                    <Button disabled={busy || working} className="h-7 px-2.5 text-xs" onClick={() => void switchProfile(profile.id)}>
                      {t('switch')}
                    </Button>
                  )}
                  <IconButton label={t('rename')} onClick={() => setRenamingId(profile.id)}>
                    <Pencil size={14} />
                  </IconButton>
                  <IconButton label={t('duplicate')} disabled={busy || working} onClick={() => void duplicateProfile(profile.id)}>
                    <Copy size={14} />
                  </IconButton>
                  <IconButton label={t('export')} onClick={() => void exportProfile(profile.id, { includeStreamKey })}>
                    <Download size={14} />
                  </IconButton>
                  <IconButton
                    label={t('delete')}
                    tone="danger"
                    disabled={profiles.length < 2 || (busy && active)}
                    onClick={() => void deleteProfile(profile.id)}
                  >
                    <Trash2 size={14} />
                  </IconButton>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </Modal>
  );
}
