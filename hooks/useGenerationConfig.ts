import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useLatestRef } from './useLatestRef';
import type {
  ImageGenerationConfig,
  Attachment,
  GeneratedImageWithConfig,
  AspectRatio,
} from '../types';
import { DEFAULT_GENERATION_CONFIG } from '../constants';
import { useScopedGenerationDraft } from './useScopedGenerationDraft';
import { normalizeImageGenRatio } from '../utils/imageGenSizing';
import { CODEX_HTTP_MAX_INPUT_IMAGES } from '../packages/shared/src/codexExecutionContract';
import { formatErrorMessage } from '../utils/runtimeLogger';
import { resolveStudioApiBase } from '../services/studioRuntime';
import {
  normalizeCodexReasoningEffort,
  normalizeCodexSpeed,
  pickPreferredCodexModel,
} from '../lib/codexExecution';
import { createReferenceHandoff } from '../services/studio-api/jobs';
import { getCodexModelCatalog } from '../services/studio-api/codex';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import type { CodexModel, CodexModelCatalogResponse } from '../packages/shared/src';
import {
  filterPersistableInlineAttachments,
  isInlineImageDataUrl,
} from '../lib/browserPersistenceBudget';
import { createContextImageDataUrl } from '../utils/imageUtils';
import { resolveWorkflowAlias, type RecipeAliasId } from '../lib/recipeAliases';
import { exportToJson, readAsDataUrl } from '../utils/fileUtils';
import { t } from '../lib/i18n';

interface UseGenerationConfigProps {
  scopeKey?: string;
  /** Workspace whose Library files each saved reference as an Input. */
  workspaceId?: string;
  recipeAliasId?: RecipeAliasId | null;
  log: (message: string) => void;
  /** Warns about replaced models and skipped references. */
  notify?: (message: string) => void;
}

interface CodexModelCatalogState {
  catalog: CodexModelCatalogResponse | null;
  isLoading: boolean;
  error: string | null;
}

const LEGACY_DEFAULT_CODEX_EXECUTION_MODEL = 'gpt-5.4-mini';

/** The save-failure sentence adds its own period after the error, so a server error that already
 * ends with one must not carry it into the join. */
function formatReferenceSaveFailure(failure: unknown): string {
  return t('reference.saveFailed', {
    error: formatErrorMessage(failure).replace(/\.+$/u, ''),
  });
}

export function buildGeneratedImageContextAttachment(
  image: Pick<
    GeneratedImageWithConfig,
    'id' | 'src' | 'localPath' | 'sourceUrl' | 'width' | 'height'
  >,
  now = Date.now,
): Attachment {
  const isAbsoluteOrData = image.src.startsWith('data:') || /^https?:\/\//i.test(image.src);
  const dataUrl = isAbsoluteOrData ? image.src : `${resolveStudioApiBase()}${image.src}`;
  const localPath = image.localPath?.trim() || undefined;
  return {
    id: `gen-${image.id}-${now()}`,
    catalogImageId: image.id,
    name: 'Generated Image',
    dataUrl,
    localPath,
    sourceUrl: image.sourceUrl?.trim() || dataUrl,
    strength: 0.5,
    ...(image.width && image.height ? { width: image.width, height: image.height } : {}),
  };
}
const LEGACY_DEFAULT_CODEX_EXECUTION_REASONING_EFFORT = 'low';

// Walk chunk boundaries so trailing data is harmless and an IEND inside image data doesn't count.
function hasPngEnd(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  let offset = 8; // PNG signature
  while (offset + 12 <= view.byteLength) {
    const length = view.getUint32(offset);
    if (view.getUint32(offset + 4) === 0x49454e44) return length === 0; // IEND
    offset += 12 + length;
  }
  return false;
}

function toWebpAttachmentName(name: string) {
  const trimmed = name.trim() || 'reference';
  const withoutExt = trimmed.replace(/\.[a-z0-9]+$/i, '');
  return `${withoutExt || 'reference'}.webp`;
}

export function prepareGenerationConfigForPersist(
  config: ImageGenerationConfig,
): ImageGenerationConfig {
  return {
    ...config,
    // A blob: URL dies with the session, so it never persists. Everything else persists even
    // while isProcessing — a retry of a failed save must not drop the reference — but the flag
    // itself does not: nothing would clear it after a reload, leaving the slot stuck "uploading".
    attachments: filterPersistableInlineAttachments(
      config.attachments
        .filter((attachment) => !attachment.dataUrl.startsWith('blob:'))
        .map(({ isProcessing: _, ...attachment }) => attachment),
    ),
  };
}

/**
 * A config that still holds a built-in default (today's or the old one) follows the account's
 * default model, so Studio never pins a model the account does not offer or cannot use.
 */
function isUntouchedCodexDefault(config: ImageGenerationConfig) {
  if (config.executionSpeed !== DEFAULT_GENERATION_CONFIG.executionSpeed) return false;
  return (
    (config.executionModel === LEGACY_DEFAULT_CODEX_EXECUTION_MODEL &&
      config.executionReasoningEffort === LEGACY_DEFAULT_CODEX_EXECUTION_REASONING_EFFORT) ||
    (config.executionModel === DEFAULT_GENERATION_CONFIG.executionModel &&
      config.executionReasoningEffort === DEFAULT_GENERATION_CONFIG.executionReasoningEffort)
  );
}

/** The notice for a saved model the account catalog no longer lists, or null. */
export function describeReplacedCodexModel(
  config: ImageGenerationConfig,
  catalog: CodexModelCatalogResponse,
) {
  const models = catalog.models ?? [];
  if (catalog.source === 'fallback' || models.length === 0 || isUntouchedCodexDefault(config))
    return null;
  if (!config.executionModel || models.some((model) => model.id === config.executionModel))
    return null;
  const replacement = pickPreferredCodexModel(models, null);
  if (!replacement) return null;
  const label = models.find((model) => model.id === replacement)?.displayName ?? replacement;
  return `The Codex model ${config.executionModel} is no longer available for this account. Studio switched to ${label}.`;
}

export function normalizeGenerationConfigForCodexModels(
  config: ImageGenerationConfig,
  codexModels: CodexModel[],
): ImageGenerationConfig {
  if (codexModels.length === 0) return config;

  const shouldUpgradeLegacyDefault = isUntouchedCodexDefault(config);
  const preferredId = pickPreferredCodexModel(
    codexModels,
    shouldUpgradeLegacyDefault ? null : config.executionModel,
  );
  const selectedModel =
    codexModels.find(
      (model) => model.id === (shouldUpgradeLegacyDefault ? preferredId : config.executionModel),
    ) ??
    codexModels.find((model) => model.id === preferredId) ??
    null;

  let next = config;

  if (shouldUpgradeLegacyDefault) {
    next = {
      ...next,
      executionModel: preferredId ?? DEFAULT_GENERATION_CONFIG.executionModel,
      executionReasoningEffort: DEFAULT_GENERATION_CONFIG.executionReasoningEffort,
      executionSpeed: DEFAULT_GENERATION_CONFIG.executionSpeed,
    };
  } else if (preferredId && preferredId !== config.executionModel) {
    next = { ...next, executionModel: preferredId };
  }

  const normalizedReasoning = normalizeCodexReasoningEffort(
    selectedModel,
    next.executionReasoningEffort,
  );
  if (normalizedReasoning !== next.executionReasoningEffort) {
    next = { ...next, executionReasoningEffort: normalizedReasoning };
  }

  const normalizedSpeed = normalizeCodexSpeed(selectedModel, next.executionSpeed);
  if (normalizedSpeed !== next.executionSpeed) {
    next = { ...next, executionSpeed: normalizedSpeed };
  }

  return next;
}

export const useGenerationConfig = ({
  log,
  scopeKey = 'default:studio',
  workspaceId,
  recipeAliasId,
  notify,
}: UseGenerationConfigProps) => {
  const [generationConfig, setGenerationConfig, setRecipeDraft, isDraftReady, draftPersistence] =
    useScopedGenerationDraft(
      scopeKey,
      prepareGenerationConfigForPersist,
      resolveWorkflowAlias(recipeAliasId)?.view,
      notify,
    );
  const [codexModelCatalogState, setCodexModelCatalogState] = useState<CodexModelCatalogState>({
    catalog: null,
    isLoading: true,
    error: null,
  });

  const logRef = useLatestRef(log);
  const notifyRef = useLatestRef(notify);
  const generationConfigRef = useLatestRef(generationConfig);
  const uploadPreviews = useRef(new Map<string, string>());
  const uploadScopes = useRef(new Map<string, string>());
  const [referenceSaveFailures, setReferenceSaveFailures] = useState<Record<string, string>>({});
  const referencePersistenceErrors = useMemo(
    () =>
      Object.fromEntries(
        generationConfig.attachments
          .filter(
            (attachment) =>
              isInlineImageDataUrl(attachment.dataUrl) &&
              !attachment.localPath &&
              !attachment.sourceUrl,
          )
          .map((attachment) => [
            attachment.id,
            referenceSaveFailures[attachment.id] ?? t('genConfig.refOnlyHere'),
          ]),
      ),
    [generationConfig.attachments, referenceSaveFailures],
  );
  const downloadDraftCopy = useCallback(
    (prompt = generationConfig.prompt) => {
      exportToJson(
        { ...generationConfig, prompt },
        `cozy-draft-${scopeKey.replaceAll(':', '-')}.json`,
      );
    },
    [generationConfig, scopeKey],
  );

  const persistReference = useCallback(
    async (attachment: Attachment): Promise<Attachment> => {
      const handoff = await createReferenceHandoff({
        references: [
          { name: attachment.name, dataUrl: attachment.dataUrl, strength: attachment.strength },
        ],
        ...(workspaceId && { workspaceId }),
      });
      const reference = handoff.references[0];
      if (!reference) throw new Error(t('reference.noSaved'));
      const sourceUrl = toStudioAssetUrl(reference.publicUrl);
      return {
        ...attachment,
        dataUrl: sourceUrl,
        sourceUrl,
        localPath: reference.localPath,
        catalogImageId: reference.catalogImageId,
        ...(reference.width && reference.height
          ? { width: reference.width, height: reference.height }
          : {}),
      };
    },
    [workspaceId],
  );

  const retryReferencePersistence = useCallback(
    async (id: string) => {
      const attachment = generationConfig.attachments.find((item) => item.id === id);
      if (!attachment || !isInlineImageDataUrl(attachment.dataUrl)) return;
      setGenerationConfig((current) => ({
        ...current,
        attachments: current.attachments.map((item) =>
          item.id === id ? { ...item, isProcessing: true } : item,
        ),
      }));
      try {
        const saved = await persistReference(attachment);
        setGenerationConfig((current) => ({
          ...current,
          attachments: current.attachments.map((item) =>
            item.id === id
              ? {
                  ...item,
                  dataUrl: saved.dataUrl,
                  sourceUrl: saved.sourceUrl,
                  localPath: saved.localPath,
                  catalogImageId: saved.catalogImageId,
                  isProcessing: false,
                }
              : item,
          ),
        }));
        setReferenceSaveFailures((current) => {
          const next = { ...current };
          delete next[id];
          return next;
        });
      } catch (failure) {
        setGenerationConfig((current) => ({
          ...current,
          attachments: current.attachments.map((item) =>
            item.id === id ? { ...item, isProcessing: false } : item,
          ),
        }));
        setReferenceSaveFailures((current) => ({
          ...current,
          [id]: formatReferenceSaveFailure(failure),
        }));
      }
    },
    [generationConfig.attachments, persistReference, setGenerationConfig],
  );

  useEffect(() => {
    // References are shared across the workflows of one workspace, so an upload belongs to the
    // workspace part of its scope. Matching the exact scope skipped cleanup after a view switch,
    // leaking the blob URL and letting the late upload write resurrect a removed reference.
    const workspace = scopeKey.slice(0, scopeKey.lastIndexOf(':')) || scopeKey;
    for (const [id, url] of uploadPreviews.current) {
      const uploadScope = uploadScopes.current.get(id) ?? '';
      const uploadWorkspace = uploadScope.slice(0, uploadScope.lastIndexOf(':')) || uploadScope;
      if (uploadWorkspace !== workspace) continue;
      if (
        !generationConfig.attachments.some(
          (attachment) => attachment.id === id && attachment.dataUrl === url,
        )
      ) {
        URL.revokeObjectURL(url);
        uploadPreviews.current.delete(id);
        uploadScopes.current.delete(id);
      }
    }
  }, [generationConfig.attachments, scopeKey]);

  useEffect(() => {
    const previews = uploadPreviews.current;
    return () => {
      for (const url of previews.values()) URL.revokeObjectURL(url);
      previews.clear();
    };
  }, []);

  // The draft can retain all supported references across provider switches.
  // Toolbar and request preparation enforce the selected provider's actual cap.
  const maxAttachments = CODEX_HTTP_MAX_INPUT_IMAGES;

  useEffect(() => {
    if (generationConfig.attachments.length > maxAttachments) {
      setGenerationConfig((prev) => ({
        ...prev,
        attachments: prev.attachments.slice(0, maxAttachments),
      }));
      logRef.current(`Context trimmed to ${maxAttachments} for current model.`);
    }
  }, [generationConfig.attachments.length, logRef, maxAttachments, setGenerationConfig]);

  useEffect(() => {
    const normalizedRatio = normalizeImageGenRatio(generationConfig.aspectRatio, true);
    if (normalizedRatio !== generationConfig.aspectRatio) {
      setGenerationConfig((prev) => ({
        ...prev,
        aspectRatio: normalizeImageGenRatio(prev.aspectRatio, true),
      }));
      logRef.current(`Aspect ratio normalized to ${normalizedRatio}.`);
    }
  }, [generationConfig.aspectRatio, logRef, setGenerationConfig]);

  useEffect(() => {
    const executionModel = generationConfig.executionModel?.trim();
    const executionReasoningEffort = generationConfig.executionReasoningEffort?.trim();
    const executionSpeed = generationConfig.executionSpeed;

    if (
      executionModel &&
      executionReasoningEffort &&
      (executionSpeed === 'standard' || executionSpeed === 'fast' || executionSpeed === 'flex')
    ) {
      return;
    }

    setGenerationConfig((prev) => ({
      ...prev,
      executionModel: executionModel || DEFAULT_GENERATION_CONFIG.executionModel,
      executionReasoningEffort:
        executionReasoningEffort || DEFAULT_GENERATION_CONFIG.executionReasoningEffort,
      executionSpeed:
        executionSpeed === 'standard' || executionSpeed === 'fast' || executionSpeed === 'flex'
          ? executionSpeed
          : DEFAULT_GENERATION_CONFIG.executionSpeed,
    }));
    logRef.current(t('genConfig.codexDefaults'));
  }, [
    generationConfig.executionModel,
    generationConfig.executionReasoningEffort,
    generationConfig.executionSpeed,
    logRef,
    setGenerationConfig,
  ]);

  // The catalog is account data, not draft data: fetch it once on mount. Depending on the
  // draft setter re-fetched /api/codex/models whenever its identity moved — when the draft
  // became ready and on every scope switch. The trade-off: a failed first read or a later
  // sign-in now needs a reload to refresh the list.
  useEffect(() => {
    let cancelled = false;

    void getCodexModelCatalog()
      .then((catalog) => {
        if (cancelled) return;
        setCodexModelCatalogState({
          catalog,
          error: catalog.error,
          isLoading: false,
        });
      })
      .catch((error) => {
        if (cancelled) return;
        setCodexModelCatalogState({
          catalog: null,
          error: error instanceof Error ? error.message : t('genConfig.codexCatalogFailed'),
          isLoading: false,
        });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Normalizing waits for the draft: before it loads there is nothing real to normalize, and an
  // early write would be overwritten by the loaded draft anyway. The notify self-limits because a
  // normalized model no longer counts as replaced.
  const codexModelCatalog = codexModelCatalogState.catalog;
  useEffect(() => {
    if (!codexModelCatalog || !isDraftReady) return;
    const replaced = describeReplacedCodexModel(generationConfigRef.current, codexModelCatalog);
    if (replaced) {
      logRef.current(replaced);
      notifyRef.current?.(replaced);
    }
    setGenerationConfig((prev) =>
      normalizeGenerationConfigForCodexModels(prev, codexModelCatalog.models ?? []),
    );
  }, [
    codexModelCatalog,
    isDraftReady,
    generationConfigRef,
    logRef,
    notifyRef,
    setGenerationConfig,
  ]);

  const updateGenerationConfig = useCallback(
    <K extends keyof ImageGenerationConfig>(key: K, value: ImageGenerationConfig[K]) => {
      setGenerationConfig((prev) => ({ ...prev, [key]: value }));
    },
    [setGenerationConfig],
  );

  const updateAttachment = useCallback(
    (id: string, newProps: Partial<Attachment>) => {
      setGenerationConfig((prev) => ({
        ...prev,
        attachments: prev.attachments.map((att) => {
          if (att.id !== id) return att;
          const next = { ...att, ...newProps };
          if (
            next.dataUrl !== att.dataUrl ||
            next.localPath !== att.localPath ||
            next.sourceUrl !== att.sourceUrl
          ) {
            delete next.catalogImageId;
          }
          return next;
        }),
      }));
    },
    [setGenerationConfig],
  );

  const processFiles = useCallback(
    async (files: File[], replaceId?: string, options?: { strength?: number; limit?: number }) => {
      const limit = Math.min(options?.limit ?? maxAttachments, maxAttachments);
      const available = replaceId
        ? 1
        : Math.max(0, limit - generationConfigRef.current.attachments.length);
      const filesToProcess = files.slice(0, available);
      if (files.length > available) {
        notifyRef.current?.(
          t('create.dropZone.skipped', {
            count: files.length - available,
            limit: replaceId ? 1 : limit,
          }),
        );
      }
      if (!filesToProcess.length) return;
      const replaced = generationConfigRef.current.attachments.find(
        (item) => item.id === replaceId && !item.isProcessing,
      );
      if (replaceId) {
        const preview = uploadPreviews.current.get(replaceId);
        if (preview) URL.revokeObjectURL(preview);
        uploadPreviews.current.delete(replaceId);
      }
      const uploads = filesToProcess.map((file) => {
        const attachment: Attachment = {
          id: crypto.randomUUID(),
          name: file.name,
          dataUrl: URL.createObjectURL(file),
          strength: options?.strength ?? 0.5,
          isProcessing: true,
        };
        uploadPreviews.current.set(attachment.id, attachment.dataUrl);
        uploadScopes.current.set(attachment.id, scopeKey);
        return { file, attachment };
      });
      setGenerationConfig((prev) => ({
        ...prev,
        attachments: replaceId
          ? prev.attachments.map((attachment) =>
              attachment.id === replaceId && uploads[0]
                ? { ...uploads[0].attachment, strength: options?.strength ?? attachment.strength }
                : attachment,
            )
          : [...prev.attachments, ...uploads.map(({ attachment }) => attachment)].slice(
              0,
              maxAttachments,
            ),
      }));

      await Promise.all(
        uploads.map(async ({ file, attachment: pendingAttachment }) => {
          try {
            const rawDataUrl = await readAsDataUrl(file);
            if (!uploadPreviews.current.has(pendingAttachment.id)) return;
            // Studio encodes the original once into the Input Store, so the same image from Create
            // and from an agent import shares one file (ADR 0022). The browser WebP is the fallback.
            let attachment: Attachment | null = isInlineImageDataUrl(rawDataUrl)
              ? await persistReference({
                  id: pendingAttachment.id,
                  name: toWebpAttachmentName(file.name),
                  dataUrl: rawDataUrl,
                  strength: pendingAttachment.strength,
                }).catch(() => null)
              : null;
            if (!uploadPreviews.current.has(pendingAttachment.id)) return;
            if (!attachment) {
              // Browsers can display part of a truncated PNG. Don't turn that
              // partial preview into a new, apparently complete WebP.
              if (
                rawDataUrl.startsWith('data:image/png;base64,iVBORw0KGgo') &&
                !hasPngEnd(await file.arrayBuffer())
              )
                throw new Error('Incomplete PNG');
              const { dataUrl, width, height } = await createContextImageDataUrl(rawDataUrl);
              if (!uploadPreviews.current.has(pendingAttachment.id)) return;
              const browserAttachment: Attachment = {
                id: pendingAttachment.id,
                name: dataUrl.startsWith('data:image/webp;')
                  ? toWebpAttachmentName(file.name)
                  : file.name,
                dataUrl,
                strength: pendingAttachment.strength,
                ...(width && height ? { width, height } : {}),
              };
              attachment = browserAttachment;
              if (isInlineImageDataUrl(dataUrl)) {
                try {
                  attachment = await persistReference(browserAttachment);
                } catch (err) {
                  setReferenceSaveFailures((current) => ({
                    ...current,
                    [browserAttachment.id]: formatReferenceSaveFailure(err),
                  }));
                  log(
                    `Reference handoff failed for "${file.name}": ${formatErrorMessage(err)}. The WebP image will remain browser-only until generation starts.`,
                  );
                }
              }
            }
            const saved = attachment;

            if (!uploadPreviews.current.has(pendingAttachment.id)) return;
            setGenerationConfig((prev) => ({
              ...prev,
              attachments: prev.attachments.map((current) =>
                current.id === saved.id
                  ? {
                      ...saved,
                      name: current.name === pendingAttachment.name ? saved.name : current.name,
                      strength: current.strength,
                    }
                  : current,
              ),
            }));
          } catch (err) {
            if (!uploadPreviews.current.has(pendingAttachment.id)) return;
            log(`Failed to read attachment "${file.name}": ${formatErrorMessage(err)}`);
            notifyRef.current?.(t('create.dropZone.unreadable', { name: file.name }));
            setGenerationConfig((prev) => ({
              ...prev,
              attachments: prev.attachments.flatMap((current) =>
                current.id !== pendingAttachment.id ? [current] : replaced ? [replaced] : [],
              ),
            }));
          }
        }),
      );
    },
    [
      log,
      maxAttachments,
      setGenerationConfig,
      scopeKey,
      persistReference,
      generationConfigRef,
      notifyRef,
    ],
  );

  const handleFileSelect = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>, limit: number) => {
      const files = event.target.files;
      if (files) {
        void processFiles(Array.from(files), undefined, { limit });
        event.target.value = '';
      }
    },
    [processFiles],
  );

  const handlePastedFiles = useCallback(
    (files: File[], replaceId?: string, options?: { strength?: number; limit?: number }) => {
      void processFiles(files, replaceId, options);
    },
    [processFiles],
  );

  const handleRemoveAttachment = useCallback(
    (id: string) => {
      setGenerationConfig((prev) => ({
        ...prev,
        attachments: prev.attachments.filter((att) => att.id !== id),
      }));
    },
    [setGenerationConfig],
  );

  const handleAddToContext = useCallback(
    (image: GeneratedImageWithConfig) => {
      setGenerationConfig((prev) => {
        const attachment = buildGeneratedImageContextAttachment(image);
        return {
          ...prev,
          attachments: [
            ...prev.attachments.filter((item) => item.id !== attachment.id),
            attachment,
          ].slice(-maxAttachments),
        };
      });
      log('Added generated image to the shared workspace references.');
    },
    [log, maxAttachments, setGenerationConfig],
  );

  const handleUseAsSource = useCallback(
    (image: GeneratedImageWithConfig) => {
      const attachment = buildGeneratedImageContextAttachment(image);
      attachment.id = `gen-${image.id}`;
      setGenerationConfig((current) => ({
        ...current,
        attachments: [
          attachment,
          ...current.attachments.filter(
            (item) => item.id !== attachment.id && item.dataUrl !== attachment.dataUrl,
          ),
        ].slice(0, maxAttachments),
      }));
      log(
        `Image set as the first source reference. Up to ${maxAttachments - 1} existing references are kept.`,
      );
    },
    [log, maxAttachments, setGenerationConfig],
  );

  return {
    generationConfig,
    setGenerationConfig,
    setRecipeDraft,
    isDraftReady,
    draftScopeKey: scopeKey,
    draftPersistenceError: draftPersistence.error,
    retryDraftPersistence: draftPersistence.retry,
    downloadDraftCopy,
    referencePersistenceErrors,
    retryReferencePersistence,
    updateGenerationConfig,
    updateAttachment,
    handleFileSelect,
    handlePastedFiles,
    handleRemoveAttachment,
    handleAddToContext,
    handleUseAsSource,
    maxAttachments,
    codexModelCatalog: codexModelCatalogState.catalog,
    isLoadingCodexModelCatalog: codexModelCatalogState.isLoading,
    codexModelCatalogError: codexModelCatalogState.error,
  };
};
