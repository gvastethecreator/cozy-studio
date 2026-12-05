import type { Session } from '../types';

export interface ImageOverlayLayersProps {
  session: Session;
}

/**
 * Thirds, focal points, guide lines and piece boxes over
 * the reference image, in 0–1000 coordinates. The parent box has the image's exact size, so the
 * layer can use `absolute inset-0`. A click on a box calls `useReportFocus().focusElement`.
 */
export function ImageOverlayLayers(_props: ImageOverlayLayersProps) {
  return null;
}
