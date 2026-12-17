import { useEffect, useMemo, useState } from 'react';
import {
  IconCoffee as Coffee,
  IconPencilFilled as PencilLine,
  IconList as List,
  IconLayoutColumns as Scale,
  IconRefresh as RefreshCw,
  IconSquare as Square,
  IconWandFilled as WandSparkles,
} from '@tabler/icons-react';
import { useT } from '../../../lib/i18n';
import { DEFAULT_GENERATION_CONFIG } from '../../../constants';
import { requestStudioOpen } from '../../../hooks/useStudioOpenRequest';
import { materializeCatalogEntryImageWithConfig } from '../../../lib/studioCatalogImageAdapter';
import { getCatalogImageDetail, updateCatalogImage } from '../../../services/studio-api/catalog';
import type { GeneratedImageWithConfig } from '../../../types';
import { ImageComparison, COMPARE_MAX_IMAGES } from '../../../components/ImageComparison';
import { toStudioAssetUrl } from '../../../services/studio-api/assetUrls';
import {
  isCozyLinkSettled,
  parseCozyGenerationLink,
  type CozyGenerationLink,
  type CozyResultImage,
} from '../domain/integrations/cozy';
import type { BatchTarget } from '../domain/generation/batch';
import { cozyGeneration } from '../services/cozyGeneration';
import {
  describeBatchFailure,
  refreshReceipts,
  retryReceipts,
  useCozyStore,
  useSessionProvider,
  type BatchBlocker,
  type BatchFailure,
} from '../store/cozyStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { Button } from './ui/Button';
import type { UploadedMedia } from '../types';
import { BatchBlockerText, BatchFailureText } from './BatchGenerateBar';
import { batchBlockerMessage } from './batchBlockerMessage';

export interface CozyStudioPanelProps {
  promptId: string;
  prompt: string;
  /** The Prompt Wizard session that holds this prompt and its receipts. */
  analysisId?: string | null;
  aspectRatio?: string;
  imageSize?: string;
  referenceImage?: UploadedMedia | null;
  /** The latest receipt of this prompt, as saved in the session. */
  link?: CozyGenerationLink | null;
  disabled?: boolean;
}

type PanelNotice = BatchFailure | { kind: 'invalidLink' | 'createUnavailable' | 'compareFailed' };

/** Catalog images read by id, kept for the page's life: a result never changes its file. */
/** Causes that block every card the same way; busy has its own spinner. */
const SESSION_BLOCKERS = new Set<BatchBlocker['code']>([
  'busy',
  'studio_checking',
  'studio_unavailable',
  'provider_missing',
  'provider_sign_in',
  'provider_setup',
]);

const resultImages = new Map<string, Promise<CozyResultImage>>();
function readResultImage(id: string) {
  let read = resultImages.get(id);
  if (!read) {
    read = cozyGeneration.image(id);
    read.catch(() => resultImages.delete(id));
    resultImages.set(id, read);
  }
  return read;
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

function CozyResultThumb({
  id,
  index,
  batchIds,
}: {
  id: string;
  index: number;
  /** Every result of the request, so the viewer can move between them. */
  batchIds: string[];
}) {
  const { t } = useT();
  const [image, setImage] = useState<CozyResultImage | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let active = true;
    setImage(null);
    setMissing(false);
    readResultImage(id).then(
      (found) => active && setImage(found),
      () => active && setMissing(true),
    );
    return () => {
      active = false;
    };
  }, [id]);
  if (!image)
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
      onClick={() => openInViewer(image, batchIds)}
      aria-label={t('promptWizard.generate.openImage', { index: index + 1 })}
      className="relative block w-full overflow-hidden rounded-lg border border-app-line bg-app-inset"
    >
      <img
        src={toStudioAssetUrl(image.thumbnailUrl ?? image.publicUrl)}
        alt={t('promptWizard.generate.imageAlt')}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="aspect-square w-full object-cover"
      />
    </button>
  );
}

/**
 * One prompt's generation in Cozy. A view: generating is a batch of one (`generateBatch`), the
 * receipt lives in the session and `useCozyBatch` (in the batch bar) keeps it current.
 */
export function CozyStudioPanel({
  promptId,
  prompt,
  analysisId,
  aspectRatio = '1:1',
  imageSize = '1K',
  referenceImage,
  link,
  disabled = false,
}: CozyStudioPanelProps) {
  const { t } = useT();
  const { studio, provider, blocker: providerCause } = useSessionProvider(analysisId);
  const useSource = useWorkspaceStore((state) => {
    for (const workspace of state.workspaces)
      for (const session of workspace.sessions)
        if (session.id === analysisId) return session.useSourceReference !== false;
    return true;
  });
  const parsed = useMemo(() => {
    if (!link) return { link: null, invalid: false };
    try {
      const restored = parseCozyGenerationLink(link);
      return restored.promptId === promptId
        ? { link: restored, invalid: false }
        : { link: null, invalid: true };
    } catch {
      return { link: null, invalid: true };
    }
  }, [link, promptId]);
  const activeLink = parsed.link;
  const [comparison, setComparison] = useState<GeneratedImageWithConfig[] | null>(null);
  const [referenceIds, setReferenceIds] = useState<readonly string[]>([]);
  const [notice, setNotice] = useState<PanelNotice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const target: BatchTarget = { kind: 'result', resultId: promptId };
  const entry =
    activeLink && analysisId ? { sessionId: analysisId, target, link: activeLink } : null;
  const unsettled = Boolean(activeLink && !isCozyLinkSettled(activeLink));

  const runAction = async (name: string, action: () => Promise<void>) => {
    if (busy || disabled) return;
    setBusy(name);
    setNotice(null);
    try {
      await action();
    } catch (failure) {
      setNotice(describeBatchFailure(failure));
    } finally {
      setBusy(null);
    }
  };

  const generateCause: BatchBlocker | null = !prompt.trim()
    ? { code: 'no_prompt', names: [] }
    : !analysisId
      ? { code: 'nothing_selected' }
      : unsettled
        ? { code: 'busy' }
        : providerCause;

  const generate = () =>
    runAction('generate', async () => {
      if (generateCause || parsed.invalid || !analysisId || !provider) return;
      await useCozyStore.getState().generateBatch([
        {
          key: `result:${promptId}`,
          sessionId: analysisId,
          prompt,
          target,
          count: 1,
          providerId: provider.providerId,
          aspectRatio,
          imageSize,
          referenceIds,
        },
      ]);
      setReferenceIds([]);
    });

  const retry = () =>
    runAction('retry', async () => {
      if (entry) await retryReceipts([entry]);
    });

  const refresh = () =>
    runAction('refresh', async () => {
      if (entry) await refreshReceipts([entry]);
    });

  const cancel = () =>
    runAction('cancel', async () => {
      if (!entry) return;
      await cozyGeneration.cancel(entry.link.jobIds);
      await refreshReceipts([entry]);
    });

  const resultIds = [...(activeLink?.catalogImageIds ?? [])];

  /** The analyzed image and the images of this request, side by side in Cozy's comparison. */
  const compare = () =>
    runAction('compare', async () => {
      if (!referenceImage) return;
      try {
        const details = await Promise.all(
          resultIds.slice(0, COMPARE_MAX_IMAGES - 1).map((id) => getCatalogImageDetail(id)),
        );
        const reference: GeneratedImageWithConfig = {
          id: `wizard-reference-${analysisId ?? promptId}`,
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
        setNotice({ kind: 'compareFailed' });
      }
    });

  /** The prompt and the references go to Create to refine them there (replace or append). */
  const openCreate = (mode: 'replace' | 'append' = 'replace') =>
    runAction('create', async () => {
      const referenceUrls =
        useSource && referenceImage?.mimeType.startsWith('image/')
          ? [await cozyGeneration.importReference(referenceImage)]
          : [];
      if (!requestStudioOpen({ kind: 'create', prompt, referenceIds, referenceUrls, mode }))
        setNotice({ kind: 'createUnavailable' });
    });
  const [createMenuOpen, setCreateMenuOpen] = useState(false);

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
  const shownNotice: PanelNotice | null =
    notice ??
    (parsed.invalid
      ? { kind: 'invalidLink' }
      : activeLink?.lastError
        ? { kind: 'cozy', code: activeLink.lastError.code }
        : null);
  const statusLine =
    studio.phase === 'checking'
      ? t('promptWizard.generate.checking')
      : activeLink
        ? `${t(`promptWizard.generate.status.${activeLink.status}`)} · ${t('promptWizard.generate.results', { count: resultIds.length })}`
        : null;
  const generateTitle = generateCause ? batchBlockerMessage(t, generateCause) : undefined;

  return (
    <section
      aria-label={t('promptWizard.generate.region')}
      className="min-w-0 space-y-3 rounded-xl border border-app-line bg-[var(--wb-well)] p-3"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <Coffee aria-hidden="true" className="h-4 w-4 shrink-0 text-app-accent" />
        <span className="font-semibold text-app-text">Cozy Studio</span>
        {provider && (
          <span className="min-w-0 text-app-muted">
            {t('promptWizard.generate.providerLine', {
              name: provider.label,
              ratio: aspectRatio,
              size: imageSize,
            })}
          </span>
        )}
        {statusLine && (
          <span role="status" aria-live="polite" className="ml-auto min-w-0 text-app-muted">
            {statusLine}
          </span>
        )}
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
      {referenceImage?.mimeType.startsWith('image/') && (
        <label className="flex min-h-(--control-height) min-w-0 items-center gap-2 text-xs text-app-text">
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
      {/* A cause that holds the whole session is said once, in the batch bar; the button keeps it
          as its tooltip. */}
      {generateCause && !SESSION_BLOCKERS.has(generateCause.code) && (
        <BatchBlockerText blocker={generateCause} />
      )}
      {shownNotice && <PanelNoticeText notice={shownNotice} />}
      {resultIds.length > 0 &&
        (() => {
          const selectedRefs = new Set(referenceIds);
          return (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {resultIds.map((id, index) => (
                <div key={id} className="min-w-0 space-y-1">
                  <CozyResultThumb id={id} index={index} batchIds={resultIds} />
                  <label className="flex min-h-8 min-w-0 items-center gap-1 text-xs text-app-muted">
                    <input
                      type="checkbox"
                      checked={selectedRefs.has(id)}
                      disabled={blocked || unsettled}
                      onChange={() =>
                        setReferenceIds((current) =>
                          selectedRefs.has(id)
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
          );
        })()}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-(--control-height) flex-1"
          onClick={() => void generate()}
          isLoading={busy === 'generate'}
          icon={<WandSparkles className="h-3.5 w-3.5" />}
          disabled={blocked || parsed.invalid || Boolean(generateCause)}
          title={generateTitle}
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
            className="min-h-(--control-height)"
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
            className="min-h-(--control-height)"
            onClick={() => void cancel()}
            disabled={blocked}
            isLoading={busy === 'cancel'}
            icon={<Square className="h-3 w-3" />}
          >
            {t('promptWizard.generate.cancel')}
          </Button>
        )}
        {createMenuOpen ? (
          <div className="flex items-center gap-1 rounded-lg border border-app-line bg-app-inset p-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-9 px-2.5 text-xs"
              disabled={blocked || !prompt.trim()}
              onClick={() => {
                setCreateMenuOpen(false);
                void openCreate('replace');
              }}
            >
              {t('promptWizard.cozy.replaceCreate')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-9 px-2.5 text-xs"
              disabled={blocked || !prompt.trim()}
              onClick={() => {
                setCreateMenuOpen(false);
                void openCreate('append');
              }}
            >
              {t('promptWizard.cozy.append')}
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-(--control-height)"
            onClick={() => setCreateMenuOpen(true)}
            disabled={blocked || !prompt.trim()}
            isLoading={busy === 'create'}
            icon={<PencilLine className="h-3.5 w-3.5" />}
          >
            {t('promptWizard.generate.openCreate')}
          </Button>
        )}
        {referenceImage && resultIds.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-(--control-height)"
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
            className="min-h-(--control-height)"
            onClick={() => openInJobs(activeLink.batchId!)}
            icon={<List className="h-3.5 w-3.5" />}
          >
            {t('promptWizard.generate.showInJobs')}
          </Button>
        )}
      </div>
      {activeLink && (
        <details className="rounded-lg border border-app-line">
          <summary className="min-h-(--control-height) cursor-pointer px-2 py-3 text-xs text-app-muted">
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

function PanelNoticeText({ notice }: { notice: PanelNotice }) {
  const { t } = useT();
  if (notice.kind === 'blocked' || notice.kind === 'save' || notice.kind === 'cozy')
    return <BatchFailureText failure={notice} />;
  return (
    <p role="alert" className="text-xs leading-relaxed text-app-danger">
      {t(`promptWizard.generate.error.${notice.kind}`)}
    </p>
  );
}
