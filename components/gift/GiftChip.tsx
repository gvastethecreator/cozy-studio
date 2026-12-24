import { IconX as CloseIcon } from '@tabler/icons-react';
import { lazy, Suspense, useState } from 'react';

import { Button } from '@/components/ui/button';
import { hideGift, useGift } from '../../hooks/useGift';
import { useT } from '../../lib/i18n';

const GiftOpening = lazy(() =>
  import('./GiftOpening').then((module) => ({ default: module.GiftOpening })),
);

/** A small sealed pack that stands in the status bar while a gift waits. */
export function GiftChip({ enabled, compact }: { enabled: boolean; compact: boolean }) {
  const { t, language } = useT();
  const gift = useGift(enabled);
  const [open, setOpen] = useState(false);
  if (!gift) return null;
  const reason = gift.reason[language];
  return (
    <>
      {gift.phase === 'opened' ? null : (
        <span className="gift-chip flex shrink-0 items-center">
          <Button
            variant="ghost"
            type="button"
            aria-label={t('gift.chip', { reason })}
            data-tooltip={compact ? reason : undefined}
            className="studio-status-item font-medium text-[color:var(--wb-ink)]!"
            onClick={() => setOpen(true)}
          >
            <svg viewBox="0 0 20 32" className="gift-chip-pack" aria-hidden="true">
              <path
                className="gift-chip-foil"
                d="M1 1l1.5 1.4L4 1l1.5 1.4L7 1l1.5 1.4L10 1l1.5 1.4L13 1l1.5 1.4L16 1l1.5 1.4L19 1v30l-1.5-1.4L16 31l-1.5-1.4L13 31l-1.5-1.4L10 31l-1.5-1.4L7 31l-1.5-1.4L4 31l-1.5-1.4L1 31z"
              />
              <path className="gift-chip-print" d="M1.6 5h16.8v22H1.6z" />
              <path className="gift-chip-band" d="M1.6 20.5h16.8V27H1.6z" />
              <path
                className="gift-chip-mark"
                d="M10 7.6l1.4 3.7 3.7 1.4-3.7 1.4L10 17.8l-1.4-3.7-3.7-1.4 3.7-1.4z"
              />
              <path className="gift-chip-gloss" d="M4 5h3.2L4.6 27H1.6V18z" />
            </svg>
            <span data-fit="labels">{reason}</span>
          </Button>
          <Button
            variant="ghost"
            type="button"
            data-fit="others"
            className="studio-status-item px-1!"
            aria-label={t('gift.hide')}
            data-tooltip={t('gift.hide')}
            onClick={() => void hideGift()}
          >
            <CloseIcon className="size-3" aria-hidden="true" />
          </Button>
        </span>
      )}
      {open ? (
        <Suspense fallback={null}>
          <GiftOpening gift={gift} reason={reason} onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
