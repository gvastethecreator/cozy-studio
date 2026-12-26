import { portableParameter, portablePrompt } from '../packages/shared/src/libraryArchive';
import { isRecord } from '../packages/shared/src/types';
import { buildGenerationConfigFromCatalogImage } from '../utils/catalogImageGenerationConfig';
import type { StudioCatalogView } from './studioCatalogView';
import {
  materializeCatalogEntryImage,
  resolveCatalogEntryCreatedAt,
} from './studioCatalogImageAdapter';
import type { LegacyWorkspaceSnapshot } from './studioLegacyWorkspaceSnapshotTypes';

export function buildLegacyWorkspaceSnapshotFromCatalog(
  view: StudioCatalogView,
): LegacyWorkspaceSnapshot {
  const batches: LegacyWorkspaceSnapshot = [];

  for (const [batchId, entries] of view.byBatchId) {
    const firstEntry = entries[0];
    if (!firstEntry) continue;
    const createdAt = resolveCatalogEntryCreatedAt(firstEntry);

    const config = buildGenerationConfigFromCatalogImage(firstEntry);
    const recipeParams = portableParameter(config.recipeParams);
    batches.push({
      id: batchId,
      workspaceId: firstEntry.workspaceId || 'default',
      config: {
        ...config,
        prompt: config.prompt && portablePrompt(config.prompt),
        recipeParams: isRecord(recipeParams) ? recipeParams : null,
        attachments: [],
      },
      images: entries.map((entry) => {
        const image = materializeCatalogEntryImage(entry, {
          batchId,
          createdAt: resolveCatalogEntryCreatedAt(entry),
        });
        delete image.localPath;
        delete image.importedFrom;
        return image;
      }),
      createdAt,
    });
  }

  return batches.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
}
