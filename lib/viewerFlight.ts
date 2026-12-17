import type { GeneratedImageWithConfig } from '../types';
import { imageFitScale } from './imagePanZoom';
import { prefersReducedMotion } from './motionPreference';
import { resolveStudioCarouselDisplaySrc } from './studioCarouselImage';
import { findCardPicture, keepPicturesReady } from './viewerPictures';

/** The free edge around a fitted image, so its border reads apart from the stage. */
export const VIEWER_FIT_INSET = 12;

const OPEN = { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
const CLOSE = { duration: 190, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' as const };
/** The lifted picture waits this long for its viewer, then it goes away. */
const LIFT_MAX_MS = 4000;

interface Lift {
  imageId: string;
  page: HTMLElement;
  /** When the flight started, on the page's animation clock. */
  startedAt: () => number;
}
let lift: Lift | null = null;

function dropLift(which = lift) {
  which?.page.remove();
  if (lift === which) lift = null;
}

/** True while a picture is on its way to a viewer that mounts behind it. */
export const isPictureLifted = () => lift !== null;

/** The transform that draws the picture over its card, for a layer that covers the stage. */
function toCard(layer: HTMLElement, picture: HTMLElement, imageId: string) {
  const card = findCardPicture(imageId)?.getBoundingClientRect();
  const from = layer.getBoundingClientRect();
  const to = picture.getBoundingClientRect();
  const onScreen =
    card &&
    card.width > 0 &&
    card.bottom > 0 &&
    card.right > 0 &&
    card.top < window.innerHeight &&
    card.left < window.innerWidth;
  if (!onScreen || !to.width || !to.height) return null;
  const scale = Math.max(card.width / to.width, card.height / to.height);
  const x = card.left + card.width / 2 - from.left - scale * (to.left + to.width / 2 - from.left);
  const y = card.top + card.height / 2 - from.top - scale * (to.top + to.height / 2 - from.top);
  return `translate(${x}px, ${y}px) scale(${scale})`;
}

function fly(layer: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions) {
  const viewer = layer.closest<HTMLElement>('.carousel-viewer');
  if (viewer) viewer.dataset.flying = '';
  const flight = layer.animate(frames, timing);
  flight.finished.then(
    () => delete viewer?.dataset.flying,
    () => undefined,
  );
  return flight;
}

const part = (className: string, ...children: HTMLElement[]) => {
  const element = document.createElement('div');
  element.className = className;
  element.append(...children);
  return element;
};

/**
 * Answers the click in the next frame. The card picture starts its way to the stage over an empty
 * viewer, and `open` mounts the real one behind that motion, which then takes the picture over
 * (`flyFromCard`). Without a card picture on the page the viewer opens directly.
 */
export function liftFromCard(image: GeneratedImageWithConfig, open: () => void) {
  const card = findCardPicture(image.id);
  if (
    !card ||
    typeof card.animate !== 'function' ||
    !card.getBoundingClientRect().width ||
    // A page in the background draws no frames, so it would never open.
    document.visibilityState !== 'visible'
  ) {
    open();
    return;
  }
  dropLift();
  // The original starts to load now, not when the viewer is mounted.
  keepPicturesReady([resolveStudioCarouselDisplaySrc({ image, isComparing: false })]);
  const picture = new Image();
  picture.src = card.currentSrc;
  picture.alt = '';
  picture.decoding = 'sync';
  const layer = part('viewer-flight', picture);
  const stage = part('viewer-stage', part('viewer-canvas', layer));
  // The same classes as the viewer, so its style sheet is the only place with the layout.
  const viewer = part(
    'carousel-viewer',
    part('viewer-header'),
    part(
      'viewer-body',
      part('viewer-stage-column', stage, part('viewer-filmstrip')),
      part('viewer-inspector'),
    ),
  );
  viewer.dataset.detailsOpen = 'true';
  const page = part('viewer-lift', viewer);
  page.setAttribute('aria-hidden', 'true');
  page.popover = 'manual';
  document.body.append(page);
  page.showPopover?.();

  const width = image.width || card.naturalWidth;
  const height = image.height || card.naturalHeight;
  const fit = imageFitScale(
    width,
    height,
    layer.clientWidth - VIEWER_FIT_INSET * 2,
    layer.clientHeight - VIEWER_FIT_INSET * 2,
  );
  Object.assign(picture.style, { width: `${width * fit}px`, height: `${height * fit}px` });
  const from = prefersReducedMotion() ? null : toCard(layer, picture, image.id);
  const flight = from && fly(layer, [{ transform: from }, { transform: 'none' }], OPEN);
  let firstFrame = -Infinity;
  const current: Lift = {
    imageId: image.id,
    page,
    // The browser fills in the exact start a little after the first frame.
    startedAt: () =>
      flight && typeof flight.startTime === 'number' ? flight.startTime : firstFrame,
  };
  lift = current;
  window.setTimeout(() => dropLift(current), LIFT_MAX_MS);
  // A task right after the frame: the motion is on screen before the viewer mounts.
  requestAnimationFrame((now) => {
    if (flight) firstFrame = now;
    window.setTimeout(open);
  });
}

/** Moves the picture from its card to the stage. Without a card on screen it fades in. */
export function flyFromCard(layer: HTMLElement, picture: HTMLElement, imageId: string) {
  const lifted = lift?.imageId === imageId ? lift : null;
  if (lifted) {
    // The lifted picture stays under this one until the bars around the stage have appeared.
    window.setTimeout(() => dropLift(lifted), OPEN.duration);
    const startedAt = lifted.startedAt();
    const from = startedAt + OPEN.duration > performance.now() && toCard(layer, picture, imageId);
    // Both flights share one start, so a late first frame of this one never steps back.
    if (from) fly(layer, [{ transform: from }, { transform: 'none' }], OPEN).startTime = startedAt;
    return;
  }
  if (prefersReducedMotion() || !layer.animate) return;
  const card = toCard(layer, picture, imageId);
  fly(layer, card ? [{ transform: card }, { transform: 'none' }] : [{ opacity: 0 }, {}], OPEN);
}

/** Takes the picture back to its card. The dialog unmounts when this ends. */
export function flyToCard(layer: HTMLElement, picture: HTMLElement, imageId: string) {
  dropLift();
  if (prefersReducedMotion() || !layer.animate) return;
  const card = toCard(layer, picture, imageId);
  fly(layer, card ? [{ transform: 'none' }, { transform: card }] : [{}, { opacity: 0 }], CLOSE);
}
