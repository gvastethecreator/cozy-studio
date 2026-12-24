import { forwardRef } from 'react';

import { CozyEmblem } from '../CozyMascot';

/** Where the pack tears, in percent of its height, and the line that the tear follows. */
const TEAR = 14;
const EDGE = Array.from({ length: 33 }, (_, index) => {
  const wave = Math.sin(index * 2.4) + Math.sin(index * 5.3) * 0.7;
  return [index * 3.125, TEAR + wave * 0.42] as const;
});
const points = (list: readonly (readonly [number, number])[]) =>
  list.map(([x, y]) => `${x}% ${y.toFixed(2)}%`).join(', ');
const TOP = `polygon(0% 0%, 100% 0%, ${points([...EDGE].reverse())})`;
const BODY = `polygon(${points(EDGE.map(([x, y]) => [x, y - 0.5] as const))}, 100% 100%, 0% 100%)`;
const PAPER = `polygon(${points(EDGE.map(([x, y]) => [x, y - 0.6] as const))}, ${points(EDGE.map(([x, y]) => [x, y + 0.7] as const).reverse())})`;
/** The strip bends in slices, each one as steep as the curve is there. */
const SLICES = 12;
const LIFT = 0.15;
/** Where the tear lets go of a shred of foil, from 0 to 1. */
export const SHREDS = [0.12, 0.3, 0.46, 0.61, 0.79, 0.94] as const;

/** Tears the pack from the left up to `tear`, from 0 (sealed) to 1 (open). */
export function tearGiftPack(pack: HTMLElement, tear: number) {
  const { offsetWidth: width, offsetHeight: height } = pack;
  const lift = (x: number) => LIFT * height * Math.max(0, tear - x) ** 1.7;
  pack.querySelectorAll<HTMLElement>('.gift-pack-slice').forEach((slice, index) => {
    const from = lift(index / SLICES);
    const slope = (from - lift((index + 1) / SLICES)) / (width / SLICES);
    slice.style.transform = tear
      ? `translateY(${-from}px) skewY(${Math.atan(slope).toFixed(4)}rad)`
      : '';
  });
  // The paper edge appears up to the tear: a window that moves, over paper that stays.
  const hidden = (1 - tear) * 100;
  const move = (name: string, transform: string) => {
    const part = pack.querySelector<HTMLElement>(`.gift-pack-${name}`);
    if (part) part.style.transform = transform;
    return part;
  };
  move('torn', `translateX(${-hidden}%)`);
  move('paper', `translateX(${hidden}%)`);
  const light = move('light', `scaleX(${tear})`);
  if (light) light.style.opacity = String(Math.min(1, tear * 2.5));
}

interface PrintProps {
  /** Null until the pack is on this computer: then it is a plain wrapper. */
  title: string | null;
  picture: string | null;
  note: string | null;
}

function Print({ title, picture, note, top }: PrintProps & { top?: boolean }) {
  return (
    <span className="gift-pack-print" data-plain={picture ? undefined : ''}>
      {picture ? (
        <img src={picture} alt="" draggable={false} className="gift-pack-picture" />
      ) : null}
      <span className="gift-pack-band" data-place="top">
        {picture ? <img src={picture} alt="" draggable={false} /> : null}
        <span>{note}</span>
      </span>
      {/* The strip that tears off never shows the lower half. */}
      {top ? null : (
        <span className="gift-pack-band" data-place="bottom">
          {picture ? <img src={picture} alt="" draggable={false} /> : null}
          <span>{title}</span>
        </span>
      )}
      <span className="gift-pack-crimp" data-place="top" />
      {top ? null : <span className="gift-pack-crimp" data-place="bottom" />}
      <span className="gift-pack-gloss" />
    </span>
  );
}

/**
 * The sealed pack, drawn with CSS. A plain wrapper covers the print until `developGift` uncovers it;
 * `tearGiftPack` opens the pack. The ref is the element that travels; the pack inside it leans.
 */
export const GiftPack = forwardRef<HTMLDivElement, PrintProps>(function GiftPack(props, ref) {
  return (
    <div ref={ref} className="gift-flight" aria-hidden="true">
      <div className="gift-pack-shadow" />
      <div className="gift-pack">
        <div className="gift-pack-light" />
        <div className="gift-pack-body">
          <div className="gift-pack-part" style={{ clipPath: BODY }}>
            <Print {...props} />
          </div>
          <div className="gift-pack-torn">
            <div className="gift-pack-paper">
              <div className="gift-pack-part" style={{ clipPath: PAPER }} />
            </div>
          </div>
        </div>
        <div className="gift-pack-strip">
          {Array.from({ length: SLICES }, (_, index) => (
            <div
              key={index}
              className="gift-pack-slice"
              style={{
                // The slices overlap a little, so no line shows between them.
                clipPath: `inset(-1% ${100 - ((index + 1) / SLICES) * 100 - 1.5}% 80% ${(index / SLICES) * 100}%)`,
                transformOrigin: `${(index / SLICES) * 100}% 0`,
              }}
            >
              <div className="gift-pack-part" style={{ clipPath: TOP }}>
                <Print {...props} top />
              </div>
            </div>
          ))}
        </div>
        <div className="gift-pack-cover">
          <div className="gift-pack-plain">
            <Print title={null} picture={null} note={null} />
          </div>
        </div>
        <div className="gift-pack-frame">
          <div className="gift-pack-sweep" />
          <div className="gift-pack-sheen" />
        </div>
        {/* Cozy closes every pack: large on a plain wrapper, a seal beside the title of a print. */}
        <span className="gift-pack-seal">
          <CozyEmblem />
        </span>
        <div className="gift-pack-hint" />
        {SHREDS.map((at) => (
          <span key={at} className="gift-pack-shred" style={{ left: `${at * 100}%` }} />
        ))}
      </div>
    </div>
  );
});
