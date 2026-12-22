import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useT } from '../../lib/i18n';
import { ComfyModels } from './ComfyModels';

/** The ComfyUI models: download one and, in Create, use one that is ready. */
export default function ComfyModelsDialog({
  selectedProviderId,
  onUse,
  onClose,
}: {
  selectedProviderId?: string;
  onUse?: (providerId: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[min(86dvh,760px)] w-full max-w-[min(820px,calc(100%-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(820px,calc(100%-2rem))]"
        data-comfy-models-dialog=""
        initialFocus=".comfy-models-title"
      >
        <ComfyModels
          title={
            <DialogTitle
              tabIndex={-1}
              className="comfy-models-title text-base font-semibold text-[color:var(--wb-ink)] outline-none"
            >
              {t('comfyModels.title')}
            </DialogTitle>
          }
          selectedProviderId={selectedProviderId}
          onUse={onUse}
          onClose={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}
