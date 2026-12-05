import React, { useEffect, useRef, useState } from 'react';
import {
  CoffeeCup as Coffee,
  EditPencil as PencilLine,
  List,
  ViewColumns2 as Scale,
  Refresh as RefreshCw,
  Square,
  MagicWand as WandSparkles,
} from 'iconoir-react';
import { useT } from '../../../lib/i18n';
import { DEFAULT_GENERATION_CONFIG } from '../../../constants';
import { requestStudioOpen } from '../../../hooks/useStudioOpenRequest';
import { materializeCatalogEntryImageWithConfig } from '../../../lib/studioCatalogImageAdapter';
import { getCatalogImageDetail, updateCatalogImage } from '../../../services/studio-api/catalog';
import type { GeneratedImageWithConfig } from '../../../types';
import { ImageComparison, COMPARE_MAX_IMAGES } from '../../../components/ImageComparison';
import { toStudioAssetUrl } from '../../../services/studio-api/assetUrls';
import {
  createCozyGenerateRequest,
  createCozyGenerationLink,
  isCozyLinkSettled,
  parseCozyGenerationLink,
  updateCozyGenerationLink,
  type CozyBatchStatus,
  type CozyErrorCode,
  type CozyGenerationLink,
  type CozyResultImage,
} from '../domain/integrations/cozy';
import { CozyGenerationError, cozyGeneration } from '../services/cozyGeneration';
import {
  COZY_MONITOR_DELAY_MS,
  cozyMonitorMode,
  mergeCozyObservation,
  useCozyStore,
  type CozyObservation,
} from '../store/cozyStore';
import { useSettingsStore } from '../store/settingsStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { Button } from './ui/Button';
import type { UploadedMedia } from '../types';
import { ensureBase64Data } from '../utils/imageUtils';

export interface CozyStudioPanelProps {
  promptId: string;
  prompt: string;
  /** The Prompt Wizard session. It also keys the remembered reference choice. */
  analysisId?: string | null;
  aspectRatio?: string;
  imageSize?: string;
  referenceImage?: UploadedMedia | null;
  link?: CozyGenerationLink | null;
  /** Upsert by requestId. This is awaited before a generation request is sent. */
  onLinkChange: (link: CozyGenerationLink) => void | Promise<void>;
  disabled?: boolean;
}

type PanelError = CozyErrorCode | 'save' | 'invalidLink' | 'createUnavailable' | 'compareFailed';

class LinkPersistenceError extends Error {}

function parsePanelLink(
  link: CozyGenerationLink | null | undefined,
  promptId: string,
): CozyGenerationLink | null {
  if (!link) return null;
  const restored = parseCozyGenerationLink(link);
  if (restored.promptId !== promptId) throw new Error('prompt');
  return restored;
}

function tryParsePanelLink(link: CozyGenerationLink | null | undefined, promptId: string) {
  try {
    return { link: parsePanelLink(link, promptId), invalid: false };
  } catch {
    return { link: null, invalid: true };
  }
}

function errorCode(failure: unknown): PanelError {
  if (failure instanceof LinkPersistenceError) return 'save';
  if (failure instanceof CozyGenerationError) return failure.code;
  return 'invalid_request';
}

function sameResults(current: readonly CozyResultImage[], next: readonly CozyResultImage[]) {
  return (
    current.length === next.length &&
    current.every(
      (image, index) =>
        image.id === next[index]?.id && image.thumbnailUrl === next[index]?.thumbnailUrl,
    )
  );
}

/** Opens the image in Cozy's viewer; on Prompt Wizard's own page, in a new tab. */
function openInViewer(image: CozyResultImage, imageIds: string[]) {
  if (requestStudioOpen({ kind: 'image', imageId: image.id, imageIds })) return;
  window.open(toStudioAssetUrl(image.publicUrl), '_blank', 'noopener,noreferrer');
}

/** Opens the batch card in Cozy's Jobs; on Prompt Wizard's own page, in Cozy's main page. */
function openInJobs(batchId: string) {
  if (requestStudioOpen({ kind: 'batch', batchId })) return;
  const url = new URL('/', window.location.origin);
  url.searchParams.set('batch', batchId);
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** A thumbnail read by catalog id when the current results page does not include it. */
function CozyResultThumb({
  id,
  index,
  image,
  batchIds,
}: {
  id: string;
  index: number;
  image?: CozyResultImage;
  /** Every result of the batch, so the viewer can move between them. */
  batchIds: string[];
}) {
  const { t } = useT();
  const [stored, setStored] = useState<CozyResultImage | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let active = true;
    setStored(null);
    setMissing(false);
    if (!image)
      cozyGeneration.image(id).then(
        (found) => active && setStored(found),
        () => active && setMissing(true),
      );
    return () => {
      active = false;
    };
  }, [id, image]);
  const shown = image ?? stored;
  if (!shown)
    return (
      <p className="grid aspect-square place-items-center rounded-lg bg-app-inset p-3 text-center text-xs text-app-muted">
        {missing
          ? t('promptWizard.generate.imageMissing')
          : t('promptWizard.generate.imageLoading')}
      </p>
    );
  return (
    <button
      type="button"
      onClick={() => openInViewer(shown, batchIds)}
      aria-label={t('promptWizard.generate.openImage', { index: index + 1 })}
      className="relative block w-full overflow-hidden rounded-lg border border-app-line bg-app-inset"
    >
      <img
        src={toStudioAssetUrl(shown.thumbnailUrl ?? shown.publicUrl)}
        alt={t('promptWizard.generate.imageAlt')}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="aspect-square w-full object-cover"
      />
    </button>
  );
}

export function CozyStudioPanel({
  promptId,
  prompt,
  analysisId,
  aspectRatio = '1:1',
  imageSize = '1K',
  referenceImage,
  link,
  onLinkChange,
  disabled = false,
}: CozyStudioPanelProps) {
  const { t } = useT();
  const studio = useCozyStore((state) => state.studio);
  const sessionKey = analysisId ?? promptId;
  const useSource = useWorkspaceStore((state) => {
    for (const workspace of state.workspaces)
      for (const session of workspace.sessions)
        if (session.id === analysisId) return session.useSourceReference !== false;
    return true;
  });
  const [comparison, setComparison] = useState<GeneratedImageWithConfig[] | null>(null);
  const rememberedProvider = useSettingsStore((state) => state.globalSettings.cozyProviderId);
  const [initial] = useState(() => tryParsePanelLink(link, promptId));
  const [activeLink, setActiveLink] = useState<CozyGenerationLink | null>(initial.link);
  const [invalidLink, setInvalidLink] = useState(initial.invalid);
  const activeLinkRef = useRef(activeLink);
  const [providerOverride, setProviderOverride] = useState<string | null>(null);
  const [images, setImages] = useState<readonly CozyResultImage[]>([]);
  const [hasMoreImages, setHasMoreImages] = useState(false);
  const [referenceIds, setReferenceIds] = useState<readonly string[]>([]);
  const [error, setError] = useState<PanelError | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [visible, setVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  );
  const busyRef = useRef(false);
  const alive = useRef(true);
  const queue = useRef(Promise.resolve());
  const mutationGen = useRef(0);
  const hydratedRef = useRef<string | null>(null);
  const onLinkChangeRef = useRef(onLinkChange);
  onLinkChangeRef.current = onLinkChange;

  useEffect(() => {
    alive.current = true;
    if (useCozyStore.getState().studio.phase !== 'ready') void useCozyStore.getState().loadStudio();
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    const restored = tryParsePanelLink(link, promptId);
    if (activeLinkRef.current?.requestId !== restored.link?.requestId) {
      setImages([]);
      setHasMoreImages(false);
      hydratedRef.current = null;
    }
    activeLinkRef.current = restored.link;
    setActiveLink(restored.link);
    setInvalidLink(restored.invalid);
  }, [link, promptId]);

  const providers = studio.phase === 'ready' ? studio.providers : [];
  const listed = (id: string | null | undefined) =>
    id ? providers.find((provider) => provider.providerId === id) : undefined;
  const unsettled = Boolean(activeLink && !isCozyLinkSettled(activeLink));
  const providerId =
    activeLink && unsettled
      ? activeLink.request.providerId
      : (providerOverride ??
        (listed(rememberedProvider) ? rememberedProvider : undefined) ??
        (studio.phase === 'ready' ? studio.defaultProviderId : 'chatgpt'));
  const currentProvider = listed(providerId);

  /** Persists the receipt before anything else reads it. Updates run one after another. */
  const commit = (produce: (latest: CozyGenerationLink | null) => CozyGenerationLink | null) => {
    const run = queue.current.then(async () => {
      const next = produce(activeLinkRef.current);
      if (!next) return;
      try {
        await onLinkChangeRef.current(next);
      } catch {
        throw new LinkPersistenceError();
      }
      activeLinkRef.current = next;
      if (alive.current) setActiveLink(next);
    });
    queue.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const runAction = async (name: string, action: () => Promise<void>) => {
    if (busyRef.current || disabled) return;
    busyRef.current = true;
    mutationGen.current += 1;
    setBusy(name);
    setError(null);
    try {
      await action();
    } catch (failure) {
      if (alive.current) setError(errorCode(failure));
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(null);
    }
  };

  /** Reads the batch and its catalog images, then merges them into the receipt. */
  const observe = async (automatic: boolean): Promise<CozyBatchStatus | null> => {
    const startedGen = mutationGen.current;
    const captured = activeLinkRef.current;
    if (!captured) return null;
    try {
      const batch = await cozyGeneration.batch(captured.batchId ?? captured.requestId);
      const wantImages =
        !automatic || ['queued', 'running', 'completed', 'partial'].includes(batch.status);
      const page = wantImages ? await cozyGeneration.results(batch.workspaceId, batch.id) : null;
      if (startedGen !== mutationGen.current || !alive.current) return null;
      const observation: CozyObservation = {
        requestId: captured.requestId,
        batchId: batch.id,
        cozyWorkspaceId: batch.workspaceId,
        jobIds: batch.jobs.map((job) => job.id),
        status: batch.status,
        ...(page ? { catalogImageIds: page.images.map((image) => image.id) } : {}),
      };
      await commit((latest) => (latest ? mergeCozyObservation(latest, observation) : null));
      if (page && activeLinkRef.current?.requestId === captured.requestId) {
        setImages((current) => (sameResults(current, page.images) ? current : page.images));
        setHasMoreImages(page.hasMore);
      }
      if (automatic && (batch.status === 'completed' || batch.status === 'partial'))
        hydratedRef.current = captured.requestId;
      return batch.status;
    } catch (failure) {
      if (!automatic) throw failure;
      if (alive.current && startedGen === mutationGen.current) setError(errorCode(failure));
      return null;
    }
  };
  const observeRef = useRef(observe);
  observeRef.current = observe;

  const monitorMode = cozyMonitorMode({
    visible,
    status: activeLink?.status ?? null,
    batchId: activeLink?.batchId ?? null,
    mutating: Boolean(busy),
    hydrated: Boolean(activeLink && hydratedRef.current === activeLink.requestId),
  });

  useEffect(() => {
    if (monitorMode === 'idle' || !activeLink?.requestId) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const run = async () => {
      const status = await observeRef.current(true);
      if (stopped || status === null) return;
      if (monitorMode === 'poll' && (status === 'queued' || status === 'running'))
        timer = setTimeout(() => void run(), COZY_MONITOR_DELAY_MS);
    };
    void run();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [monitorMode, activeLink?.requestId]);

  /** Sends a saved receipt. An uncertain answer keeps it for a retry with the same identity. */
  const acceptBatch = async (captured: CozyGenerationLink) => {
    try {
      const batch = await cozyGeneration.submit(captured.request);
      await commit((latest) =>
        latest?.requestId === captured.requestId
          ? updateCozyGenerationLink(latest, {
              batchId: batch.id,
              cozyWorkspaceId: batch.workspaceId,
              jobIds: batch.jobs.map((job) => job.id),
              status: batch.status,
              lastError: undefined,
            })
          : null,
      );
    } catch (failure) {
      if (failure instanceof CozyGenerationError) {
        const rejected = failure.code === 'rejected' || failure.code === 'invalid_request';
        await commit((latest) =>
          latest?.requestId === captured.requestId
            ? updateCozyGenerationLink(latest, {
                status: rejected ? 'rejected' : 'unknown',
                lastError: { code: failure.code },
              })
            : null,
        );
      }
      throw failure;
    }
  };

  const generate = () =>
    runAction('generate', async () => {
      if (invalidLink || unsettled || !currentProvider?.canExecute) return;
      const workspaceId = await cozyGeneration.ensureWorkspace();
      const referenceUrls: string[] = [];
      if (useSource && referenceImage?.mimeType.startsWith('image/')) {
        const base64 = await ensureBase64Data(referenceImage);
        referenceUrls.push(
          await cozyGeneration.importReference({
            name: referenceImage.name || 'prompt-wizard-reference',
            dataUrl: `data:${referenceImage.mimeType};base64,${base64}`,
          }),
        );
      }
      const request = createCozyGenerateRequest({
        prompt,
        providerId,
        workspaceId,
        aspectRatio,
        imageSize,
        referenceIds,
        referenceUrls,
      });
      if (useSettingsStore.getState().globalSettings.cozyProviderId !== providerId)
        useSettingsStore.getState().updateGlobalSettings({ cozyProviderId: providerId });
      const captured = createCozyGenerationLink({ promptId, analysisId, request });
      await commit(() => captured);
      setImages([]);
      setHasMoreImages(false);
      setReferenceIds([]);
      hydratedRef.current = null;
      await acceptBatch(captured);
    });

  const retry = () =>
    runAction('retry', async () => {
      const captured = activeLinkRef.current;
      if (captured && !captured.batchId) await acceptBatch(captured);
    });

  const refresh = () =>
    runAction('refresh', async () => {
      await observe(false);
    });

  const cancel = () =>
    runAction('cancel', async () => {
      const captured = activeLinkRef.current;
      if (!captured) return;
      await cozyGeneration.cancel(captured.jobIds);
      await observe(false);
    });

  /** The analyzed image and the images of this request, side by side in Cozy's comparison. */
  const compare = () =>
    runAction('compare', async () => {
      if (!referenceImage) return;
      try {
        const details = await Promise.all(
          resultIds.slice(0, COMPARE_MAX_IMAGES - 1).map((id) => getCatalogImageDetail(id)),
        );
        const reference: GeneratedImageWithConfig = {
          id: `wizard-reference-${sessionKey}`,
          src: referenceImage.previewUrl,
          mimeType: referenceImage.mimeType,
          batchId: '',
          createdAt: Date.now(),
          config: {
            ...DEFAULT_GENERATION_CONFIG,
            prompt: t('promptWizard.generate.referenceName'),
          },
        };
        setComparison([reference, ...details.map(materializeCatalogEntryImageWithConfig)]);
      } catch {
        throw new CozyGenerationError('invalid_response');
      }
    });

  /** The prompt and the references go to Create to refine them there. */
  const openCreate = () =>
    runAction('create', async () => {
      const referenceUrls: string[] = [];
      if (useSource && referenceImage?.mimeType.startsWith('image/')) {
        const base64 = await ensureBase64Data(referenceImage);
        referenceUrls.push(
          await cozyGeneration.importReference({
            name: referenceImage.name || 'prompt-wizard-reference',
            dataUrl: `data:${referenceImage.mimeType};base64,${base64}`,
          }),
        );
      }
      if (!requestStudioOpen({ kind: 'create', prompt, referenceIds, referenceUrls }))
        setError('createUnavailable');
    });

  const canRetry = Boolean(
    activeLink &&
    !activeLink.batchId &&
    activeLink.status === 'unknown' &&
    activeLink.lastError?.code !== 'conflict',
  );
  const canCancel = Boolean(
    activeLink && ['queued', 'running'].includes(activeLink.status) && activeLink.jobIds.length,
  );
  const blocked = Boolean(busy) || disabled;
  const shownError: PanelError | null =
    error ?? (invalidLink ? 'invalidLink' : (activeLink?.lastError?.code ?? null));
  const resultIds = [
    ...new Set([...(activeLink?.catalogImageIds ?? []), ...images.map((image) => image.id)]),
  ];
  const statusLine =
    studio.phase === 'checking'
      ? t('promptWizard.generate.checking')
      : studio.phase === 'error'
        ? t('promptWizard.generate.error.unavailable')
        : activeLink
          ? `${t(`promptWizard.generate.status.${activeLink.status}`)} · ${t('promptWizard.generate.results', { count: resultIds.length })}`
          : t('promptWizard.generate.ready');

  return (
    <section
      aria-label={t('promptWizard.generate.region')}
      className="min-w-0 space-y-3 rounded-xl border border-app-line bg-black/25 p-3"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <Coffee aria-hidden="true" className="h-4 w-4 shrink-0 text-app-accent" />
        <span className="font-semibold text-app-text">Cozy Studio</span>
        <span role="status" aria-live="polite" className="ml-auto min-w-0 text-app-muted">
          {statusLine}
        </span>
        {studio.phase === 'error' && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void useCozyStore.getState().loadStudio()}
            icon={<RefreshCw className="h-3 w-3" />}
          >
            {t('promptWizard.generate.checkAgain')}
          </Button>
        )}
      </div>
      {studio.phase === 'ready' && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1 text-xs text-app-muted">
            {t('promptWizard.generate.provider')}
            <select
              value={providerId}
              onChange={(event) => setProviderOverride(event.target.value)}
              disabled={blocked || unsettled}
              className="mt-1 block min-h-11 w-full rounded-lg border border-app-line bg-app-surface px-2 py-2 text-xs text-app-text"
            >
              {!currentProvider && (
                <option value={providerId}>
                  {t('promptWizard.generate.providerMissing', { name: providerId })}
                </option>
              )}
              {providers.map((provider) => (
                <option
                  key={provider.providerId}
                  value={provider.providerId}
                  disabled={!provider.canExecute}
                >
                  {provider.canExecute
                    ? provider.label
                    : t('promptWizard.generate.providerNotSetUp', { name: provider.label })}
                </option>
              ))}
            </select>
          </label>
          <span className="shrink-0 text-xs text-app-muted sm:pb-3">
            {t('promptWizard.generate.summary', { ratio: aspectRatio, size: imageSize })}
          </span>
        </div>
      )}
      {referenceImage?.mimeType.startsWith('image/') && (
        <label className="flex min-h-11 min-w-0 items-center gap-2 text-xs text-app-text">
          <input
            type="checkbox"
            checked={useSource}
            disabled={blocked || unsettled}
            onChange={(event) => {
              if (analysisId)
                void useWorkspaceStore
                  .getState()
                  .setUseSourceReference(analysisId, event.target.checked);
            }}
          />
          {t('promptWizard.generate.useReference')}
        </label>
      )}
      {activeLink && unsettled && activeLink.request.prompt !== prompt && (
        <p className="text-xs text-app-warning/80">{t('promptWizard.generate.promptChanged')}</p>
      )}
      {activeLink?.status === 'needs_review' && (
        <p className="text-xs text-app-warning/80">{t('promptWizard.generate.needsReview')}</p>
      )}
      {shownError && (
        <p role="alert" className="text-xs leading-relaxed text-app-danger">
          {t(`promptWizard.generate.error.${shownError}`)}
        </p>
      )}
      {resultIds.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {resultIds.map((id, index) => (
            <div key={id} className="min-w-0 space-y-1">
              <CozyResultThumb
                id={id}
                index={index}
                image={images.find((image) => image.id === id)}
                batchIds={resultIds}
              />
              <label className="flex min-h-8 min-w-0 items-center gap-1 text-xs text-app-muted">
                <input
                  type="checkbox"
                  checked={referenceIds.includes(id)}
                  disabled={blocked || unsettled}
                  onChange={() =>
                    setReferenceIds((current) =>
                      current.includes(id)
                        ? current.filter((item) => item !== id)
                        : [...current, id],
                    )
                  }
                />
                {t('promptWizard.generate.asReference')}
              </label>
            </div>
          ))}
        </div>
      )}
      {hasMoreImages && (
        <p className="text-xs text-app-muted">{t('promptWizard.generate.moreResults')}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11 flex-1"
          onClick={() => void generate()}
          isLoading={busy === 'generate'}
          icon={<WandSparkles className="h-3.5 w-3.5" />}
          disabled={
            blocked ||
            invalidLink ||
            unsettled ||
            studio.phase !== 'ready' ||
            !currentProvider?.canExecute ||
            !prompt.trim()
          }
        >
          {activeLink
            ? t('promptWizard.generate.generateAnother')
            : t('promptWizard.generate.generate')}
        </Button>
        {canRetry && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            onClick={() => void retry()}
            disabled={blocked}
            isLoading={busy === 'retry'}
          >
            {t('promptWizard.generate.retry')}
          </Button>
        )}
        {canCancel && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11"
            onClick={() => void cancel()}
            disabled={blocked}
            isLoading={busy === 'cancel'}
            icon={<Square className="h-3 w-3" />}
          >
            {t('promptWizard.generate.cancel')}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11"
          onClick={() => void openCreate()}
          disabled={blocked || !prompt.trim()}
          isLoading={busy === 'create'}
          icon={<PencilLine className="h-3.5 w-3.5" />}
        >
          {t('promptWizard.generate.openCreate')}
        </Button>
        {referenceImage && resultIds.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11"
            onClick={() => void compare()}
            disabled={blocked}
            isLoading={busy === 'compare'}
            icon={<Scale className="h-3.5 w-3.5" />}
          >
            {t('promptWizard.generate.compare')}
          </Button>
        )}
        {activeLink?.batchId && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11"
            onClick={() => openInJobs(activeLink.batchId!)}
            icon={<List className="h-3.5 w-3.5" />}
          >
            {t('promptWizard.generate.showInJobs')}
          </Button>
        )}
      </div>
      {activeLink && (
        <details className="rounded-lg border border-app-line">
          <summary className="min-h-11 cursor-pointer px-2 py-3 text-xs text-app-muted">
            {t('promptWizard.generate.details')}
          </summary>
          <div className="space-y-1 px-2 pb-2 text-xs text-app-muted">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="max-w-full"
              onClick={() => void refresh()}
              disabled={blocked}
              isLoading={busy === 'refresh'}
              icon={<RefreshCw className="h-3 w-3" />}
            >
              {t('promptWizard.generate.refresh')}
            </Button>
            <p className="break-all">
              {t('promptWizard.generate.requestId')}:{' '}
              <span className="font-mono">{activeLink.requestId}</span>
            </p>
            {activeLink.jobIds.length > 0 && (
              <p className="break-all">
                {t('promptWizard.generate.jobIds')}:{' '}
                <span className="font-mono">{activeLink.jobIds.join(', ')}</span>
              </p>
            )}
            <p className="break-all">
              {t('promptWizard.generate.provider')}:{' '}
              <span className="font-mono">{activeLink.request.providerId}</span>
            </p>
          </div>
        </details>
      )}
      {comparison && comparison.length >= 2 && (
        <ImageComparison
          images={comparison}
          workspaceId={activeLink?.cozyWorkspaceId ?? ''}
          onToggleFavorite={(imageId) => {
            if (!imageId.startsWith('wizard-reference-'))
              void updateCatalogImage(imageId, { isFavorite: true }).catch(() => undefined);
          }}
          onClose={() => setComparison(null)}
        />
      )}
    </section>
  );
}
