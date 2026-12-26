import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ReviewDialogContent } from './ReviewPanel';
import { useT } from '../../lib/i18n';
import type { ExtensionWorkflowViewProps } from '../../packages/shared/src/extensionApi/api';
import {
  answerWorkflowOutput,
  reviewWorkflowOutput,
  type WorkflowOutputReview,
} from '../../services/studio-api/codeExtensions';

type Capture = NonNullable<ExtensionWorkflowViewProps['captureOutput']>;
type Pending = { review: WorkflowOutputReview; answer: (accept: boolean) => void };

// The view can request a review. Studio owns the decision and never gives the view its ticket.
export function useWorkflowOutputReview(
  id: string,
  loadKey: string,
  recipeId: string,
  workspaceId: string | null,
  runId: unknown,
) {
  const { t } = useT();
  const [pending, setPending] = useState<Pending | null>(null);
  const scope = useMemo(
    () => ({ id, loadKey, recipeId, workspaceId, runId }),
    [id, loadKey, recipeId, workspaceId, runId],
  );
  const current = useRef<typeof scope | null>(null);
  const busy = useRef(false);
  const dismiss = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    current.current = scope;
    return () => {
      current.current = null;
      dismiss.current?.();
    };
  }, [scope]);

  const captureOutput = useCallback<Capture>(
    async (input) => {
      if (
        !scope.workspaceId ||
        current.current !== scope ||
        input.runId !== scope.runId ||
        busy.current
      )
        return null;
      busy.current = true;
      try {
        const review = await reviewWorkflowOutput(scope.id, {
          recipeId: scope.recipeId,
          workspaceId: scope.workspaceId,
          runId: input.runId,
          jobId: input.jobId,
          file: input.file,
        });
        const accepted =
          current.current === scope &&
          (await new Promise<boolean>((answer) => {
            dismiss.current = () => answer(false);
            setPending({ review, answer });
          }));
        dismiss.current = null;
        if (current.current) setPending(null);
        if (!accepted || current.current !== scope) {
          await answerWorkflowOutput(scope.id, review.reviewId, false).catch(() => null);
          return null;
        }
        const receipt = await answerWorkflowOutput(scope.id, review.reviewId, true);
        return current.current === scope ? receipt : null;
      } catch {
        throw new Error(t('extensions.output.failed'));
      } finally {
        busy.current = false;
      }
    },
    [scope, t],
  );
  return {
    captureOutput,
    dialog: pending && <OutputDialog key={pending.review.reviewId} {...pending} />,
  };
}

function OutputDialog({ review, answer }: Pending) {
  const { t } = useT();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const format = review.mimeType.split('/')[1].toUpperCase();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) answer(false);
      }}
    >
      <ReviewDialogContent
        showCloseButton={false}
        initialFocus=".workflow-output-cancel"
        className="sm:max-w-md gap-4"
      >
        <div className="space-y-2">
          <DialogTitle>{t('extensions.output.title')}</DialogTitle>
          <DialogDescription className="break-words">
            {t('extensions.output.description', { workspace: review.workspaceName })}
          </DialogDescription>
        </div>
        <figure className="space-y-2">
          <img
            src={review.thumbnail}
            alt={t('extensions.output.preview')}
            onLoad={() => setReady(true)}
            onError={() => setFailed(true)}
            className="block w-full h-44 object-contain rounded-[var(--radius-surface)] bg-[var(--wb-well)]"
          />
          <figcaption className="text-xs text-[var(--wb-muted)]">
            {format} · {review.width} × {review.height}
            {format === 'GIF' && ' · ' + t('extensions.output.firstFrame')}
          </figcaption>
        </figure>
        {failed && (
          <p role="alert" className="text-sm text-[var(--wb-danger)]">
            {t('extensions.output.unavailable')}
          </p>
        )}
        <div className="flex gap-2 text-xs">
          <span className="text-[var(--wb-muted)]">{t('extensions.output.job')}</span>
          <span className="font-mono break-all">{review.jobId}</span>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            className="workflow-output-cancel"
            onClick={() => answer(false)}
          >
            {t('confirm.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!ready || failed}
            onClick={(event) => {
              if (event.isTrusted) answer(true);
            }}
          >
            {t('extensions.output.save')}
          </Button>
        </DialogFooter>
      </ReviewDialogContent>
    </Dialog>
  );
}
