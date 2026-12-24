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
  /** Where the small pack stood when the person opened it. */
  const [from, setFrom] = useState<DOMRect | null>(null);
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
            onClick={({ currentTarget }) => {
              setFrom(currentTarget.querySelector('svg')?.getBoundingClientRect() ?? null);
              setOpen(true);
            }}
          >
            <svg viewBox="0 0 20 32" className="gift-chip-pack" aria-hidden="true">
              <path
                className="gift-chip-foil"
                d="M1 1l1.5 1.4L4 1l1.5 1.4L7 1l1.5 1.4L10 1l1.5 1.4L13 1l1.5 1.4L16 1l1.5 1.4L19 1v30l-1.5-1.4L16 31l-1.5-1.4L13 31l-1.5-1.4L10 31l-1.5-1.4L7 31l-1.5-1.4L4 31l-1.5-1.4L1 31z"
              />
              <path className="gift-chip-print" d="M1.6 5h16.8v22H1.6z" />
              <path className="gift-chip-band" d="M1.6 20.5h16.8V27H1.6z" />
              {/* The mascot, in the lines of the status bar cup. */}
              <g className="gift-chip-mark" transform="translate(2.7 6.4) scale(0.56)">
                <path d="M21 6h1.6a3.6 3.6 0 0 1 0 7.2H21" />
                <path d="M2 3h19v10a8 8 0 0 1-8 8h-3a8 8 0 0 1-8-8Z" />
                <circle cx="7.4" cy="10.6" r="1.7" />
                <circle cx="15.6" cy="10.6" r="1.7" />
                <path d="M8.4 15q3.1 3 6.2 0" />
              </g>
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
          <GiftOpening gift={gift} reason={reason} from={from} onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
