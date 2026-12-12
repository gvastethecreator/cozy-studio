import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { useT } from '../../lib/i18n';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import type { WorkflowViewProps } from '../../lib/recipeModules/types';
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
type Options = Pick<WorkflowViewProps, 'config' | 'workspaceId' | 'onGenerate'> & {
  workflow: CodeExtensionListWorkflow;
  loadKey: string;
  provider: string;
  runId: unknown;
  canRead: boolean;
};
type Review = { attachments: Attachment[]; handoff: Handoff; answer: (confirm: boolean) => void };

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
      return { id: 'run-image-' + id, name: id, sourceUrl: url, dataUrl: url, strength: 1 };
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
  canRead,
  onGenerate,
}: Options) {
  const { t } = useT();
  const scope = useMemo(
    () => ({ workflow, loadKey, runId, provider, config, workspaceId, canRead }),
    [workflow, loadKey, runId, provider, config, workspaceId, canRead],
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
  const generateRunItem = useCallback<GenerateItem>(
    async (input) => {
      if (!scope.workspaceId || !scope.runId || current.current !== scope || busy.current)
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
        const accepted = await new Promise<boolean>((answer) => {
          pending.current = answer;
          setReview({ attachments, handoff, answer });
        });
        pending.current = null;
        if (current.current) setReview(null);
        if (!accepted || current.current !== scope) return false;
        const live = await readReferences(ids, scope.workspaceId);
        if (current.current !== scope) return false;
        if (live.some((item, i) => item.sourceUrl !== references[i].sourceUrl)) throw new Error();
        const aspectRatio = IMAGE_GEN_RATIO_OPTIONS.find(
          ({ ratio }) => ratio === params.aspectRatio,
        )?.ratio;
        onGenerate(prompt, {
          recipeId: scope.workflow.recipeId,
          recipeParams: params,
          batchCount: variants,
          attachments,
          ...(aspectRatio && { aspectRatio }),
          ...(isCodexHttpImageSizeTier(params.imageSize) && { imageSize: params.imageSize }),
          outputBackground: params.background === 'transparent' ? 'transparent' : 'workflow',
        });
        return true;
      } catch {
        throw new Error(t('extensions.run.failed'));
      } finally {
        busy.current = false;
      }
    },
    [scope, onGenerate, t],
  );
  return { generateRunItem, dialog: review && <RunDialog review={review} provider={provider} /> };
}

function RunDialog({
  review: { answer, handoff, attachments },
  provider,
}: {
  review: Review;
  provider: string;
}) {
  const { t } = useT();
  const [ready, setReady] = useState(0);
  const [failed, setFailed] = useState(false);
  const wildcards = hasWildcardSyntax(handoff.prompt);
  const count = t(wildcards ? 'extensions.run.variants' : 'create.output.images', {
    count: handoff.variants,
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
            {t('extensions.run.referenceCount', { count: attachments.length })}
          </DialogDescription>
        </div>
        <p className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words text-sm">
          {handoff.prompt}
        </p>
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
        {handoff.params.correctionMode === true && (
          <p className="text-sm">{t('extensions.run.correction')}</p>
        )}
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
