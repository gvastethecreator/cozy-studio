import React from 'react';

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
  if (pendingConfirmation && pendingConfirmation !== lastConfirmation) {
    setLastConfirmation(pendingConfirmation);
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
      note={displayed?.note}
      onClose={closeConfirmation}
      onConfirm={confirmPendingAction}
    />
  );
};
