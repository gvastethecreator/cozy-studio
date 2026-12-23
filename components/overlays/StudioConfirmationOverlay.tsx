import React from 'react';
import { IconChevronDown } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';

import { ConfirmationModal } from '../ConfirmationModal';
import type { StudioConfirmationOverlayProps } from './types';
import { t } from '../../lib/i18n';

export const StudioConfirmationOverlay: React.FC<StudioConfirmationOverlayProps> = ({
  pendingConfirmation,
  closeConfirmation,
  confirmPendingAction,
}) => {
  // Retain the last request's content while the registry dialog plays its exit.
  const [lastConfirmation, setLastConfirmation] = React.useState(pendingConfirmation);
  const [expanded, setExpanded] = React.useState(false);
  const reviewId = React.useId();
  if (pendingConfirmation && pendingConfirmation !== lastConfirmation) {
    setLastConfirmation(pendingConfirmation);
    setExpanded(false);
  }
  const displayed = pendingConfirmation ?? lastConfirmation;
  return (
    <ConfirmationModal
      isOpen={!!pendingConfirmation}
      title={displayed?.title ?? ''}
      description={displayed?.description ?? ''}
      confirmLabel={displayed?.confirmLabel ?? t('confirm.confirm')}
      cancelLabel={displayed?.cancelLabel}
      tone={displayed?.tone}
      details={displayed?.details}
      kept={displayed?.kept}
      confirmWord={displayed?.confirmWord}
      aside={displayed?.aside}
      note={displayed?.note}
      onClose={closeConfirmation}
      onConfirm={confirmPendingAction}
    >
      {displayed?.review && (
        <div className="space-y-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-controls={reviewId}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <IconChevronDown
              aria-hidden="true"
              size={14}
              className={expanded ? 'rotate-180' : ''}
            />
            {t(expanded ? 'agentConfirm.showLess' : 'agentConfirm.showAll')}
          </Button>
          <div
            id={reviewId}
            tabIndex={expanded ? 0 : undefined}
            className="max-h-[32dvh] overflow-y-auto overscroll-contain rounded-lg bg-[color:var(--wb-well)] p-3 leading-relaxed whitespace-pre-wrap wrap-anywhere focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            {expanded ? displayed.review.full : displayed.review.preview}
          </div>
        </div>
      )}
    </ConfirmationModal>
  );
};
