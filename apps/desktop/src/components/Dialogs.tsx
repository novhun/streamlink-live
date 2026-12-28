import { useEffect } from 'react';
import { useStudioStore } from '../store/useStudioStore';
import { EffectsDialog } from './EffectsDialog';
import { CertificateDialog, HelpDialog } from './InfoDialogs';
import { ProfilesDialog } from './ProfilesDialog';
import { SettingsDialog } from './SettingsDialog';
import { SourceDialog } from './SourceDialog';
import { TransformDialog } from './TransformDialog';
import { UpdatesDialog } from './UpdatesDialog';

export function Dialogs() {
  const dialog = useStudioStore((state) => state.dialog);
  const openDialog = useStudioStore((state) => state.openDialog);
  const source = useStudioStore((state) => {
    if (state.dialog?.kind !== 'source' && state.dialog?.kind !== 'transform' && state.dialog?.kind !== 'effects') return undefined;
    const { sourceId } = state.dialog;
    return state.scenes.flatMap((scene) => scene.sources).find((item) => item.id === sourceId);
  });
  const close = () => openDialog(null);
  const orphaned = (dialog?.kind === 'source' || dialog?.kind === 'transform' || dialog?.kind === 'effects') && !source;
  useEffect(() => {
    if (orphaned) openDialog(null);
  }, [orphaned, openDialog]);

  switch (dialog?.kind) {
    case 'settings':
      return <SettingsDialog initialTab={dialog.tab} onClose={close} />;
    case 'source':
      return source ? <SourceDialog source={source} onClose={close} /> : null;
    case 'transform':
      return source ? <TransformDialog source={source} onClose={close} /> : null;
    case 'effects':
      return source ? <EffectsDialog source={source} onClose={close} /> : null;
    case 'certificate':
      return <CertificateDialog onClose={close} />;
    case 'updates':
      return <UpdatesDialog onClose={close} />;
    case 'profiles':
      return <ProfilesDialog onClose={close} />;
    case 'help':
      return <HelpDialog onClose={close} />;
    case undefined:
      return null;
  }
}
