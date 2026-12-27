import { isRecord } from '../packages/shared/src/types';
import { liveEditSource } from '../packages/shared/src/generationContracts';
import { findExtensionWorkflow } from '../lib/workflowExtensions';
import { currentCodeExtensions } from '../lib/codeExtensionState';
import { pairJobGuide } from '../lib/workflowSources';
import { useLatestRef } from './useLatestRef';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { ToastUiActionsValue } from '../contexts/ToastUiContext';
import { t } from '../lib/i18n';
import {
  materializeCatalogEntryImage,
  materializeCatalogEntryImageWithConfig,
} from '../lib/studioCatalogImageAdapter';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import { getStudioJobDetail } from '../services/studio-api/jobs';
import { buildGenerationConfigFromJob } from '../utils/catalogImageGenerationConfig';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../types';
import {
  readSelectedStyleDraft,
  projectStyleCompositionDraft,
} from '../components/recipes/styleCompositionDraft';
import {
  createSelectedStyleSlot,
  DEFAULT_SELECTED_STYLE_STRENGTH,
} from '../components/recipes/styleLayerComposer';
import { loadStyleRuntimePack } from '../components/recipes/stylesData';
import { buildGeneratedImageContextAttachment } from './useGenerationConfig';
import { useStudioOpenRequest } from './useStudioOpenRequest';

/** The style mix holds this many slots (`MAX_SELECTED_STYLE_SLOTS` in StylesBrowser). */
const MAX_STYLE_MIX_SLOTS = 5;

interface ExtensionOpenRequestsOptions {
  isModalOpen: boolean;
  openModal: (image: GeneratedImageWithConfig) => void;
  addToast: ToastUiActionsValue['addToast'];
  setGenerationConfig: React.Dispatch<React.SetStateAction<ImageGenerationConfig>>;
  generationConfigRef: React.RefObject<ImageGenerationConfig>;
  maxAttachments: number;
  openCreate: () => void;
  openStyles?: () => void;
  /** Settings' default style intensity, the strength a new style slot starts with. */
  defaultStyleIntensity?: number;
}

/**
 * The shell's side of extension open requests: results open in the Library viewer,
 * and "Open in Create" replaces the Create draft. Returns the images the viewer browses instead of
 * the Library's workspace, until the viewer closes; null otherwise.
 */
export function useExtensionOpenRequests({
  isModalOpen,
  openModal,
  addToast,
  setGenerationConfig,
  generationConfigRef,
  maxAttachments,
  openCreate,
  openStyles,
  defaultStyleIntensity = DEFAULT_SELECTED_STYLE_STRENGTH,
}: ExtensionOpenRequestsOptions): GeneratedImageWithConfig[] | null {
  const [requestedImages, setRequestedImages] = useState<GeneratedImageWithConfig[] | null>(null);
  const imageRequest = useRef(0);
  useStudioOpenRequest('image', ({ imageId, imageIds = [imageId] }) => {
    const request = ++imageRequest.current;
    void Promise.allSettled(imageIds.map((id) => getCatalogImageDetail(id))).then((results) => {
      if (request !== imageRequest.current) return;
      const images = results.flatMap((result) =>
        result.status === 'fulfilled' ? [materializeCatalogEntryImageWithConfig(result.value)] : [],
      );
      const active = images.find((image) => image.id === imageId);
      if (!active) {
        addToast(t('extensions.open.imageMissing'), 'warning');
        return;
      }
      setRequestedImages(images);
      openModal(active);
    });
  });
  const wasModalOpen = useRef(false);
  useEffect(() => {
    if (wasModalOpen.current && !isModalOpen) setRequestedImages(null);
    wasModalOpen.current = isModalOpen;
  }, [isModalOpen]);

  useStudioOpenRequest('styles', ({ query }) => {
    if (query) {
      window.dispatchEvent(new CustomEvent('cozy:styles-search-request', { detail: query }));
    }
    openStyles?.();
  });

  const createQueue = useRef<Promise<void>>(Promise.resolve());
  const applyCreateRequest = async ({
    prompt,
    referenceIds,
    referenceUrls,
    mode = 'replace',
  }: {
    prompt: string;
    referenceIds: readonly string[];
    referenceUrls: readonly string[];
    mode?: 'replace' | 'append';
  }) => {
    const results = await Promise.allSettled(referenceIds.map((id) => getCatalogImageDetail(id)));
    const fromCatalog = results.flatMap((result) =>
      result.status === 'fulfilled'
        ? [
            buildGeneratedImageContextAttachment(
              materializeCatalogEntryImageWithConfig(result.value),
            ),
          ]
        : [],
    );
    const fromLibrary = referenceUrls.map((url, index) => ({
      id: `extension-ref-${Date.now()}-${index}`,
      name: 'Reference',
      dataUrl: toStudioAssetUrl(url),
      sourceUrl: toStudioAssetUrl(url),
      strength: 1,
    }));
    const incomingAttachments = [...fromLibrary, ...fromCatalog];
    flushSync(() => {
      setGenerationConfig((current) => {
        const nextPrompt =
          mode === 'append' && current.prompt?.trim() && prompt.trim()
            ? `${current.prompt.trim()}, ${prompt.trim()}`
            : prompt || current.prompt || '';
        const nextAttachments =
          mode === 'append'
            ? [
                ...current.attachments,
                ...incomingAttachments.filter(
                  (inc) => !current.attachments.some((ext) => ext.dataUrl === inc.dataUrl),
                ),
              ].slice(0, maxAttachments)
            : incomingAttachments.slice(0, maxAttachments);
        return {
          ...current,
          prompt: nextPrompt,
          attachments: nextAttachments,
        };
      });
    });
    openCreate();
  };
  useStudioOpenRequest('create', (request) => {
    const run = createQueue.current.then(() => applyCreateRequest(request));
    createQueue.current = run.then(
      () => undefined,
      () => undefined,
    );
  });

  // One installed preset joins Create's style mix through the composer's own draft, the
  // way picking it in Styles does. Requests fired in one turn are one batch: the capacity
  // check and the toast read the same committed mix instead of N copies of the stale one.
  const styleBatch = useRef<{ packId: string; presetId: string }[]>([]);
  const styleBatchQueued = useRef(false);
  const styleQueue = useRef<Promise<void>>(Promise.resolve());
  const applyStyleBatch = async (requests: { packId: string; presetId: string }[]) => {
    const packIds = [...new Set(requests.map((request) => request.packId))];
    type LoadedPack = {
      pack: Awaited<ReturnType<typeof loadStyleRuntimePack>>;
      failed: boolean;
    };
    const packs = new Map<string, LoadedPack>(
      await Promise.all(
        packIds.map(async (packId): Promise<[string, LoadedPack]> => {
          try {
            return [packId, { pack: await loadStyleRuntimePack(packId), failed: false }];
          } catch {
            return [packId, { pack: null, failed: true }];
          }
        }),
      ),
    );
    const candidates: {
      packId: string;
      packName: string;
      preset: NonNullable<Awaited<ReturnType<typeof loadStyleRuntimePack>>>['presets'][number];
    }[] = [];
    let missing = 0;
    let failed = 0;
    for (const request of requests) {
      const loaded = packs.get(request.packId);
      if (loaded?.failed) {
        failed++;
        continue;
      }
      const preset = loaded?.pack?.presets.find((entry) => entry.id === request.presetId);
      if (!loaded?.pack || !preset) {
        missing++;
        continue;
      }
      candidates.push({ packId: loaded.pack.id, packName: loaded.pack.name, preset });
    }

    flushSync(() => {
      setGenerationConfig((current) => {
        const slots = readSelectedStyleDraft(current.recipeParams);
        const nextSlots = [...slots];
        let changed = false;
        for (const candidate of candidates) {
          if (nextSlots.some((slot) => slot.preset.id === candidate.preset.id)) continue;
          if (nextSlots.length >= MAX_STYLE_MIX_SLOTS) continue;
          nextSlots.push(
            createSelectedStyleSlot(
              candidate.preset,
              candidate.packId,
              candidate.packName,
              defaultStyleIntensity,
            ),
          );
          changed = true;
        }
        if (!changed) return current;
        const params = current.recipeParams ?? {};
        return projectStyleCompositionDraft({
          ...current,
          recipeId: 'styles',
          recipeParams: {
            ...(params.intentionalMode ? { intentionalMode: params.intentionalMode } : {}),
            ...(params.styleReferenceMode ? { styleReferenceMode: params.styleReferenceMode } : {}),
            selectedStyleDraft: nextSlots,
          },
        });
      });
    });
    const committedSlots = readSelectedStyleDraft(generationConfigRef.current?.recipeParams);
    const satisfied = candidates.filter((candidate) =>
      committedSlots.some((slot) => slot.preset.id === candidate.preset.id),
    );
    const overflow = candidates.length > satisfied.length;

    for (let index = 0; index < missing; index++)
      addToast(t('extensions.open.style.gone'), 'warning');
    for (let index = 0; index < failed; index++)
      addToast(t('extensions.open.style.failed'), 'error');
    for (const { preset } of satisfied)
      addToast(
        t('extensions.open.style.added', { name: preset.displayName || preset.name }),
        'success',
      );
    if (overflow)
      addToast(t('extensions.open.style.full', { max: MAX_STYLE_MIX_SLOTS }), 'warning');
    if (satisfied.length) openCreate();
  };
  useStudioOpenRequest('style', (request) => {
    styleBatch.current.push(request);
    if (styleBatchQueued.current) return;
    styleBatchQueued.current = true;
    queueMicrotask(() => {
      styleBatchQueued.current = false;
      const requests = styleBatch.current.splice(0);
      if (!requests.length) return;
      const run = styleQueue.current.then(() => applyStyleBatch(requests));
      styleQueue.current = run.then(
        () => undefined,
        () => undefined,
      );
    });
  });

  return requestedImages;
}

/**
 * Requests that open Create with saved settings, through the shell's "Load settings". An extension
 * variation is the original image's settings (style, size, recipe and its own references) with only
 * the prompt swapped; a job is what it asked for, so the user can change it and send it again.
 */
export function useSavedSettingsRequests(
  loadSettings: (
    config: ImageGenerationConfig,
    options?: { restoreOriginalReferences?: boolean },
  ) => Promise<boolean>,
  addToast: ToastUiActionsValue['addToast'],
  workspaceId: string,
) {
  const newest = useRef(0);
  const workspace = useLatestRef(workspaceId);
  const load = (
    settings: Promise<{ config: ImageGenerationConfig; assets: unknown }>,
    missing: () => string,
  ) => {
    const request = ++newest.current;
    const current = () => request === newest.current && workspace.current === workspaceId;
    void settings.then(
      async ({ config, assets }) => {
        if (!current()) return;
        const input = Array.isArray(assets) && assets[0];
        if (isRecord(input) && typeof input.sourceCatalogId === 'string') {
          // Activity and variations start from the local job, without an embedded recipe.
          // Never put its processed input or private guide in the shared reference list.
          const [image, extensions] = await Promise.all([
            getCatalogImageDetail(input.sourceCatalogId).catch(() => null),
            currentCodeExtensions().catch(() => []),
          ]);
          if (!current()) return;
          const original = liveEditSource(image, workspaceId);
          const source =
            original &&
            buildGeneratedImageContextAttachment(materializeCatalogEntryImage(original));
          const owner = findExtensionWorkflow(extensions, config.recipeId);
          const extra = Array.isArray(assets) && assets[1];
          const editor =
            owner?.workflow.sourcePixels && owner.extension.id === input.sourceExtensionId
              ? owner
              : null;
          const paired =
            !extra ||
            (source &&
              editor &&
              isRecord(extra) &&
              extra.role === 'reference' &&
              typeof extra.sourceUrl === 'string' &&
              pairJobGuide(source, extra.sourceUrl, editor));
          const needsEditor = !!input.sourceExtensionId;
          if (!source || (needsEditor && !editor) || !paired) {
            const label = !source
              ? 'extensions.run.input'
              : extra?.role === 'mask'
                ? 'extensions.run.mask'
                : 'extensions.run.guide';
            addToast(
              !needsEditor || editor
                ? t('imageRecipe.unmatchedReferences', { details: t(label) })
                : t('extensions.view.workflowPaused'),
              'warning',
              12000,
              {
                label: t('imageRecipe.settingsOnly'),
                run: async () => {
                  if (current()) await loadSettings({ ...config, attachments: [] });
                },
              },
            );
            return;
          }
          config = { ...config, attachments: [source] };
        }
        void loadSettings(config, { restoreOriginalReferences: config.attachments.length > 0 });
      },
      () => {
        if (current()) addToast(missing(), 'warning');
      },
    );
  };
  useStudioOpenRequest('variation', ({ sourceImageId, prompt }) =>
    load(
      getCatalogImageDetail(sourceImageId).then((detail) => ({
        config: { ...materializeCatalogEntryImageWithConfig(detail).config, prompt },
        assets: detail.jobId && detail.generationConfig?.attachments,
      })),
      () => t('extensions.open.imageMissing'),
    ),
  );
  useStudioOpenRequest('job', ({ jobId }) =>
    load(
      getStudioJobDetail(jobId).then(({ job }) => ({
        config: buildGenerationConfigFromJob(job),
        assets: job.sourceSpec?.assets,
      })),
      () => t('activity.editMissing'),
    ),
  );
}
