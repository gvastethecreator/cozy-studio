import { IconDownload } from '@tabler/icons-react';
import { lazy, Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '../lib/i18n';

const ComfyModelSetupDialog = lazy(() =>
  import('./settings/ComfyModelSetupDialog').then((module) => ({
    default: module.ComfyModelSetupDialog,
  })),
);

/** Create's Set up next to "2 model files missing": opens the model download dialog. */
export function ComfySetUpButton({
  providerId,
  onOpen,
}: {
  providerId: string;
  onOpen: (providerId: string) => void;
}) {
  const { t } = useT();
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      data-comfy-set-up={providerId}
      data-tooltip={t('create.comfySetUpNote')}
      onClick={() => onOpen(providerId)}
    >
      <IconDownload aria-hidden="true" />
      {t('create.comfySetUp')}
    </Button>
  );
}

/**
 * The download dialog, mounted outside the block message: a finished download clears the block
 * and its Set up button, and the dialog must stay open to show the result.
 */
export function ComfySetupDialogSlot({
  providerId,
  onClose,
}: {
  providerId: string | null;
  onClose: () => void;
}) {
  return providerId ? (
    <Suspense fallback={null}>
      <ComfyModelSetupDialog providerId={providerId} onClose={onClose} />
    </Suspense>
  ) : null;
}
