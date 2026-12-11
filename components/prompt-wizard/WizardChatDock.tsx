// Cozy's dock for the Wizard Chat. A non-modal right sheet, so the Library and Create stay
// usable beside it. It loads the chat's code only the first time it opens.
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useT } from '../../lib/i18n';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import { closeWizardChatPanel, openWizardChatPanel, useWizardChatPanel } from './chatPanelState';
import * as promptWizardModule from './module';

const WizardChatPanel = React.lazy(promptWizardModule.loadChatPanel);

/** How many selected Library images an opened chat takes along as chips. */
const MAX_CONTEXT_IMAGES = 8;

export function WizardChatDock({ selectedImageIds }: { selectedImageIds: readonly string[] }) {
  const { t } = useT();
  const { open, request } = useWizardChatPanel();
  const [loaded, setLoaded] = useState(open);
  const lastNonce = useRef(request?.nonce ?? 0);
  if (open && !loaded) setLoaded(true);

  // Opened from the header with no entry point's request: the Library selection comes along.
  useEffect(() => {
    if (!open) return;
    const nonce = request?.nonce ?? 0;
    if (nonce !== lastNonce.current) {
      lastNonce.current = nonce;
      return;
    }
    if (selectedImageIds.length)
      openWizardChatPanel({
        context: { imageIds: selectedImageIds.slice(0, MAX_CONTEXT_IMAGES) },
      });
    // Only the moment it opens; a selection change later does not replace the chips.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!promptWizardModule.enabled() || !loaded) return null;
  return (
    <Sheet
      open={open}
      modal={false}
      side="right"
      onOpenChange={(next) => {
        if (!next) closeWizardChatPanel();
      }}
    >
      <SheetContent
        backdrop={false}
        showCloseButton={false}
        keepMounted
        className="wizard-chat-dock p-0"
        motion={{ duration: 170, fastDuration: 130, ease: [0.16, 1, 0.3, 1] }}
      >
        <SheetTitle className="sr-only">{t('nav.wizardChat')}</SheetTitle>
        <SheetDescription className="sr-only">{t('nav.wizardChatHint')}</SheetDescription>
        <Suspense fallback={<LazySurfaceFallback label={t('nav.wizardChat')} />}>
          <WizardChatPanel request={request} onClose={closeWizardChatPanel} />
        </Suspense>
      </SheetContent>
    </Sheet>
  );
}
