import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Attachment, ImageGenerationConfig, GeneratedImageWithConfig } from '../../types';
import type { CatalogImage } from '../../packages/shared/src';
import type { WorkflowViewProps } from '../../lib/recipeModules/types';
import { RecipeWorkbenchContext } from './recipeWorkbenchContextState';
import { buildGeneratedImageContextAttachment } from '../../hooks/useGenerationConfig';
import { materializeCatalogEntryImageWithConfig } from '../../lib/studioCatalogImageAdapter';

export function focusFramePrompt() {
  document.querySelector<HTMLButtonElement>('[role="tab"][data-configure-tab]')?.click();
  requestAnimationFrame(() =>
    document.querySelector<HTMLTextAreaElement>('[aria-label="Prompt input"]')?.focus(),
  );
}

function useSequenceHistory(recipeId: string, workspaceId: string) {
  const { history } = useContext(RecipeWorkbenchContext);
  const entries = history?.entries;
  const scopeKey = JSON.stringify([workspaceId, recipeId, history?.scopeKey]);
  const hydrateDetail = history?.hydrateDetail;
  const [failedDetail, setFailedDetail] = useState<{ id: string; scopeKey?: string } | null>(null);
  // A catalog refresh resets entries to summaries. Frame details do not change, so keep them
  // and the frame indices stay known across refreshes.
  const detailCache = useMemo(() => new Map<string, CatalogImage>(), [scopeKey]);
  const timelineEntries = useMemo(
    () =>
      (entries ?? []).flatMap((entry) => {
        if (
          entry.recipeId !== recipeId ||
          (entry.workspaceId ?? 'default') !== workspaceId ||
          entry.isDeleted ||
          entry.origin !== 'generated' ||
          entry.sourceExists === false ||
          !entry.publicUrl
        )
          return [];
        if (entry.detailLevel === 'detail') {
          detailCache.set(entry.id, entry);
          return [entry];
        }
        return [detailCache.get(entry.id) ?? entry];
      }),
    [detailCache, entries, recipeId, workspaceId],
  );
  const pendingId = timelineEntries.find((entry) => entry.detailLevel !== 'detail')?.id;
  const detailFailed =
    !!pendingId && failedDetail?.id === pendingId && failedDetail.scopeKey === scopeKey;

  // Entries are a dependency because a refresh discards an in-flight detail without changing
  // pendingId; running again on the new entries keeps hydration from stalling.
  useEffect(() => {
    if (!pendingId || !hydrateDetail || detailFailed) return;
    let active = true;
    void hydrateDetail(pendingId).catch(() => {
      if (active) setFailedDetail({ id: pendingId, scopeKey });
    });
    return () => {
      active = false;
    };
  }, [detailFailed, entries, hydrateDetail, pendingId, scopeKey]);

  const images = useMemo(
    () =>
      timelineEntries
        .filter((entry) => entry.detailLevel === 'detail')
        .map(materializeCatalogEntryImageWithConfig),
    [timelineEntries],
  );

  return {
    images,
    isLoading: Boolean(history?.isLoading || pendingId),
    hasError: Boolean(history?.error || detailFailed),
    hasMore: history?.hasMore ?? false,
    loadMore: () => void history?.loadMore().catch(() => undefined),
    retry: () => {
      setFailedDetail(null);
      if (history?.error) void history.refresh().catch(() => undefined);
    },
  };
}

export type TimelineItem = {
  id: string;
  src: string;
  thumbnail: string;
  index: number;
  isOrigin: boolean;
  originalObj: GeneratedImageWithConfig | null;
};

function getSequenceIndex(imageConfig?: ImageGenerationConfig): number {
  const index = imageConfig?.recipeParams?.nextIndex;
  return typeof index === 'number' && Number.isSafeInteger(index) ? index : NaN;
}

/** The host owns hydration, reference identity and the Ref/Anchor pair for both views. */
export function useFrameSequence({
  config,
  updateConfig,
  onFileSelect,
  recipeId,
  workspaceId = 'default',
}: Pick<WorkflowViewProps, 'config' | 'updateConfig' | 'onFileSelect' | 'workspaceId'> & {
  recipeId: string;
}) {
  const frames = useSequenceHistory(recipeId, workspaceId);
  const { images } = frames;
  const activeImage = config.attachments[0];
  const [originId, setOriginId] = useState<string | null>(null);
  const sessionOrigin = useMemo(() => {
    return (
      config.attachments.find((attachment) => attachment.id === originId) ??
      config.attachments.find((attachment) => attachment.name.includes('(Anchor)')) ??
      config.attachments[0] ??
      null
    );
  }, [originId, config.attachments]);

  // The origin attachment names the sequence; only frames generated from it belong to the strip.
  const sequenceId = sessionOrigin?.id ?? null;
  const sequenceFrames = useMemo(
    () =>
      sequenceId
        ? images.filter(
            (img) =>
              img.config.recipeId === recipeId &&
              img.config.recipeParams?.sequenceId === sequenceId &&
              Number.isFinite(getSequenceIndex(img.config)),
          )
        : [],
    [images, sequenceId, recipeId],
  );

  // 1. Calculate Logical Index of Active Frame (null while its frame is not loaded yet)
  const activeFrame = useMemo(() => {
    if (!activeImage) return { index: 0, sourceFrameId: null };
    if (activeImage.id === sessionOrigin?.id) return { index: 0, sourceFrameId: sessionOrigin.id };
    const matchedGen = sequenceFrames.find((img) => img.src === activeImage.dataUrl);
    return matchedGen
      ? { index: getSequenceIndex(matchedGen.config), sourceFrameId: matchedGen.id }
      : { index: null, sourceFrameId: null };
  }, [activeImage, sequenceFrames, sessionOrigin]);
  const currentRefIndex = activeFrame.index;

  // 2. Build the Unified Timeline Strip
  const timelineItems = useMemo(() => {
    const itemsMap = new Map<string, TimelineItem>();

    sequenceFrames.forEach((img) => {
      itemsMap.set(img.src, {
        id: img.id,
        src: img.src,
        thumbnail: img.thumbnail || img.src,
        index: getSequenceIndex(img.config),
        isOrigin: false,
        originalObj: img,
      });
    });

    if (sessionOrigin) {
      if (!itemsMap.has(sessionOrigin.dataUrl)) {
        itemsMap.set(sessionOrigin.dataUrl, {
          id: sessionOrigin.id,
          src: sessionOrigin.dataUrl,
          thumbnail: sessionOrigin.dataUrl,
          index: 0,
          isOrigin: true,
          originalObj: null,
        });
      }
    }
    return Array.from(itemsMap.values()).sort((a, b) => a.index - b.index);
  }, [sequenceFrames, sessionOrigin]);

  // 3. Local File Upload Handler: the shared attachment pipeline converts and persists the file.
  // The name of the file the shared pipeline could not read.
  const [uploadError, setUploadError] = useState<string | null>(null);
  const pendingUploadRef = useRef<{ name: string; id: string | null } | null>(null);
  const handleLocalUpload = useCallback(
    (files: File[]) => {
      const file = files[0];
      if (!file) return;
      setUploadError(null);
      setOriginId(null);
      pendingUploadRef.current = { name: file.name, id: null };
      if (!activeImage) {
        onFileSelect([file], undefined, { strength: 1 });
        return;
      }
      // A new keyframe starts a new sequence: drop the Ref/Anchor pair, then replace in place.
      if (config.attachments.length > 1) updateConfig('attachments', [activeImage]);
      onFileSelect([file], activeImage.id, { strength: 1 });
    },
    [activeImage, config.attachments.length, onFileSelect, updateConfig],
  );

  useEffect(() => {
    const pending = pendingUploadRef.current;
    if (!pending) return;
    if (pending.id === null) {
      if (!activeImage?.isProcessing) return;
      pending.id = activeImage.id;
      return;
    }
    const attachment = config.attachments.find((item) => item.id === pending.id);
    if (attachment?.isProcessing) return;
    pendingUploadRef.current = null;
    // The shared pipeline drops an attachment it could not read.
    if (!attachment) setUploadError(pending.name);
  }, [activeImage, config.attachments]);

  const select = useCallback(
    (id: string) => {
      const item = timelineItems.find((frame) => frame.id === id);
      if (!item) return;
      const isSelectingOrigin = sessionOrigin && item.src === sessionOrigin.dataUrl;
      const reference = isSelectingOrigin
        ? sessionOrigin
        : item.originalObj && buildGeneratedImageContextAttachment(item.originalObj);
      if (!reference) return;

      const newAttachments: Attachment[] = [
        { ...reference, name: `Frame ${item.index} (Ref)`, strength: 1 },
      ];

      if (sessionOrigin && !isSelectingOrigin) {
        newAttachments.push({
          ...sessionOrigin,
          name: `Frame 0 (Anchor)`,
          strength: 0.3,
        });
      }

      setOriginId(sessionOrigin?.id ?? null);
      updateConfig('attachments', newAttachments);
    },
    [timelineItems, sessionOrigin, updateConfig],
  );
  return {
    frames,
    activeImage,
    sessionOrigin,
    sequenceId,
    activeFrame,
    currentRefIndex,
    timelineItems,
    uploadError,
    handleLocalUpload,
    select,
  };
}
