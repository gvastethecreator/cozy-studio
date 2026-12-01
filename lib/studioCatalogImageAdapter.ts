import type { CatalogImage } from '../packages/shared/src';
import type { GeneratedImage, GeneratedImageWithConfig } from '../types';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import { buildGenerationConfigFromCatalogImage } from '../utils/catalogImageGenerationConfig';
import { resolveCatalogEntryBatchId } from './studioCatalogView';

const GRID_THUMBNAIL_MAX_EDGE = 512;
const MODAL_PREVIEW_MAX_EDGE = 1024;

export interface MaterializeCatalogEntryImageOptions {
  batchId?: string;
  createdAt?: number;
  thumbnail?: string;
}

export function resolveCatalogEntryCreatedAt(entry: Pick<CatalogImage, 'createdAt'>) {
  return Date.parse(entry.createdAt) || Date.now();
}

export function resolveCatalogEntryThumbnailUrl(
  entry: Pick<CatalogImage, 'thumbnailUrl' | 'publicUrl'>,
  maxEdge = GRID_THUMBNAIL_MAX_EDGE,
) {
  return entry.thumbnailUrl
    ? toStudioAssetUrl(entry.thumbnailUrl)
    : toStudioAssetUrl(entry.publicUrl, { variant: 'thumb', maxEdge });
}

export function resolveCatalogEntryPreviewUrl(
  entry: Pick<CatalogImage, 'publicUrl' | 'thumbnailUrl' | 'sourceExists'>,
  maxEdge = MODAL_PREVIEW_MAX_EDGE,
) {
  if (entry.sourceExists === false && entry.thumbnailUrl) {
    return toStudioAssetUrl(entry.thumbnailUrl);
  }

  return toStudioAssetUrl(entry.publicUrl, { variant: 'thumb', maxEdge });
}

export function materializeCatalogEntryImage(
  entry: CatalogImage,
  options: MaterializeCatalogEntryImageOptions = {},
): GeneratedImage {
  const batchId = options.batchId ?? resolveCatalogEntryBatchId(entry);
  const createdAt = options.createdAt ?? resolveCatalogEntryCreatedAt(entry);
  const sourceUrl = toStudioAssetUrl(entry.publicUrl);
  const thumbnail = options.thumbnail ?? resolveCatalogEntryThumbnailUrl(entry);
  const sourceAvailable = entry.sourceExists !== false;
  const preview = resolveCatalogEntryPreviewUrl(entry);

  return {
    id: entry.id,
    providerId: entry.providerId,
    mimeType: entry.mimeType,
    src: sourceAvailable ? sourceUrl : thumbnail,
    thumbnail,
    preview: sourceAvailable ? preview : thumbnail,
    width: entry.width,
    height: entry.height,
    fileSizeBytes: entry.fileSizeBytes,
    batchId,
    createdAt,
    isFavorite: entry.isFavorite,
    tags: entry.tags,
    styleName: entry.styleName,
    localPath: entry.filePath || undefined,
    sourceUrl,
    sourceExists: entry.sourceExists,
  };
}

// Catalog entries are immutable state. Reusing the image for an unchanged entry keeps memoized
// cards from re-rendering when one entry in the page is replaced, such as by detail hydration.
const materializedEntries = new WeakMap<CatalogImage, GeneratedImageWithConfig>();

export function materializeCatalogEntryImageWithConfig(
  entry: CatalogImage,
): GeneratedImageWithConfig {
  const cached = materializedEntries.get(entry);
  if (cached) return cached;
  const image = {
    ...materializeCatalogEntryImage(entry),
    config: buildGenerationConfigFromCatalogImage(entry),
  };
  materializedEntries.set(entry, image);
  return image;
}
