import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { IconListCheck, IconLoader2, IconCheck } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ReviewDialogContent } from './ReviewPanel';
import type {
  WorkflowImageStep,
  WorkflowStepOutcome,
} from '../../packages/shared/src/extensionApi/api';
import type { ExtensionWorkflowClaim } from '../../lib/workflowExtensions';
import type { WorkflowViewProps } from '../../lib/recipeModules/types';
import type { PixelScope } from '../../lib/workflowEdit';
import { prepareWorkflowSteps, runWorkflowSteps, type PreparedStep } from '../../lib/workflowSteps';
import { useT } from '../../lib/i18n';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import { listWorkspaces } from '../../services/studio-api/workspaces';
import { checkWindow } from '../recipes/useWorkflowQueue';

interface StepScope {
  workflow: ExtensionWorkflowClaim['workflow'];
  config: WorkflowViewProps['config'];
  provider: WorkflowViewProps['activeProviderId'];
  workspaceId?: string;
  approvalId?: string;
  canSubmit: boolean;
}
interface Review {
  plan: PreparedStep[];
  destination: string;
  index: number;
  retry: boolean;
  ready?: (allowed: boolean) => void;
  accept: () => void;
  stop: () => void;
}
const cancelled = (): WorkflowStepOutcome => ({ status: 'cancelled', results: [] });

export function useWorkflowSteps(
  extension: ExtensionWorkflowClaim['extension'],
  scope: StepScope,
  current: React.RefObject<StepScope | null>,
  busy: React.RefObject<boolean>,
  onGenerate: WorkflowViewProps['onGenerate'],
) {
  const { t } = useT();
  const [review, setReview] = useState<Review | null>(null);
  const active = useRef<AbortController | null>(null);
  // Generating changes canSubmit between steps. Losing the actual draft invalidates the plan.
  useLayoutEffect(
    () => () => active.current?.abort(),
    [scope.config, scope.workspaceId, scope.provider, scope.approvalId, scope.workflow],
  );
  // onGenerate settles before React commits the end of the preceding run. Wait for the
  // progress row and Create's new availability to commit together before the next call.
  useLayoutEffect(() => {
    review?.ready?.(scope.canSubmit);
  }, [review, scope.canSubmit]);
  const reviewSteps = useCallback(
    async (
      pixels: PixelScope,
      steps: WorkflowImageStep[],
      signal?: AbortSignal,
    ): Promise<WorkflowStepOutcome> => {
      const { workflow, config, workspaceId, provider, approvalId } = scope;
      if (current.current !== scope || !workflow.reviewedEdit?.steps || !workspaceId || !provider)
        return cancelled();
      const live = () =>
        pixels.isActive() &&
        current.current?.workflow === workflow &&
        current.current.config === config &&
        current.current.provider === provider &&
        current.current.workspaceId === workspaceId &&
        current.current.approvalId === approvalId;

      async function request(
        retry?: PreparedStep,
        abort?: AbortSignal,
      ): Promise<WorkflowStepOutcome> {
        if (
          !live() ||
          busy.current ||
          !current.current?.canSubmit ||
          !pixels.signal ||
          abort?.aborted
        )
          return cancelled();
        if (abort !== undefined && !(abort instanceof AbortSignal))
          throw new Error(t('extensions.run.badEdit'));
        const controller = new AbortController();
        const stop = AbortSignal.any([controller.signal, pixels.signal, ...(abort ? [abort] : [])]);
        const valid = () => !stop.aborted && live();
        let stopAfterImage = false;
        active.current = controller;
        busy.current = true;
        try {
          const workspace = (await listWorkspaces()).find((w) => w.id === workspaceId);
          if (!valid()) return cancelled();
          if (!workspace) throw new Error();
          const plan = retry
            ? [retry]
            : await prepareWorkflowSteps(
                { extension, workflow },
                pixels,
                config,
                workspace.id,
                provider,
                steps,
                stop,
              );
          if (!valid()) return cancelled();
          const approved = await new Promise<boolean>((resolve) => {
            const cancel = () => resolve(false);
            stop.addEventListener('abort', cancel, { once: true });
            setReview({
              plan,
              destination: workspace.name || workspace.id,
              index: -1,
              retry: !!retry,
              accept() {
                stop.removeEventListener('abort', cancel);
                resolve(true);
              },
              stop: () => controller.abort(),
            });
          });
          if (!approved || !valid()) return cancelled();
          return await runWorkflowSteps(
            plan,
            pixels,
            onGenerate,
            valid,
            async (index) => {
              if (stopAfterImage) return false;
              const ready = await new Promise<boolean>((resolve) => {
                const cancel = () => resolve(false);
                stop.addEventListener('abort', cancel, { once: true });
                const ready = (allowed: boolean) => {
                  stop.removeEventListener('abort', cancel);
                  resolve(allowed);
                };
                setReview(
                  (previous) =>
                    previous && {
                      ...previous,
                      index,
                      ready,
                      stop: () => {
                        stopAfterImage = true;
                      },
                    },
                );
              });
              if (!ready || !valid()) return false;
              await checkWindow(provider);
              return !stopAfterImage && !!current.current?.canSubmit;
            },
            request,
          );
        } catch {
          if (!valid()) return cancelled();
          throw new Error(t('extensions.run.badEdit'));
        } finally {
          active.current = null;
          busy.current = false;
          setReview(null);
        }
      }
      return request(undefined, signal);
    },
    [scope, extension, current, busy, onGenerate, t],
  );
  return { reviewSteps, stepsDialog: review && <StepsDialog review={review} /> };
}

function StepsDialog({
  review: { plan, destination, index, retry, accept, stop },
}: {
  review: Review;
}) {
  const { t } = useT();
  const [loaded, setLoaded] = useState(0);
  const [failed, setFailed] = useState(false);
  const [stopping, setStopping] = useState(false);
  const running = index >= 0;
  const row = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    if (running) row.current?.scrollIntoView({ block: 'nearest' });
  }, [index, running]);
  const count = plan.length;
  const total = plan.reduce((sum, item) => sum + item.approval.attachments.length, 0);
  const cancel = () => {
    setStopping(true);
    stop();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <ReviewDialogContent
        className="gap-4 sm:max-w-xl"
        initialFocus=".steps-cancel"
        showCloseButton={false}
      >
        <div className="space-y-3">
          <DialogTitle className="flex items-center gap-2">
            <IconListCheck aria-hidden size={21} />
            {t(
              running
                ? 'extensions.steps.running'
                : retry
                  ? 'extensions.steps.retry'
                  : 'extensions.steps.title',
            )}
          </DialogTitle>
          <DialogDescription className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-sm">
            <span>{t('extensions.generate.provider')}</span>
            <span className="text-foreground wrap-anywhere">
              {providerBrandChipLabel(plan[0].approval.provider)}
            </span>
            <span>{t('extensions.steps.destination')}</span>
            <span className="text-foreground wrap-anywhere">
              {t('extensions.steps.workspace', { name: destination })}
            </span>
            <span>{t('extensions.generate.output')}</span>
            <span className="text-foreground">{t('extensions.steps.count', { count })}</span>
          </DialogDescription>
        </div>
        <ol className="max-h-[42dvh] divide-y divide-[var(--border)] overflow-y-auto rounded-[var(--wb-radius)] border border-border">
          {plan.map(({ id, label, approval, extraRole, aspectRatio, overrides }, i) => (
            <li
              key={id}
              ref={index === i ? row : undefined}
              aria-current={index === i ? 'step' : undefined}
              className="grid grid-cols-[1.25rem_1fr] gap-x-2 p-3 text-sm aria-[current=step]:bg-[var(--wb-well)]"
            >
              <span className="text-[var(--wb-muted)] tabular-nums">
                {index === i ? (
                  <IconLoader2 aria-hidden size={17} className="motion-safe:animate-spin" />
                ) : i < index ? (
                  <IconCheck aria-hidden size={17} />
                ) : (
                  i + 1
                )}
              </span>
              <div className="min-w-0 space-y-2">
                <div className="font-medium wrap-anywhere">{label}</div>
                <div className="flex flex-wrap items-start gap-3">
                  {approval.attachments.map((attachment, n) => {
                    const role = t(
                      !n
                        ? 'extensions.run.input'
                        : extraRole === 'mask'
                          ? 'extensions.run.mask'
                          : 'extensions.run.guide',
                    );
                    return (
                      <figure
                        key={attachment.id}
                        className="grid justify-items-center gap-1 text-xs text-[var(--wb-muted)]"
                      >
                        <img
                          src={attachment.dataUrl}
                          alt={role}
                          className="size-14 rounded-md bg-[var(--wb-well)] object-contain"
                          onLoad={() => setLoaded((n) => n + 1)}
                          onError={() => setFailed(true)}
                        />
                        <figcaption>{role}</figcaption>
                      </figure>
                    );
                  })}
                  <div className="min-w-32 flex-1 space-y-1 wrap-anywhere">
                    <p className="text-xs text-[var(--wb-muted)]">
                      {aspectRatio} · PNG · {t(`extensions.run.background.${approval.background}`)}
                    </p>
                    <p className="whitespace-pre-wrap">{approval.contribution.prompt}</p>
                    {overrides.negativePrompt && (
                      <p className="text-xs">
                        {t('extensions.run.negative')} · {overrides.negativePrompt}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <p role="status" className="text-sm text-[var(--wb-muted)]">
          {failed
            ? t('extensions.output.unavailable')
            : stopping
              ? t('extensions.steps.stopping')
              : running
                ? t('extensions.steps.progress', { current: index + 1, count })
                : t('extensions.steps.access')}
        </p>
        <DialogFooter>
          <Button
            type="button"
            className="steps-cancel"
            variant="secondary"
            disabled={stopping}
            onClick={cancel}
          >
            {t(running ? 'extensions.steps.stop' : 'confirm.cancel')}
          </Button>
          {!running && (
            <Button
              type="button"
              disabled={failed || loaded !== total}
              onClick={(event) => {
                if (event.isTrusted) accept();
              }}
            >
              {t('create.live.generateOutput', {
                outputSummary: t('create.output.images', { count }),
              })}
            </Button>
          )}
        </DialogFooter>
      </ReviewDialogContent>
    </Dialog>
  );
}
