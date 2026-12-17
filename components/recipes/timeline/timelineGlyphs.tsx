// Small drawings for time: where the new frame goes, how far away it is and what the light does.
import React from 'react';

const LINE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

/** The frame in use and the new one beside it, with a plus. */
export function DirectionGlyph({ direction }: { direction: 'forward' | 'backward' }) {
  const [now, next] = direction === 'forward' ? [12, 42] : [42, 12];
  return (
    <svg viewBox="0 0 78 54" className="dock-tile-glyph" aria-hidden="true">
      <rect x={now} y={15} width={24} height={24} rx={4} fill="currentColor" opacity={0.45} />
      <rect {...LINE} x={next} y={15} width={24} height={24} rx={4} strokeDasharray="4 3.5" />
      <path {...LINE} d={`M${next + 12} 22v10M${next + 7} 27h10`} />
    </svg>
  );
}

/** A slice of a clock, a day or a life. */
export function IntervalGlyph({ interval }: { interval: string }) {
  let drawing: React.ReactNode;
  switch (interval) {
    case 'Split Second':
      // The same ball, almost in the same place.
      drawing = (
        <>
          <circle cx={30} cy={27} r={9} fill="currentColor" opacity={0.2} />
          <circle cx={35} cy={27} r={9} fill="currentColor" opacity={0.35} />
          <circle cx={42} cy={27} r={9} fill="currentColor" opacity={0.9} />
        </>
      );
      break;
    case 'Seconds':
      drawing = (
        <>
          <circle {...LINE} cx={39} cy={27} r={14} opacity={0.5} />
          <path d="M39 27V13a14 14 0 0 1 9.9 4.1Z" fill="currentColor" />
        </>
      );
      break;
    case 'Minutes':
      drawing = (
        <>
          <circle {...LINE} cx={39} cy={27} r={14} opacity={0.5} />
          <path d="M39 27V13a14 14 0 1 1-12.1 21Z" fill="currentColor" />
        </>
      );
      break;
    case 'Hours':
      // Day, then night.
      drawing = (
        <>
          <circle cx={25} cy={27} r={6} fill="currentColor" />
          <path
            {...LINE}
            d="M25 15.5v-1M25 39.5v-1M13.5 27h-1M16.9 18.9l-.7-.7M16.9 35.1l-.7.7M33.1 18.9l.7-.7M33.1 35.1l.7.7"
          />
          <path d="M60 32.5A10.5 10.5 0 1 1 53 17a8.6 8.6 0 0 0 7 15.5Z" fill="currentColor" />
        </>
      );
      break;
    default:
      // A shoot, then a tree.
      drawing = (
        <>
          <path
            {...LINE}
            d="M22 40v-9M22 33c0-4 3-6 6-6 0 4-2.5 6-6 6ZM22 36c0-3-2.5-5-5-5 0 3.5 2 5 5 5Z"
          />
          <path {...LINE} d="M52 40V27" strokeWidth={3} />
          <path
            d="M52 10a8 8 0 0 1 7.5 5.3A7.5 7.5 0 0 1 58 30H46a7.5 7.5 0 0 1-1.5-14.7A8 8 0 0 1 52 10Z"
            fill="currentColor"
          />
        </>
      );
  }
  return (
    <svg viewBox="0 0 78 54" className="dock-tile-glyph" aria-hidden="true">
      {drawing}
    </svg>
  );
}

/** A light that stays, one that moves and one that flickers. */
export function LightGlyph({ mode }: { mode: string }) {
  const line = { ...LINE, strokeWidth: 1.6 };
  return (
    <svg viewBox="0 0 20 20" width={20} height={20} aria-hidden="true">
      {mode === 'Evolving' ? (
        <>
          <circle cx={7} cy={11.5} r={3} fill="currentColor" />
          <path {...line} d="M3.5 6.5A8 8 0 0 1 16 8.5M16.5 4.8v4h-4M3 16.5h14" />
        </>
      ) : mode === 'Flickering' ? (
        <path d="M11.5 1.5 4.5 11.2h4.6L8.3 18.5l7.2-9.9h-4.7Z" fill="currentColor" />
      ) : (
        <>
          <circle cx={10} cy={10} r={3.6} fill="currentColor" />
          <path
            {...line}
            d="M10 3.2V2M10 18v-1.2M3.2 10H2M18 10h-1.2M5.2 5.2l-.8-.8M15.6 15.6l-.8-.8M14.8 5.2l.8-.8M4.4 15.6l.8-.8"
          />
        </>
      )}
    </svg>
  );
}
