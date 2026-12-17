// How much of the character is in the frame, as a small drawing.
import React from 'react';

/** Scale and vertical place of the same figure, from head to feet to a close detail. */
const CROPS: Record<string, { scale: number; y: number }> = {
  'Full Body': { scale: 0.92, y: 0 },
  'Knee Up': { scale: 1.25, y: 2.4 },
  'Upper Body': { scale: 1.9, y: 7 },
  'Portrait (Headshot)': { scale: 3, y: 15 },
};

export function CropGlyph({ shot }: { shot: string }) {
  const crop = CROPS[shot];
  return (
    <svg viewBox="0 0 18 22" width={18} height={22} aria-hidden="true">
      <svg x={1.5} y={1.5} width={15} height={19} viewBox="-7.5 -9.5 15 19">
        {crop ? (
          <g
            transform={`translate(0 ${crop.y}) scale(${crop.scale})`}
            fill="currentColor"
            stroke="none"
          >
            <circle cx={0} cy={-5.6} r={1.9} />
            <path d="M-2.7 -1a2.7 2.7 0 0 1 5.4 0v2.6H2V8H.4V3.2h-.8V8H-2V1.6h-.7Z" />
          </g>
        ) : (
          // A detail: one button of the costume, seen close.
          <g fill="none" stroke="currentColor" strokeWidth={1.4}>
            <circle cx={0} cy={0} r={4.6} />
            <path d="M-1.4 -1.4h.01M1.4 -1.4h.01M-1.4 1.4h.01M1.4 1.4h.01" strokeLinecap="round" />
          </g>
        )}
      </svg>
      <rect
        x={1}
        y={1}
        width={16}
        height={20}
        rx={3}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.4}
      />
    </svg>
  );
}
