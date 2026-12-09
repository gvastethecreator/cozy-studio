import {
  fetchStylePackFile,
  isInstalledStylePack,
  stylePackFileUrl,
  stylePackHasFullCards,
  subscribeInstalledStylePacks,
} from './installedStylePacks';
import type { StylePresetImageVariant } from './stylePresetVisuals';

const styleCardThumbnails: Record<string, string> = {};
const styleCategoryImages: Record<string, string> = {};
// Thumbnail URL -> full-quality card URL, for packs with the `cards` layer installed.
const styleFullCardByThumbnail = new Map<string, string>();

const styleThumbnailCatalogListeners = new Set<() => void>();

export function subscribeStyleThumbnailCatalog(listener: () => void) {
  styleThumbnailCatalogListeners.add(listener);
  return () => {
    styleThumbnailCatalogListeners.delete(listener);
  };
}

function notifyStyleThumbnailCatalog() {
  styleThumbnailCatalogListeners.forEach((listener) => listener());
}

function isCategoryThumbnailKey(key: string) {
  return key.includes('__');
}

function rememberThumbnailProjection(projection: Record<string, string>) {
  Object.assign(styleCardThumbnails, projection);
  Object.assign(
    styleCategoryImages,
    Object.fromEntries(Object.entries(projection).filter(([key]) => isCategoryThumbnailKey(key))),
  );
}

const thumbnailPackLoads = new Map<string, Promise<Record<string, string>>>();
subscribeInstalledStylePacks(() => thumbnailPackLoads.clear());

/** Loads a pack's card and category thumbnails from its installed extension (ADR 0011). */
export function loadStyleThumbnailPack(packId: string): Promise<Record<string, string>> {
  if (!isInstalledStylePack(packId)) return Promise.resolve({});
  const cached = thumbnailPackLoads.get(packId);
  if (cached) return cached;
  const load = fetchStylePackFile<Record<string, string>>(packId, 'thumbnails').then((files) => {
    const projection = Object.fromEntries(
      Object.entries(files).map(([key, file]) => [key, stylePackFileUrl(packId, file)]),
    );
    rememberThumbnailProjection(projection);
    if (stylePackHasFullCards(packId))
      for (const [key, url] of Object.entries(projection))
        if (!isCategoryThumbnailKey(key))
          styleFullCardByThumbnail.set(url, stylePackFileUrl(packId, `cards/${key}.webp`));
    notifyStyleThumbnailCatalog();
    return projection;
  });
  thumbnailPackLoads.set(packId, load);
  load.catch(() => thumbnailPackLoads.delete(packId));
  return load;
}

export function getStyleThumbnail(key: string) {
  return styleCardThumbnails[key];
}

/** The full-quality card behind a card thumbnail, or null when the pack has no cards layer. */
export function resolveStyleFullCardUrl(thumbnailSrc: string) {
  return styleFullCardByThumbnail.get(thumbnailSrc) ?? null;
}

export function getStyleCategoryImage(key: string) {
  return styleCategoryImages[key];
}

export function getStyleThumbnailCatalog(): Readonly<Record<string, string>> {
  return styleCardThumbnails;
}

export function resolveStyleDefaultImageVariantThumbnails(
  presetId: string,
  getThumbnail: (key: string) => string | undefined = getStyleThumbnail,
) {
  const variants: StylePresetImageVariant[] = [];
  for (let index = 1; index <= 12; index += 1) {
    const key = `${presetId}-${String(index).padStart(2, '0')}`;
    const src = getThumbnail(key);
    if (src) variants.push({ src, label: `Variant ${index}` });
  }

  const grokSrc = getThumbnail(`${presetId}-grok`);
  if (grokSrc) variants.push({ src: grokSrc, label: 'Grok' });

  const previousSrc = getThumbnail(`${presetId}-previous`);
  if (previousSrc) variants.push({ src: previousSrc, label: 'Previous GPT Image' });

  return variants;
}
