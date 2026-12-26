import React, { useEffect, useState } from 'react';
import { IconPhoto, IconSparkles } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ReviewDialogContent } from './ReviewPanel';
import { useT } from '../../lib/i18n';
import type { GenerationReview } from '../../services/studio-api/extensionGeneration';

type Review = { value: GenerationReview; answer: (accept: boolean) => void };
let open: ((review: Review) => void) | null = null;

/** Only the active extension view can ask. Closing the view declines its pending request. */
export function reviewGeneration(value: GenerationReview) {
  const show = open;
  return show ? new Promise<boolean>((answer) => show({ value, answer })) : Promise.resolve(false);
}

export function GenerationReviewHost({ extensionId }: { extensionId: string }) {
  const { t } = useT();
  const [review, setReview] = useState<Review | null>(null);
  useEffect(() => {
    let pending: Review | null = null;
    const show = (next: Review) => {
      if (pending || next.value.extensionId !== extensionId) return next.answer(false);
      pending = {
        value: next.value,
        answer: (accept) => {
          if (pending?.value !== next.value) return;
          pending = null;
          setReview(null);
          next.answer(accept);
        },
      };
      setReview(pending);
    };
    open = show;
    return () => {
      if (open === show) open = null;
      pending?.answer(false);
    };
  }, [extensionId]);
  if (!review || review.value.extensionId !== extensionId) return null;
  const { title, request, provider, workspace, items } = review.value;
  const prompts = items.length ? [...new Set(items.map((item) => item.prompt))] : [request.prompt];
  const models = [
    ...new Set(
      items.map((item) => item.model).filter((model) => model !== 'unknown' && model !== provider),
    ),
  ];
  const rows = [
    [t('extensions.generate.provider'), [provider, ...models].join(' · ')],
    [
      t('extensions.generate.output'),
      [
        t('credits.confirm.images', { count: request.count }),
        request.aspectRatio,
        request.imageSize,
      ].join(' · '),
    ],
    [
      t('extensions.generate.references'),
      request.referenceIds.length ? String(request.referenceIds.length) : null,
    ],
    [t('extensions.generate.workspace'), workspace],
    [t('extensions.generate.collection'), request.collection],
    [t('extensions.generate.tags'), request.tags?.join(', ')],
  ] as const;
  return (
    <Dialog
      open
      onOpenChange={(visible) => {
        if (!visible) review.answer(false);
      }}
    >
      <ReviewDialogContent
        showCloseButton={false}
        initialFocus=".generation-cancel"
        className="gap-4 sm:max-w-lg max-h-[90dvh] overflow-y-auto"
      >
        <div className="flex items-start gap-3">
          <span className="bg-accent-tint text-accent-ink grid size-10 shrink-0 place-items-center rounded-[var(--wb-radius)]">
            <IconPhoto size={21} aria-hidden="true" />
          </span>
          <div className="grid min-w-0 gap-1 wrap-anywhere">
            <DialogTitle>{t('extensions.generate.title')}</DialogTitle>
            <DialogDescription>
              {t('extensions.generate.description', { name: title })}
            </DialogDescription>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
          {rows.map(
            ([label, value]) =>
              value && (
                <React.Fragment key={label}>
                  <dt className="text-[var(--wb-muted)]">{label}</dt>
                  <dd className="wrap-anywhere font-medium text-[var(--wb-ink)]">{value}</dd>
                </React.Fragment>
              ),
          )}
        </dl>
        <div className="grid min-w-0 gap-1.5">
          <h3 className="text-xs font-medium text-[var(--wb-muted)]">
            {t('extensions.generate.prompt')}
          </h3>
          <div
            tabIndex={0}
            className="max-h-36 space-y-2 overflow-y-auto rounded-[var(--wb-radius)] bg-[var(--wb-well)] p-3 text-sm whitespace-pre-wrap wrap-anywhere"
          >
            {prompts.map((prompt) => (
              <p key={prompt}>{prompt}</p>
            ))}
            {request.negativePrompt && (
              <p>
                <strong>{t('extensions.generate.negative')}</strong>
                <br />
                {request.negativePrompt}
              </p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            className="generation-cancel h-9"
            onClick={() => review.answer(false)}
          >
            {t('confirm.cancel')}
          </Button>
          <Button
            type="button"
            className="h-9"
            onClick={(event) => {
              if (event.isTrusted) review.answer(true);
            }}
          >
            <IconSparkles size={16} aria-hidden="true" />
            {t('extensions.generate.submit')}
          </Button>
        </DialogFooter>
      </ReviewDialogContent>
    </Dialog>
  );
}
