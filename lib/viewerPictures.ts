import type { GeneratedImageWithConfig } from '../types';
import { resolveCatalogThumbnailSrcSet } from './studioCatalogImageAdapter';
import { resolveStudioCarouselDisplaySrc } from './studioCarouselImage';

/**
 * The pictures around the one on screen, loaded and decoded before the user asks for them. A
 * decoded original paints in the frame that shows it, so a step neither blurs nor flashes.
 */
interface PictureAhead {
  element: HTMLImageElement;
  /** Set once the download starts; it ends when the picture is decoded or cannot be. */
  ready?: Promise<void>;
  loaded: boolean;
  decoded: boolean;
}

/** In the order in which the user is likely to need them. */
let ahead = new Map<string, PictureAhead>();

/** Above this a decoded picture takes more than 160 MB, so only its file is loaded ahead. */
const DECODE_AHEAD_MAX_PIXELS = 40_000_000;
/** The neighbours wait for this pause, so a quick step never queues behind them. */
const NEIGHBOUR_PAUSE_MS = 150;
let neighbourTimer: ReturnType<typeof setTimeout> | undefined;

export function isPictureDecoded(src: string | undefined) {
  return Boolean(src && ahead.get(src)?.decoded);
}

/** Stops the download of a picture that nobody shows any more. */
export function cancelPictureLoad(element: HTMLImageElement) {
  if (!element.complete) element.removeAttribute('src');
}

function prepare(src: string, picture: PictureAhead) {
  const { element } = picture;
  picture.ready ??= new Promise<void>((resolve) => {
    element.onerror = () => resolve();
    element.onload = () => {
      picture.loaded = true;
      if (element.naturalWidth * element.naturalHeight > DECODE_AHEAD_MAX_PIXELS) {
        resolve();
        return;
      }
      element.decode().then(
        () => {
          picture.decoded = true;
          resolve();
        },
        () => resolve(),
      );
    };
    element.src = src;
  });
  return picture.ready;
}

/**
 * Replaces the set of pictures kept ready, the one on screen first. What is no longer in it stops
 * loading and is freed. The browser decodes one picture at a time, so the neighbours follow one
 * after the other.
 */
export function keepPicturesReady(sources: string[]) {
  const set: typeof ahead = new Map();
  for (const src of sources)
    set.set(src, ahead.get(src) ?? { element: new Image(), loaded: false, decoded: false });
  for (const [src, picture] of ahead) if (!set.has(src)) cancelPictureLoad(picture.element);
  ahead = set;
  const first = set.get(sources[0]);
  if (first) {
    first.element.fetchPriority = 'high';
    void prepare(sources[0], first);
  }
  clearTimeout(neighbourTimer);
  neighbourTimer = setTimeout(async () => {
    for (const [src, picture] of set) {
      if (set !== ahead) return;
      await prepare(src, picture);
    }
  }, NEIGHBOUR_PAUSE_MS);
}

/** The user asked for this picture: everything else that is still on its way stops. */
export function preferPicture(wanted: string) {
  clearTimeout(neighbourTimer);
  const set: typeof ahead = new Map();
  for (const [src, picture] of ahead) {
    if (src === wanted || picture.loaded) set.set(src, picture);
    else cancelPictureLoad(picture.element);
  }
  ahead = set;
}

/** The card picture of an image that is on the page now, such as its Library card. */
export function findCardPicture(imageId: string) {
  const picture = document.querySelector<HTMLImageElement>(
    `[data-catalog-image-id="${CSS.escape(imageId)}"] img`,
  );
  return picture?.complete && picture.naturalWidth ? picture : null;
}

/**
 * A small version that stands in while the original loads. The size matches the one the Library
 * already asked for, so the server makes no extra thumbnail for the viewer.
 */
export function resolveViewerThumbnail(image: GeneratedImageWithConfig) {
  const original = resolveStudioCarouselDisplaySrc({ image, isComparing: false });
  if (!image.thumbnail || image.thumbnail === original) return undefined;
  const sizes = image.sourceExists === false ? undefined : resolveCatalogThumbnailSrcSet(original);
  if (!sizes) return image.thumbnail;
  const [small, large] = sizes.split(', ').map((entry) => entry.split(' ')[0]);
  return (globalThis.devicePixelRatio || 1) > 1 ? large : small;
}

/** Whether the browser can paint this picture now, without a download. */
export function isPictureLoaded(src: string) {
  const probe = new Image();
  probe.src = src;
  return probe.complete && probe.naturalWidth > 0;
}
