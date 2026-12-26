import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ReviewDialogContent } from './ReviewPanel';
import { useT } from '../../lib/i18n';
import {
  answerLibrarySave,
  reviewLibrarySave,
  type LibrarySaveReview,
} from '../../services/studio-api/codeExtensions';

// API 1.20.0 `host.library.saveResult`. The view hands over one PNG; Studio shows this dialog and
// only the user's click saves it. The review id never leaves this module.

type Request = {
  extensionId: string;
  review: LibrarySaveReview;
  answer: (accept: boolean) => void;
};

let current: Request | null = null;
// The one save in progress, from the request until its answer settles. It is taken before the
// review call, so two close calls cannot both pass, and released in a finally.
type Slot = { extensionId: string; cancelled: boolean; answer?: (accept: boolean) => void };
let slot = null as Slot | null;
const mounted = new Map<string, number>();
const listeners = new Set<() => void>();
const emit = (next: Request | null) => {
  current = next;
  listeners.forEach((listener) => listener());
};

export async function requestLibrarySave(
  extensionId: string,
  input: Parameters<typeof reviewLibrarySave>[1],
) {
  // One dialog at a time: a second request while one is open is declined.
  if (slot) return null;
  const mine: Slot = { extensionId, cancelled: false };
  slot = mine;
  try {
    const review = await reviewLibrarySave(extensionId, input);
    // The view can go away while the review is in flight: no host is mounted to show it.
    const accepted =
      !mine.cancelled &&
      (mounted.get(extensionId) ?? 0) > 0 &&
      (await new Promise<boolean>((resolve) => {
        mine.answer = resolve;
        emit({ extensionId, review, answer: resolve });
      }));
    emit(null);
    if (!accepted) {
      await answerLibrarySave(extensionId, review.reviewId, false).catch(() => null);
      return null;
    }
    return await answerLibrarySave(extensionId, review.reviewId, true);
  } finally {
    if (slot === mine) slot = null;
  }
}

/** Renders the open save request of one extension; mount it inside that extension's view. */
export function LibrarySaveHost({ extensionId }: { extensionId: string }) {
  const request = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
  // A view that goes away cancels its own save, open or still in flight.
  useEffect(() => {
    mounted.set(extensionId, (mounted.get(extensionId) ?? 0) + 1);
    return () => {
      const left = (mounted.get(extensionId) ?? 1) - 1;
      if (left > 0) mounted.set(extensionId, left);
      else {
        mounted.delete(extensionId);
        if (slot?.extensionId === extensionId) {
          slot.cancelled = true;
          slot.answer?.(false);
        }
      }
    };
  }, [extensionId]);
  if (!request || request.extensionId !== extensionId) return null;
  return <SaveDialog key={request.review.reviewId} {...request} />;
}

function SaveDialog({ review, answer }: Request) {
  const { t } = useT();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) answer(false);
      }}
    >
      <ReviewDialogContent
        showCloseButton={false}
        initialFocus=".library-save-cancel"
        className="sm:max-w-md gap-4"
      >
        <div className="space-y-2">
          <DialogTitle>{t('extensions.librarySave.title')}</DialogTitle>
          <DialogDescription className="break-words">
            {t('extensions.librarySave.description', { workspace: review.workspaceName })}
          </DialogDescription>
        </div>
        <figure className="space-y-2" data-tooltip={t('extensions.librarySave.keeps')}>
          <img
            src={review.thumbnail}
            alt={t('extensions.librarySave.preview')}
            onLoad={() => setReady(true)}
            onError={() => setFailed(true)}
            className="block w-full h-44 object-contain rounded-[var(--radius-surface)] bg-[var(--wb-well)]"
          />
          <figcaption className="text-xs text-[var(--wb-muted)]">
            PNG · {review.width} × {review.height}
          </figcaption>
        </figure>
        {failed && (
          <p role="alert" className="text-sm text-[var(--wb-danger)]">
            {t('extensions.output.unavailable')}
          </p>
        )}
        {review.title && (
          <div className="flex gap-2 text-xs">
            <span className="text-[var(--wb-muted)]">{t('extensions.librarySave.name')}</span>
            <span className="break-all" data-testid="library-save-title">
              {review.title}
            </span>
          </div>
        )}
        <div className="flex gap-2 text-xs">
          <span className="text-[var(--wb-muted)]">{t('extensions.librarySave.source')}</span>
          <span className="break-all" data-testid="library-save-source">
            {review.source?.name ?? t('extensions.librarySave.localFile')}
          </span>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            className="library-save-cancel h-9"
            onClick={() => answer(false)}
          >
            {t('confirm.cancel')}
          </Button>
          <Button
            type="button"
            className="h-9"
            disabled={!ready || failed}
            onClick={(event) => {
              if (event.isTrusted) answer(true);
            }}
          >
            {t('extensions.librarySave.save')}
          </Button>
        </DialogFooter>
      </ReviewDialogContent>
    </Dialog>
  );
}
