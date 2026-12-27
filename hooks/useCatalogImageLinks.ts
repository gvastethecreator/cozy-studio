import { useEffect, useEffectEvent } from 'react';
import type { GeneratedImage, ImageGenerationConfig } from '../types';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import { StudioApiError } from '../services/studio-api/http';
import {
  createStudioEventStream,
  type StudioCatalogEventPayload,
} from '../services/studioEventSource';

interface CatalogLinks {
  viewer: GeneratedImage | null;
  closeViewer: () => void;
  example?: GeneratedImage;
  closeResults: () => void;
  draft: React.RefObject<ImageGenerationConfig>;
  removeReference: (id: string) => void;
}

// A refresh can put a different image under the same viewer controls. Close
// the affected viewer before replacing its list, even when other pages remain.
export function useCatalogImageLinks(links: CatalogLinks) {
  const onChange = useEffectEvent((event: StudioCatalogEventPayload) => {
    if (event.type === 'catalog.created') return;
    const batch = event.type === 'catalog.batch_changed' ? event.batch : undefined;
    const image = event.type === 'catalog.updated' ? event.image : undefined;
    const action = batch?.action ?? (image?.isDeleted ? 'archive' : 'restore');
    if (action !== 'archive' && action !== 'restore' && action !== 'purge' && action !== 'move')
      return;
    const ids = image ? [image.id] : batch?.relocatedIds;
    const affected = (item: GeneratedImage) => {
      if (ids) return ids.includes(item.id);
      const scope = batch?.scope;
      if (scope?.kind === 'workspace') return scope.workspaceId === (item.workspaceId ?? 'default');
      if (scope?.kind === 'batch') return scope.batchId === item.batchId;
      return true;
    };
    const { viewer, example } = links;
    if (
      viewer &&
      !!viewer.deletedAt === (action === 'restore' || action === 'purge') &&
      affected(viewer)
    )
      links.closeViewer();
    if (action === 'restore') return;
    if (example && affected(example)) links.closeResults();

    // A draft may reference another workspace. For compact events check
    // just those linked entries, never infer deletion from the current page.
    if (action !== 'move') checkReferences(ids);
  });

  const checkReferences = useEffectEvent((ids?: string[]) => {
    for (const attachment of links.draft.current.attachments) {
      const id = attachment.catalogImageId;
      if (!id) continue;
      if (ids) {
        if (ids.includes(id)) links.removeReference(attachment.id);
        continue;
      }
      void getCatalogImageDetail(id).then(
        (entry) => {
          if (entry.isDeleted) links.removeReference(attachment.id);
        },
        (error) => {
          if (error instanceof StudioApiError && error.status === 404)
            links.removeReference(attachment.id);
        },
      );
    }
  });

  const reconcile = useEffectEvent(() => {
    // The refreshed list may put a different image at the same position.
    if (links.viewer) links.closeViewer();
    if (links.example) links.closeResults();
    checkReferences();
  });

  useEffect(() => {
    const stream = createStudioEventStream();
    const unsubscribe = stream.onCatalogChanged((event) => onChange(event));
    const unsubscribeGap = stream.onRevisionGap?.(() => reconcile());
    return () => {
      unsubscribeGap?.();
      unsubscribe();
      stream.close();
    };
  }, []);
}
