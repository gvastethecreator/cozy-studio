import { prefersReducedMotion, REDUCED_MOTION_EASE } from '../../lib/motionPreference';
import gsap from '../../lib/motionRuntime';

/** Every step of the opening lasts a whole number of beats, so the opening keeps one rhythm. */
export const BEAT = 0.15;

const part = (pack: HTMLElement, name: string) =>
  pack.querySelector<HTMLElement>(`.gift-pack-${name}`);
const middle = ({ left, top, width, height }: DOMRect) => ({
  x: left + width / 2,
  y: top + height / 2,
});

/** The pack grows out of the status bar, rises a little too high, and lands with its weight. */
export function arriveGift(pack: HTMLElement, from: DOMRect) {
  const place = pack.getBoundingClientRect();
  const [start, end] = [middle(from), middle(place)];
  // Almost invisible for two frames: the browser paints it for the first time while it stands still.
  return gsap
    .timeline({ delay: 0.04 })
    .from(pack, { x: start.x - end.x, duration: 3 * BEAT, ease: 'power2.out' }, 0)
    .fromTo(
      pack,
      { y: start.y - end.y },
      { y: -0.035 * place.height, duration: 2.4 * BEAT, ease: 'power3.out' },
      0,
    )
    .from(
      pack,
      { scale: from.height / place.height, rotation: 16, duration: 2.6 * BEAT, ease: 'power2.out' },
      0,
    )
    .from(pack, { opacity: 0.01, duration: 0.5 * BEAT, ease: 'none' }, 0)
    .to(pack, { y: 0, duration: 0.8 * BEAT, ease: 'power2.in' }, 2.4 * BEAT)
    .to(
      pack,
      {
        keyframes: {
          scaleX: [1, 1.014, 1],
          scaleY: [1, 0.978, 1],
          y: [0, 0.012 * place.height, 0],
          easeEach: 'sine.inOut',
        },
        duration: 1.4 * BEAT,
      },
      3.2 * BEAT,
    )
    .from(
      part(pack, 'shadow'),
      { opacity: 0, scale: 1.12, duration: BEAT, ease: 'power2.in' },
      2.2 * BEAT,
    );
}

/** The print develops upward behind a line of light, and the seal slides to its corner. */
export function developGift(pack: HTMLElement) {
  const cover = part(pack, 'cover');
  const seal = part(pack, 'seal');
  const settled = { x: 0, y: 0, scale: 1 };
  if (prefersReducedMotion())
    return gsap
      .timeline({ defaults: { duration: 0.1, ease: REDUCED_MOTION_EASE } })
      .to(cover, { autoAlpha: 0, duration: 0.2 }, 0)
      .to(seal, { opacity: 0 }, 0)
      .set(seal, settled)
      .to(seal, { opacity: 1 });
  const line = { duration: 4 * BEAT, ease: 'sine.inOut' };
  return (
    gsap
      .timeline()
      // The window of the wrapper goes up while the wrapper stays: only its lower edge moves.
      .to(cover, { yPercent: -100, ...line }, 0)
      .to(part(pack, 'plain'), { yPercent: 100, ...line }, 0)
      .fromTo(part(pack, 'sweep'), { yPercent: 200 }, { yPercent: -50, ...line }, 0)
      .fromTo(
        part(pack, 'sweep'),
        { opacity: 0 },
        { keyframes: { opacity: [0, 1, 1, 0], easeEach: 'none' }, duration: line.duration },
        0,
      )
      .set(cover, { autoAlpha: 0 })
      .to(seal, { x: 0, duration: 3.4 * BEAT, ease: 'power2.inOut' }, 0.6 * BEAT)
      .to(seal, { y: 0, duration: 3.4 * BEAT, ease: 'power3.inOut' }, 0.6 * BEAT)
      .to(seal, { scale: 0.93, duration: 3.4 * BEAT, ease: 'power2.inOut' }, 0.6 * BEAT)
      // The seal is pressed on.
      .to(seal, { scale: 1, duration: BEAT, ease: 'back.out(2.5)' }, 4 * BEAT)
  );
}

/** The pack follows the hand that pulls its strip. */
export function pullGift(pack: HTMLElement, tear: number) {
  gsap.set(pack, { x: 9 * tear, y: -3 * tear, rotation: 1.4 * tear });
}

/** A shred of foil jumps off where the tear passes, and falls. */
export function dropShred(shred: HTMLElement, index: number) {
  const side = index % 2 ? 1 : -1;
  return gsap
    .timeline()
    .set(shred, { opacity: 1 })
    .fromTo(
      shred,
      { x: 0, rotation: 40 * side },
      { x: side * (16 + index * 5), rotation: 300 * side, duration: 4 * BEAT, ease: 'power1.out' },
      0,
    )
    .fromTo(
      shred,
      { y: 0 },
      { y: -26 - (index % 3) * 9, duration: 1.4 * BEAT, ease: 'power2.out' },
      0,
    )
    .to(shred, { y: 70, duration: 2.6 * BEAT, ease: 'power2.in' }, 1.4 * BEAT)
    .to(shred, { opacity: 0, duration: BEAT }, 3 * BEAT);
}

/**
 * The strip flies off, the styles come out of the pack one by one and settle, and the empty pack
 * sinks. `pack` stays where it was while the list already has its final layout.
 */
export function fanGift(pack: HTMLElement, list: HTMLElement) {
  const cards = [...list.children] as HTMLElement[];
  const place = pack.getBoundingClientRect();
  const mouth = place.top + place.height * 0.14;
  const slots = cards.map((card) => card.getBoundingClientRect());
  const timeline = gsap
    .timeline()
    .to(
      part(pack, 'strip'),
      { x: 90, y: -120, rotation: 26, duration: 2.6 * BEAT, ease: 'power2.out' },
      0,
    )
    .to(part(pack, 'strip'), { opacity: 0, duration: 1.4 * BEAT }, 1.2 * BEAT)
    .to(
      part(pack, 'light'),
      { keyframes: { scaleY: [1, 1.5, 0.6] }, duration: 3 * BEAT, ease: 'sine.out' },
      0,
    )
    .to(part(pack, 'light'), { opacity: 0, duration: 1.6 * BEAT }, 1.4 * BEAT)
    .to(
      pack,
      { keyframes: { y: [0, 0.02 * place.height, 0], easeEach: 'sine.inOut' }, duration: 2 * BEAT },
      0,
    )
    .to(
      pack,
      { y: 0.4 * place.height, x: 0, rotation: 0, duration: 2.4 * BEAT, ease: 'power2.in' },
      2 * BEAT,
    )
    .to(pack, { autoAlpha: 0, duration: 1.4 * BEAT, ease: 'none' }, 3 * BEAT);
  cards.forEach((card, index) => {
    const slot = slots[index];
    const to = middle(slot);
    const scale = (place.width * 0.8) / slot.width;
    const height = slot.height * scale;
    const spread = cards.length > 1 ? (index / (cards.length - 1)) * 2 - 1 : 0;
    const at = index * 0.3 * BEAT;
    timeline
      .fromTo(
        card,
        { x: place.left + place.width / 2 - to.x, scale, rotation: 0 },
        { x: 0, duration: 3.6 * BEAT, ease: 'power2.inOut' },
        at + 0.4 * BEAT,
      )
      .fromTo(
        card,
        { y: mouth + height / 2 + place.height * 0.04 - to.y },
        { y: mouth - height * 0.3 - to.y, duration: 1.4 * BEAT, ease: 'power2.out' },
        at,
      )
      .to(card, { y: 0, duration: 2.6 * BEAT, ease: 'power2.inOut' }, at + 1.4 * BEAT)
      .to(card, { rotation: spread * 11, duration: 1.6 * BEAT, ease: 'sine.out' }, at)
      .to(card, { rotation: 0, duration: 2.4 * BEAT, ease: 'power2.inOut' }, at + 1.6 * BEAT)
      .to(card, { scale: 1.03, duration: 3 * BEAT, ease: 'power2.inOut' }, at + BEAT)
      .to(card, { scale: 1, duration: 1.2 * BEAT, ease: 'sine.out' }, at + 4 * BEAT);
  });
  return timeline;
}

/** Cozy jumps from its place beside the pack to the edge of the first styles, in one arc. */
export function leapCozy(cozy: HTMLElement, from: DOMRect) {
  const to = cozy.getBoundingClientRect();
  const y = from.bottom - to.bottom;
  // The celebration crouches for this long, and lands when the leap does.
  const crouch = 0.14;
  const flight = 0.46;
  return gsap
    .timeline()
    .set(cozy, { transformOrigin: '50% 100%' })
    .fromTo(
      cozy,
      { x: from.left + from.width / 2 - to.left - to.width / 2, scale: from.width / to.width },
      { x: 0, scale: 1, duration: flight, ease: 'sine.inOut' },
      crouch,
    )
    .fromTo(
      cozy,
      { y },
      { y: Math.min(0, y) - 26, duration: flight * 0.68, ease: 'power2.out' },
      crouch,
    )
    .to(cozy, { y: 0, duration: flight * 0.32, ease: 'power2.in' }, crouch + flight * 0.68);
}
