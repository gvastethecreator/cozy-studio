import { forwardRef } from 'react';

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
const LIFT = 0.12;

/** Tears the pack from the left up to `tear`, from 0 (sealed) to 1 (open). */
export function tearGiftPack(pack: HTMLElement, tear: number) {
  pack.style.setProperty('--tear', String(tear));
  const { offsetWidth: width, offsetHeight: height } = pack;
  const lift = (x: number) => LIFT * height * Math.max(0, tear - x) ** 1.7;
  pack.querySelectorAll<HTMLElement>('.gift-pack-slice').forEach((slice, index) => {
    const from = lift(index / SLICES);
    const slope = (from - lift((index + 1) / SLICES)) / (width / SLICES);
    slice.style.transform = tear
      ? `translateY(${-from}px) skewY(${Math.atan(slope).toFixed(4)}rad)`
      : '';
  });
}

interface GiftPackProps {
  /** Null until the pack is on this computer: then it is a plain wrapper. */
  title: string | null;
  picture: string | null;
  note: string | null;
}

function Wrapper({ title, picture, note }: GiftPackProps) {
  return (
    <span className="gift-pack-print" data-plain={picture ? undefined : ''}>
      {picture ? (
        <img src={picture} alt="" draggable={false} className="gift-pack-picture" />
      ) : (
        <svg viewBox="0 0 10 10" className="gift-pack-mark">
          <path d="M5 0l1.4 3.6L10 5 6.4 6.4 5 10 3.6 6.4 0 5l3.6-1.4z" />
        </svg>
      )}
      <span className="gift-pack-band" data-place="top">
        {picture ? <img src={picture} alt="" draggable={false} /> : null}
        <span>{note}</span>
      </span>
      <span className="gift-pack-band" data-place="bottom">
        {picture ? <img src={picture} alt="" draggable={false} /> : null}
        <span>{title}</span>
      </span>
      <span className="gift-pack-crimp" data-place="top" />
      <span className="gift-pack-crimp" data-place="bottom" />
      <span className="gift-pack-gloss" />
    </span>
  );
}

/** The sealed pack, drawn with CSS. `tearGiftPack` opens it. */
export const GiftPack = forwardRef<HTMLDivElement, GiftPackProps>(function GiftPack(props, ref) {
  return (
    <div ref={ref} className="gift-pack" aria-hidden="true">
      <div className="gift-pack-body">
        <div className="gift-pack-part" style={{ clipPath: BODY }}>
          <Wrapper {...props} />
        </div>
        <div className="gift-pack-torn">
          <div className="gift-pack-paper" style={{ clipPath: PAPER }} />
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
              <Wrapper {...props} />
            </div>
          </div>
        ))}
      </div>
      <div className="gift-pack-hint" />
    </div>
  );
});
