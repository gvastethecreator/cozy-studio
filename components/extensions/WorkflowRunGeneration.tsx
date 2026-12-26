import { runReferences, usableRunImage } from '../../packages/shared/src/workflowRunReferences';
import { IconPhotoEdit } from '@tabler/icons-react';
import { useWorkflowSteps } from './WorkflowSteps';
import { checkWindow } from '../recipes/useWorkflowQueue';
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { requestStudioOpen } from '../../hooks/useStudioOpenRequest';
import { WorkflowRunAction } from '../recipes/dock/WorkflowRunAction';
import { useWorkflowRun } from '../recipes/dock/useWorkflowRun';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ReviewDialogContent } from './ReviewPanel';
import { useT } from '../../lib/i18n';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import { getProviderManifest } from '../../packages/shared/src/providers/registry';
import { resolveProviderMaxInputImages } from '../../lib/composerProviderProjection';
import type { RecipeDraftBehavior, WorkflowViewProps } from '../../lib/recipeModules/types';
import {
  prepareWorkflowEdit,
  reviewedEdit,
  type EditConfig,
  type PixelScope,
} from '../../lib/workflowEdit';
import type { ExtensionWorkflowClaim } from '../../lib/workflowExtensions';
import { checkedWorkflowControls } from '../../lib/workflowControls';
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

type PreparedEdit = Awaited<ReturnType<typeof prepareWorkflowEdit>>;
type EditRetry = { prepared: PreparedEdit; stop: AbortSignal };
type GenerateItem = NonNullable<ExtensionWorkflowViewProps['generateRunItem']>;
type Handoff = Parameters<GenerateItem>[0];
type ReviewActions = NonNullable<ExtensionWorkflowViewProps['reviewActions']>;
type ActionList = Parameters<ReviewActions>[0];
type Options = Pick<WorkflowViewProps, 'config' | 'workspaceId' | 'onGenerate'> & {
  extension: ExtensionWorkflowClaim['extension'];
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
  edit?: {
    ratio: string;
    background: 'auto' | 'opaque' | 'transparent';
    extraRole?: 'guide' | 'mask';
    negative?: string;
  };
  actionLabels?: { id: string; label: string }[];
  variants: number;
  correction?: boolean;
  sourceFirst?: boolean;
  answer: (confirm: boolean) => void;
};

function attachmentsForStep(references: Attachment[], draft: Attachment[], max: number) {
  return runReferences(references, draft, max, (a, b) =>
    Boolean(
      (a.catalogImageId && a.catalogImageId === b.catalogImageId) ||
      (a.localPath && a.localPath === b.localPath) ||
      (a.dataUrl && a.dataUrl === b.dataUrl) ||
      (a.sourceUrl && a.sourceUrl === b.sourceUrl),
    ),
  );
}
async function readReferences(
  ids: string[],
  workspaceId: string,
  provider: string,
  approved?: Map<string, string>,
  jobs?: Set<string>,
) {
  return Promise.all(
    ids.map(async (id) => {
      const image = await getCatalogImageDetail(id);
      if (image.id !== id || !usableRunImage(image, workspaceId, provider)) throw new Error();
      const url = toStudioAssetUrl(image.publicUrl);
      if (approved && approved.get(id) !== url && (!image.jobId || !jobs?.has(image.jobId)))
        throw new Error();
      return {
        id: 'run-image-' + id,
        catalogImageId: id,
        // Resolve the catalog entry inside Studio. An output source may have its own root.
        localPath: image.filePath,
        name: id,
        sourceUrl: url,
        dataUrl: url,
        strength: 1,
      };
    }),
  );
}

function runBackground(
  workflow: CodeExtensionListWorkflow,
  params: Record<string, unknown>,
  choice: unknown,
  draft: Options['config']['outputBackground'],
): Options['config']['outputBackground'] {
  if (choice !== undefined && choice !== 'transparent' && choice !== 'workflow') throw new Error();
  if (!workflow.output?.backgroundRules && choice === undefined)
    return params.background === 'transparent' ? 'transparent' : 'workflow';
  return choice ?? draft;
}

/** Only Studio can confirm a handoff. Resolve ids again at confirmation and
 * invalidate outstanding requests on a change of run, owner, draft or provider. */
export function useWorkflowRunGeneration({
  extension,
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
  const { reviewSteps, stepsDialog } = useWorkflowSteps(
    extension,
    scope,
    current,
    busy,
    onGenerate,
  );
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
  const tracked =
    workflow.composer?.dock === 'workflow' && (!!draft?.actions || !!workflow.reviewedEdit);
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
    edit?: EditRetry;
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
        const actions = requests.map(({ params: proposed, label, prompt, outputBackground }) => {
          const params = checkedWorkflowControls(workflow, proposed);
          if (
            !params ||
            (label !== undefined &&
              (typeof label !== 'string' || !label.trim() || label.length > 160))
          )
            throw new Error();
          const restored =
            typeof params.actionId === 'string'
              ? projection.project(config, params.actionId)
              : null;
          const effective = workflow.views ? params : restored?.recipeParams;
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
            (effective.capability !== undefined && effective.capability !== 'ready') ||
            (workflow.views &&
              (effective.subject ?? '') !== (config.recipeParams?.subject ?? '')) ||
            (workflow.views &&
              scope.aliasView !== undefined &&
              effective.mode !== scope.aliasView) ||
            (outputBackground !== undefined &&
              outputBackground !== 'workflow' &&
              outputBackground !== 'transparent')
          )
            throw new Error();
          seen.add(params.actionId);
          return {
            prompt,
            params: effective,
            label:
              label ??
              (typeof effective.actionLabel === 'string'
                ? effective.actionLabel.slice(0, 160)
                : params.actionId),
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
            actionLabels: actions.map(({ params, label }) => ({
              id: String(params.actionId),
              label,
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
          void onGenerate(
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
  const confirmEdit = useCallback(
    async ({ prepared, stop }: EditRetry, variants: number) => {
      if (
        current.current !== scope ||
        !scope.canSubmit ||
        !prepared.approval.current() ||
        pending.current ||
        variants < 1 ||
        variants > prepared.approval.variants
      )
        return false;
      const { approval, overrides, aspectRatio, extraRole } = prepared;
      const cancel = () => pending.current?.(false);
      stop.addEventListener('abort', cancel, { once: true });
      try {
        if (
          !(await confirm({
            attachments: approval.attachments,
            prompts: [approval.contribution.prompt],
            variants,
            edit: {
              ratio: aspectRatio,
              background: approval.background,
              extraRole,
              negative: overrides.negativePrompt,
            },
          })) ||
          !approval.current() ||
          current.current !== scope
        )
          return false;
      } finally {
        stop.removeEventListener('abort', cancel);
      }
      if (tracked) {
        setSubmitted({ owner, draftKey, requests: [], edit: { prepared, stop } });
        setRetryError(false);
        begin(variants);
      }
      const reviewed: Partial<EditConfig> = {
        ...overrides,
        batchCount: variants,
        [reviewedEdit]: {
          ...approval,
          variants,
          current: () =>
            approval.current() &&
            current.current?.provider === scope.provider &&
            current.current.approvalId === scope.approvalId,
        },
      };
      void onGenerate(approval.contribution.prompt, reviewed, {
        preventModal: true,
        ...(tracked && { onJobCreated }),
      });
      return true;
    },
    [scope, confirm, tracked, owner, draftKey, begin, onGenerate, onJobCreated],
  );
  const { run, running } = tracker;
  const sameDraft =
    submitted?.draftKey === draftKey &&
    (!submitted?.edit || submitted.edit.prepared.approval.current());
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
          if (submitted.edit) {
            void confirmEdit(submitted.edit, count).catch(() => setRetryError(true));
            return;
          }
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
  const reviewEdit = useCallback(
    async (
      pixels: PixelScope,
      ...[request, signal]: Parameters<NonNullable<ExtensionWorkflowViewProps['reviewEdit']>>
    ) => {
      if (
        !scope.workspaceId ||
        !scope.canSubmit ||
        current.current !== scope ||
        busy.current ||
        pending.current ||
        !pixels.isActive() ||
        !pixels.signal ||
        signal?.aborted
      )
        return false;
      busy.current = true;
      try {
        const stop = signal ? AbortSignal.any([signal, pixels.signal]) : pixels.signal;
        const prepared = await prepareWorkflowEdit(
          { extension, workflow: scope.workflow },
          pixels,
          scope.config,
          scope.workspaceId,
          scope.provider,
          request,
          stop,
        );
        return await confirmEdit({ prepared, stop }, prepared.approval.variants);
      } catch {
        if (current.current !== scope || signal?.aborted || !pixels.isActive()) return false;
        throw new Error(t('extensions.run.badEdit'));
      } finally {
        busy.current = false;
      }
    },
    [scope, extension, confirmEdit, t],
  );
  const reviewRun = useCallback<NonNullable<ExtensionWorkflowViewProps['reviewRun']>>(
    async (input, prepare, signal) => {
      if (
        !scope.workflow.runs?.queue ||
        typeof scope.runId !== 'string' ||
        !scope.runId ||
        !scope.workspaceId ||
        !scope.canSubmit ||
        busy.current ||
        current.current !== scope
      )
        return false;
      const workspace = scope.workspaceId;
      const items = structuredClone(input);
      const max = scope.workflow.references?.max ?? 0;
      if (
        !Array.isArray(items) ||
        !items.length ||
        items.length > 48 ||
        new Set(items.map((i) => i.id)).size !== items.length ||
        items.some(
          (i) =>
            typeof i.id !== 'string' ||
            !i.id.trim() ||
            i.id.length > 200 ||
            typeof i.prompt !== 'string' ||
            !i.prompt.trim() ||
            i.prompt.length > MAX_WORKFLOW_PROMPT_CHARS ||
            !Number.isInteger(i.variants) ||
            i.variants < 1 ||
            i.variants > 4 ||
            !Array.isArray(i.referenceImageIds) ||
            i.referenceImageIds.length > max ||
            i.referenceImageIds.some(
              (id: string) => !scope.canRead || typeof id !== 'string' || !id || id.length > 200,
            ),
        )
      )
        throw new Error(t('extensions.run.failed'));
      busy.current = true;
      try {
        const ids = [...new Set(items.flatMap((i) => i.referenceImageIds))];
        const refs = await readReferences(ids, workspace, scope.provider);
        const attachments: Attachment[] = [...refs, ...scope.config.attachments];
        if (
          signal.aborted ||
          current.current !== scope ||
          attachments.some((a) => a.isProcessing || !a.dataUrl)
        )
          return false;
        const approved = new Map(refs.map((r) => [r.catalogImageId, r.sourceUrl]));
        const jobs = new Set<string>();
        if (
          !(await confirm({
            attachments,
            prompts: items.map((i) => i.prompt),
            actionLabels: items.map((i) => ({ id: i.id, label: i.id })),
            variants: items.reduce((n, i) => n + i.variants, 0),
          }))
        )
          return false;
        const configKey = JSON.stringify(scope.config);
        const live = () => {
          const now = current.current;
          return (
            !signal.aborted &&
            now &&
            now.loadKey === scope.loadKey &&
            now.workflow.recipeId === scope.workflow.recipeId &&
            now.workspaceId === workspace &&
            now.runId === scope.runId &&
            now.provider === scope.provider &&
            now.approvalId === scope.approvalId &&
            (now.config === scope.config || JSON.stringify(now.config) === configKey)
          );
        };
        const execute = async () => {
          for (const item of items) {
            if (!live()) return false;
            const handoff = structuredClone(await prepare(item.id));
            if (!live()) return false;
            const { prompt, variants, referenceImageIds } = handoff;
            const params = checkedWorkflowControls(scope.workflow, handoff.params);
            if (
              !params ||
              handoff.runId !== scope.runId ||
              params.runId !== scope.runId ||
              params.runItemId !== item.id ||
              !params.dispatchId ||
              prompt !== item.prompt ||
              variants !== item.variants ||
              params.correctionMode === true ||
              !Array.isArray(referenceImageIds) ||
              referenceImageIds.length > max ||
              referenceImageIds.some(
                (id) => !scope.canRead || typeof id !== 'string' || !id || id.length > 200,
              ) ||
              new Set(referenceImageIds).size !== referenceImageIds.length
            )
              throw new Error(t('extensions.run.failed'));
            await checkWindow(scope.provider);
            const existing = new Map(
              item.referenceImageIds.map((id: string) => [id, approved.get(id)!] as const),
            );
            const references = await readReferences(
              referenceImageIds,
              workspace,
              scope.provider,
              existing,
              jobs,
            );
            if (!live() || !current.current?.canSubmit) throw new Error(t('extensions.run.failed'));
            const aspectRatio = IMAGE_GEN_RATIO_OPTIONS.find(
              (o) => o.ratio === params.aspectRatio,
            )?.ratio;
            const result = await onGenerate(
              prompt,
              {
                recipeId: scope.workflow.recipeId,
                recipeParams: params,
                batchCount: variants,
                wildcardMode: 'perImage',
                attachments: attachmentsForStep(references, scope.config.attachments, max),
                ...(aspectRatio && { aspectRatio }),
                ...(isCodexHttpImageSizeTier(params.imageSize) && { imageSize: params.imageSize }),
                outputBackground: runBackground(
                  scope.workflow,
                  params,
                  handoff.outputBackground,
                  scope.config.outputBackground,
                ),
              },
              {
                preventModal: true,
                useCurrentAttachments: false,
                suppressSuccessToast: true,
                onJobCreated: (job) => {
                  jobs.add(job.id);
                },
              },
            );
            if (result?.status !== 'completed')
              throw new Error(
                (result && 'message' in result && result.message) || t('extensions.run.failed'),
              );
          }
          return !!live();
        };
        if (!navigator.locks) return await execute();
        return await navigator.locks.request(
          scope.workflow.recipeId + ':' + scope.runId,
          { ifAvailable: true },
          async (lock) => {
            if (!lock) throw new Error(t('extensions.run.locked'));
            return execute();
          },
        );
      } finally {
        busy.current = false;
      }
    },
    [scope, confirm, onGenerate, t],
  );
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
        const params = checkedWorkflowControls(scope.workflow, handoff.params);
        const max = scope.workflow.references?.max ?? 0;
        if (
          !params ||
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
        const references = await readReferences(ids, scope.workspaceId, scope.provider);
        if (current.current !== scope) return false;
        const attachments: Attachment[] = attachmentsForStep(
          references,
          scope.config.attachments,
          max,
        );
        if (
          !(await confirm({
            attachments,
            prompts: [prompt],
            variants,
            correction: params.correctionMode === true,
          }))
        )
          return false;
        const live = await readReferences(ids, scope.workspaceId, scope.provider);
        if (current.current !== scope) return false;
        if (
          live.some(
            (item, i) =>
              item.sourceUrl !== references[i].sourceUrl ||
              item.localPath !== references[i].localPath,
          )
        )
          throw new Error();
        const aspectRatio = IMAGE_GEN_RATIO_OPTIONS.find(
          ({ ratio }) => ratio === params.aspectRatio,
        )?.ratio;
        const execution = onGenerate(
          prompt,
          {
            recipeId: scope.workflow.recipeId,
            recipeParams: params,
            batchCount: variants,
            ...(scope.workflow.runs?.singleDispatch && { wildcardMode: 'perImage' as const }),
            attachments,
            ...(aspectRatio && { aspectRatio }),
            ...(isCodexHttpImageSizeTier(params.imageSize) && { imageSize: params.imageSize }),
            outputBackground: runBackground(
              scope.workflow,
              params,
              handoff.outputBackground,
              scope.config.outputBackground,
            ),
          },
          { preventModal: scope.workflow.composer?.dock === 'workflow' },
        );
        // Create returns no execution when provider or request validation blocks submission.
        if (!execution) throw new Error();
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
    reviewSteps,
    reviewEdit,
    generateRunItem,
    reviewRun,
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
    dialog:
      stepsDialog ||
      (review && <RunDialog review={review} provider={provider} names={workflow.output?.names} />),
  };
}

function RunDialog({
  review: { answer, prompts, edit, actionLabels, variants, correction, sourceFirst, attachments },
  provider,
  names,
}: {
  names?: NonNullable<CodeExtensionListWorkflow['output']>['names'];
  review: Review;
  provider: string;
}) {
  const { t, language } = useT();
  const output = (language === 'es' ? names?.es : undefined) ?? names?.en;
  const [ready, setReady] = useState(0);
  const [failed, setFailed] = useState(false);
  const wildcards =
    prompts.some((prompt) => hasWildcardSyntax(prompt)) ||
    !!(edit?.negative && hasWildcardSyntax(edit.negative));
  const count =
    output && !wildcards
      ? variants + ' ' + (variants === 1 ? output.one : output.many)
      : t(wildcards ? 'extensions.run.variants' : 'create.output.images', {
          count: variants,
        });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) answer(false);
      }}
    >
      <ReviewDialogContent
        showCloseButton={false}
        initialFocus=".run-review-cancel"
        className="gap-4 sm:max-w-lg"
      >
        <div className="space-y-2">
          {edit ? (
            <>
              <DialogTitle className="flex items-center gap-2">
                <IconPhotoEdit aria-hidden size={20} stroke={1.7} />
                {t('extensions.run.edit')}
              </DialogTitle>
              <DialogDescription className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 text-sm">
                <span>{t('extensions.generate.provider')}</span>
                <span className="text-foreground break-words">
                  {providerBrandChipLabel(provider)}
                </span>
                <span>{t('extensions.generate.output')}</span>
                <span className="text-foreground">
                  {count} · {edit.ratio} · PNG · {t(`extensions.run.background.${edit.background}`)}
                </span>
              </DialogDescription>
            </>
          ) : (
            <>
              <DialogTitle>{t('extensions.run.review')}</DialogTitle>
              <DialogDescription>
                {providerBrandChipLabel(provider)} · {count} ·{' '}
                {sourceFirst && attachments.length > 0 && <>{t('extensions.run.source')} · </>}
                {t('extensions.run.referenceCount', {
                  count: sourceFirst ? Math.max(0, attachments.length - 1) : attachments.length,
                })}
              </DialogDescription>
            </>
          )}
        </div>
        {actionLabels && prompts.length > 1 ? (
          <div className="max-h-[40vh] overflow-y-auto text-sm">
            {actionLabels.map(({ label }, i) => (
              <details key={label + i} className="border-b border-border last:border-0">
                <summary className="cursor-pointer rounded-[var(--wb-radius)] px-2 py-2 font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring-color)]">
                  {i + 1}. {label}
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
        {edit?.negative && (
          <p className="max-h-20 overflow-y-auto break-words text-xs text-[var(--wb-muted)]">
            {t('extensions.run.negative')} · {edit.negative}
          </p>
        )}
        {wildcards && <p className="text-sm">{t('extensions.run.wildcards')}</p>}
        {!!attachments.length && (
          <div className="flex max-h-28 flex-wrap gap-2 overflow-auto">
            {attachments.map((item, index) => {
              const label =
                edit &&
                t(
                  index === 0
                    ? 'extensions.run.input'
                    : edit.extraRole === 'mask'
                      ? 'extensions.run.mask'
                      : 'extensions.run.guide',
                );
              const thumbnail = (
                <img
                  key={item.id}
                  src={item.dataUrl}
                  alt={label ?? item.name}
                  onLoad={() => setReady((n) => n + 1)}
                  onError={() => setFailed(true)}
                  className="size-20 object-contain bg-[var(--wb-well)] rounded-[var(--wb-radius)]"
                />
              );
              return label ? (
                <figure key={item.id} className="grid justify-items-center gap-1 text-xs">
                  {thumbnail}
                  <figcaption>{label}</figcaption>
                </figure>
              ) : (
                thumbnail
              );
            })}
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
      </ReviewDialogContent>
    </Dialog>
  );
}
