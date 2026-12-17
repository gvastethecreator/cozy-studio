import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isPictureDecoded, isPictureLoaded, resolveViewerThumbnail } from '../lib/viewerPictures';
import { resolveStudioCarouselDisplaySrc } from '../lib/studioCarouselImage';
import type { GeneratedImageWithConfig } from '../types';

/** After this wait the viewer shows the new image as loading instead of the old picture. */
const KEEP_PREVIOUS_MS = 400;
/** Steps closer together than this are a run: only the image where it stops loads its original. */
const RUN_MS = 160;

/**
 * The image that the viewer shows. The picture and its metadata change together, so the previous
 * image stays until the new one has something to paint.
 */
export function useViewerPresentation(requested: GeneratedImageWithConfig | null, scope?: string) {
  const [shown, setShown] = useState({ image: requested, scope });
  const isShown = shown.image?.id === requested?.id && shown.scope === scope;

  useLayoutEffect(() => {
    if (isShown) return;
    const show = () => setShown({ image: requested, scope });
    const original =
      requested && resolveStudioCarouselDisplaySrc({ image: requested, isComparing: false });
    const first = requested && (resolveViewerThumbnail(requested) ?? original);
    if (
      !first ||
      !shown.image ||
      shown.scope !== scope ||
      isPictureDecoded(original ?? undefined) ||
      isPictureLoaded(first)
    ) {
      show();
      return;
    }
    const picture = new Image();
    picture.onload = show;
    picture.onerror = show;
    picture.src = first;
    const timer = window.setTimeout(show, KEEP_PREVIOUS_MS);
    return () => {
      picture.onload = null;
      picture.onerror = null;
      window.clearTimeout(timer);
    };
  }, [isShown, requested, scope, shown]);

  // The same image keeps its newest data, such as a favorite or its loaded details.
  return { image: isShown ? requested : shown.image, pending: !isShown };
}

/** False while a run of quick steps passes over this image. */
export function useSettledImage(imageId: string) {
  const [settledId, setSettledId] = useState(imageId);
  const lastStep = useRef(-Infinity);
  useEffect(() => {
    const now = performance.now();
    const inRun = now - lastStep.current < RUN_MS;
    lastStep.current = now;
    if (!inRun) {
      setSettledId(imageId);
      return;
    }
    const timer = window.setTimeout(() => setSettledId(imageId), RUN_MS);
    return () => window.clearTimeout(timer);
  }, [imageId]);
  return settledId === imageId;
}
