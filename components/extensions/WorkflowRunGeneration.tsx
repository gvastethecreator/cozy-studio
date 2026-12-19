import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { requestStudioOpen } from '../../hooks/useStudioOpenRequest';
import { WorkflowRunAction } from '../recipes/dock/WorkflowRunAction';
import { useWorkflowRun } from '../recipes/dock/useWorkflowRun';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { useT } from '../../lib/i18n';
import characterLabLabelsEs from '../../lib/characterLabLabels.es.json';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import { getProviderManifest } from '../../packages/shared/src/providers/registry';
import { resolveProviderMaxInputImages } from '../../lib/composerProviderProjection';
import type { RecipeDraftBehavior, WorkflowViewProps } from '../../lib/recipeModules/types';
import { readExtensionWorkflowParams } from '../../lib/workflowExtensions';
import { isCodexHttpImageSizeTier } from '../../packages/shared/src/codexExecutionContract';
import type {
  CodeExtensionListWorkflow,
  ExtensionWorkflowViewProps,
} from '../../packages/shared/src/extensionApi/api';
import { MAX_WORKFLOW_PROMPT_CHARS } from '../../packages/shared/src/extensionApi/workflows';
import { hasWildcardSyntax } from '../../packages/shared/src/wildcards/syntax';
import { getCatalogImageDetail } from '../../services/studio-api/catalog';
import { toStudioAssetUrl } from '../../services/studio-api/assetUrls';
import type { Attachment } from '../../types';
import { IMAGE_GEN_RATIO_OPTIONS } from '../../utils/imageGenSizing';

type GenerateItem = NonNullable<ExtensionWorkflowViewProps['generateRunItem']>;
type Handoff = Parameters<GenerateItem>[0];
type ReviewActions = NonNullable<ExtensionWorkflowViewProps['reviewActions']>;
type ActionList = Parameters<ReviewActions>[0];
type Options = Pick<WorkflowViewProps, 'config' | 'workspaceId' | 'onGenerate'> & {
  workflow: CodeExtensionListWorkflow;
  loadKey: string;
  provider: WorkflowViewProps['activeProviderId'];
  runId: unknown;
  canSubmit: boolean;
  canRead: boolean;
  draft?: RecipeDraftBehavior;
  aliasView?: string;
};
type Review = {
  attachments: Attachment[];
  prompts: string[];
  actionLabels?: { id: string; label: string }[];
  variants: number;
  correction?: boolean;
  sourceFirst?: boolean;
  answer: (confirm: boolean) => void;
};

async function readReferences(ids: string[], workspaceId: string) {
  return Promise.all(
    ids.map(async (id) => {
      const image = await getCatalogImageDetail(id);
      if (
        image.id !== id ||
        image.workspaceId !== workspaceId ||
        image.isDeleted ||
        !image.sourceExists ||
        !image.publicUrl.startsWith('/library/') ||
        !['image/png', 'image/webp', 'image/jpeg'].includes(image.mimeType)
      )
        throw new Error();
      const url = toStudioAssetUrl(image.publicUrl);
      return {
        id: 'run-image-' + id,
        catalogImageId: id,
        name: id,
        sourceUrl: url,
        dataUrl: url,
        strength: 1,
      };
    }),
  );
}

/** Only Studio can confirm a handoff. Resolve ids again at confirmation and
 * invalidate outstanding requests on a change of run, owner, draft or provider. */
export function useWorkflowRunGeneration({
  workflow,
  loadKey,
  runId,
  provider,
  config,
  workspaceId,
  canSubmit,
  canRead,
  draft,
  aliasView,
  onGenerate,
}: Options) {
  const { t } = useT();
  const approvalId = getProviderManifest(provider)?.approvalId;
  const scope = useMemo(
    () => ({
      workflow,
      loadKey,
      runId,
      provider,
      approvalId,
      config,
      workspaceId,
      canSubmit,
      canRead,
      draft,
      aliasView,
    }),
    [
      workflow,
      loadKey,
      runId,
      provider,
      approvalId,
      config,
      workspaceId,
      canSubmit,
      canRead,
      draft,
      aliasView,
    ],
  );
  const current = useRef<typeof scope | null>(null);
  const pending = useRef<((confirm: boolean) => void) | null>(null);
  const busy = useRef(false);
  const [review, setReview] = useState<Review | null>(null);
  useLayoutEffect(() => {
    current.current = scope;
    return () => {
      current.current = null;
      pending.current?.(false);
    };
  }, [scope]);
  const confirm = useCallback(
    async (details: Omit<Review, 'answer'>) => {
      const accepted = await new Promise<boolean>((answer) => {
        pending.current = answer;
        setReview({ ...details, answer });
      });
      pending.current = null;
      if (current.current) setReview(null);
      return accepted && current.current === scope;
    },
    [scope],
  );
  const tracker = useWorkflowRun(t('extensions.run.review'));
  const { begin, onJobCreated } = tracker;
  const tracked = workflow.composer?.dock === 'workflow' && !!draft?.actions;
  const owner = JSON.stringify([loadKey, workflow.recipeId, workspaceId, aliasView]);
  const draftKey = tracked
    ? JSON.stringify([
        provider,
        approvalId,
        config.prompt,
        config.recipeParams,
        config.aspectRatio,
        config.outputBackground,
        config.batchCount,
        config.attachments.map((item) => item.id),
      ])
    : '';
  const [submitted, setSubmitted] = useState<{
    owner: string;
    draftKey: string;
    requests: ActionList;
  } | null>(null);
  const [retryError, setRetryError] = useState(false);
  // Only a host retry can reduce the number of variants. It still goes through a fresh review.
  const requestReview = useCallback(
    async (input: ActionList, retryCount?: number) => {
      const { draft, config, workflow, workspaceId } = scope;
      const projection = draft?.actions;
      if (
        !scope.canSubmit ||
        !workspaceId ||
        !projection ||
        current.current !== scope ||
        busy.current
      )
        return false;
      busy.current = true;
      try {
        if (!Array.isArray(input) || !input.length || input.length > 8) throw new Error();
        const seen = new Set<string>();
        const requests = structuredClone(input);
        const actions = requests.map(({ params: proposed, prompt, outputBackground }) => {
          const params = readExtensionWorkflowParams(workflow, proposed);
          const restored =
            typeof params.actionId === 'string'
              ? projection.project(config, params.actionId)
              : null;
          const effective = restored?.recipeParams;
          if (
            typeof prompt !== 'string' ||
            !prompt.trim() ||
            prompt.length > MAX_WORKFLOW_PROMPT_CHARS ||
            typeof params.actionId !== 'string' ||
            seen.has(params.actionId) ||
            !restored ||
            !effective ||
            effective.actionId !== params.actionId ||
            effective.mode !== config.recipeParams?.mode ||
            params.mode !== effective.mode ||
            effective.capability !== 'ready' ||
            (outputBackground !== undefined &&
              outputBackground !== 'workflow' &&
              outputBackground !== 'transparent')
          )
            throw new Error();
          seen.add(params.actionId);
          return {
            prompt,
            params: effective,
            aspectRatio: restored.aspectRatio,
            outputBackground: outputBackground ?? config.outputBackground,
          };
        });
        if (
          config.attachments.length >
          Math.min(
            workflow.references?.max ?? 0,
            resolveProviderMaxInputImages(scope.provider, config.googleImageModel),
          )
        )
          throw new Error();
        const attachments = config.attachments.map((item) => ({
          ...item,
          dataUrl: item.dataUrl || item.sourceUrl || '',
        }));
        if (attachments.some((item) => item.isProcessing || !item.dataUrl)) throw new Error();
        const batchCount = actions.length === 1 ? (retryCount ?? config.batchCount) : 1;
        if (
          !(await confirm({
            attachments,
            prompts: actions.map((action) => action.prompt),
            actionLabels: actions.map(({ params }) => ({
              id: String(params.actionId),
              label: String(params.actionLabel),
            })),
            variants: batchCount * actions.length,
            sourceFirst: workflow.composer?.sourceFirst,
          }))
        )
          return false;
        if (tracked) {
          setSubmitted({ owner, draftKey, requests });
          setRetryError(false);
          begin(batchCount * actions.length);
        }
        for (const { prompt, params, aspectRatio, outputBackground } of actions) {
          if (
            current.current !== scope ||
            config.attachments.length !== attachments.length ||
            attachments.some((item, i) => {
              const live = config.attachments[i];
              return (
                live.id !== item.id ||
                (live.dataUrl || live.sourceUrl) !== item.dataUrl ||
                live.sourceUrl !== item.sourceUrl ||
                live.isProcessing
              );
            })
          )
            return false;
          onGenerate(
            prompt,
            {
              recipeId: workflow.recipeId,
              recipeParams: params,
              prompt,
              batchCount,
              attachments,
              aspectRatio,
              outputBackground,
            },
            {
              preventModal: true,
              ...(tracked && {
                useCurrentAttachments: true,
                onJobCreated: (job) =>
                  onJobCreated(job, actions.length > 1 ? String(params.actionId) : undefined),
              }),
            },
          );
        }
        return true;
      } catch {
        throw new Error(t('extensions.run.failed'));
      } finally {
        busy.current = false;
      }
    },
    [scope, confirm, onGenerate, t, tracked, owner, draftKey, begin, onJobCreated],
  );
  const reviewActions = useCallback<ReviewActions>(
    (input) => requestReview(input),
    [requestReview],
  );
  const { run, running } = tracker;
  const sameDraft = submitted?.draftKey === draftKey;
  const reviewedAction =
    tracked &&
    submitted?.owner === owner &&
    run &&
    (running || (sameDraft && (run.phase === 'failed' || run.phase === 'review'))) ? (
      <WorkflowRunAction
        label={t('extensions.run.review')}
        icon={null}
        cost={run.total}
        provider={providerBrandChipLabel(provider)}
        need={
          run.phase === 'review'
            ? {
                text: t('dock.run.toReview', { count: run.review }),
                fix: {
                  label: t('dock.run.openReview'),
                  onClick: () => void requestStudioOpen({ kind: 'review' }),
                },
              }
            : null
        }
        state={tracker}
        onRun={(count) => {
          if (run.phase !== 'failed' || !sameDraft) return;
          const failed = run.failedActions;
          const requests = failed.length
            ? submitted.requests.filter(({ params }) => failed.includes(String(params.actionId)))
            : submitted.requests;
          void requestReview(requests, requests.length === 1 ? count : 1).catch(() =>
            setRetryError(true),
          );
        }}
      />
    ) : null;
  const generateRunItem = useCallback<GenerateItem>(
    async (input) => {
      if (
        !scope.canSubmit ||
        !scope.workspaceId ||
        !scope.runId ||
        current.current !== scope ||
        busy.current
      )
        return false;
      busy.current = true;
      try {
        const handoff: Handoff = structuredClone(input);
        const { referenceImageIds: ids, variants, prompt } = handoff;
        const params = readExtensionWorkflowParams(scope.workflow, handoff.params);
        const max = scope.workflow.references?.max ?? 0;
        if (
          handoff.runId !== scope.runId ||
          params.runId !== scope.runId ||
          !params.runItemId ||
          !params.dispatchId ||
          !Number.isInteger(variants) ||
          variants < 1 ||
          variants > 4 ||
          typeof prompt !== 'string' ||
          !prompt.trim() ||
          prompt.length > MAX_WORKFLOW_PROMPT_CHARS ||
          !Array.isArray(ids) ||
          ids.length > max ||
          (ids.length && !scope.canRead) ||
          (params.correctionMode === true && !ids.length) ||
          ids.some((id) => typeof id !== 'string' || !id || id.length > 200) ||
          new Set(ids).size !== ids.length
        )
          throw new Error();
        const references = await readReferences(ids, scope.workspaceId);
        if (current.current !== scope) return false;
        const attachments: Attachment[] = [...references, ...scope.config.attachments]
          .filter((item, i, all) => all.findIndex((other) => other.dataUrl === item.dataUrl) === i)
          .slice(0, max);
        if (
          !(await confirm({
            attachments,
            prompts: [prompt],
            variants,
            correction: params.correctionMode === true,
          }))
        )
          return false;
        const live = await readReferences(ids, scope.workspaceId);
        if (current.current !== scope) return false;
        if (live.some((item, i) => item.sourceUrl !== references[i].sourceUrl)) throw new Error();
        const aspectRatio = IMAGE_GEN_RATIO_OPTIONS.find(
          ({ ratio }) => ratio === params.aspectRatio,
        )?.ratio;
        onGenerate(
          prompt,
          {
            recipeId: scope.workflow.recipeId,
            recipeParams: params,
            batchCount: variants,
            ...(scope.workflow.runs?.singleDispatch && { wildcardMode: 'perImage' as const }),
            attachments,
            ...(aspectRatio && { aspectRatio }),
            ...(isCodexHttpImageSizeTier(params.imageSize) && { imageSize: params.imageSize }),
            outputBackground: params.background === 'transparent' ? 'transparent' : 'workflow',
          },
          { preventModal: scope.workflow.composer?.dock === 'workflow' },
        );
        return true;
      } catch {
        throw new Error(t('extensions.run.failed'));
      } finally {
        busy.current = false;
      }
    },
    [scope, onGenerate, confirm, t],
  );
  return {
    generateRunItem,
    reviewActions,
    reviewedAction,
    reviewStatus:
      sameDraft &&
      submitted?.owner === owner &&
      (retryError ? (
        <span role="alert">{t('extensions.run.failed')}</span>
      ) : run?.phase === 'done' || run?.phase === 'stopped' ? (
        <span role="status">{t(run.phase === 'done' ? 'dock.run.done' : 'dock.run.stopped')}</span>
      ) : null),
    dialog: review && <RunDialog review={review} provider={provider} />,
  };
}

function RunDialog({
  review: { answer, prompts, actionLabels, variants, correction, sourceFirst, attachments },
  provider,
}: {
  review: Review;
  provider: string;
}) {
  const { t, language } = useT();
  const labels: Readonly<Record<string, string>> = characterLabLabelsEs;
  const [ready, setReady] = useState(0);
  const [failed, setFailed] = useState(false);
  const wildcards = prompts.some((prompt) => hasWildcardSyntax(prompt));
  const count = t(wildcards ? 'extensions.run.variants' : 'create.output.images', {
    count: variants,
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) answer(false);
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus=".run-review-cancel"
        className="gap-4 sm:max-w-lg"
      >
        <div className="space-y-2">
          <DialogTitle>{t('extensions.run.review')}</DialogTitle>
          <DialogDescription>
            {providerBrandChipLabel(provider)} · {count} ·{' '}
            {sourceFirst && attachments.length > 0 && <>{t('extensions.run.source')} · </>}
            {t('extensions.run.referenceCount', {
              count: sourceFirst ? Math.max(0, attachments.length - 1) : attachments.length,
            })}
          </DialogDescription>
        </div>
        {actionLabels && prompts.length > 1 ? (
          <div className="max-h-[40vh] overflow-y-auto text-sm">
            {actionLabels.map(({ id, label }, i) => (
              <details key={label + i} className="border-b border-[var(--wb-line)] last:border-0">
                <summary className="cursor-pointer rounded-[var(--wb-radius)] px-2 py-2 font-medium hover:bg-[var(--wb-well)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring-color)]">
                  {i + 1}. {language === 'es' ? (labels[id] ?? label) : label}
                </summary>
                <p className="px-2 pb-3 whitespace-pre-wrap break-words text-[var(--wb-muted)]">
                  {prompts[i]}
                </p>
              </details>
            ))}
          </div>
        ) : (
          <p className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words text-sm">
            {prompts[0]}
          </p>
        )}
        {wildcards && <p className="text-sm">{t('extensions.run.wildcards')}</p>}
        {!!attachments.length && (
          <div className="flex flex-wrap gap-2">
            {attachments.map((item) => (
              <img
                key={item.id}
                src={item.dataUrl}
                alt={item.name}
                onLoad={() => setReady((n) => n + 1)}
                onError={() => setFailed(true)}
                className="size-20 object-contain bg-[var(--wb-well)] rounded-[var(--wb-radius)]"
              />
            ))}
          </div>
        )}
        {failed && (
          <p role="alert" className="text-sm text-[var(--wb-danger)]">
            {t('extensions.output.unavailable')}
          </p>
        )}
        {correction && <p className="text-sm">{t('extensions.run.correction')}</p>}
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            className="run-review-cancel"
            onClick={() => answer(false)}
          >
            {t('confirm.cancel')}
          </Button>
          <Button
            type="button"
            disabled={failed || ready !== attachments.length}
            onClick={(event) => {
              if (event.isTrusted) answer(true);
            }}
          >
            {wildcards
              ? t('create.live.generate')
              : t('create.live.generateOutput', { outputSummary: count })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
