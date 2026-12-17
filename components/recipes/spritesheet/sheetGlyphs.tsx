// Small drawings of a grid, a side of the character and a line between cells.
import React from 'react';

/** The cells of a grid, in the proportion of the grid itself. */
export function GridGlyph({ cols, rows }: { cols: number; rows: number }) {
  const gap = cols > 5 ? 0.8 : 1.4;
  const size = Math.min((24 - gap * (cols - 1)) / cols, (18 - gap * (rows - 1)) / rows);
  const left = (24 - (size * cols + gap * (cols - 1))) / 2;
  const top = (18 - (size * rows + gap * (rows - 1))) / 2;
  return (
    <svg viewBox="0 0 24 18" width={24} height={18} aria-hidden="true">
      {Array.from({ length: cols * rows }, (_, index) => (
        <rect
          key={index}
          x={left + (index % cols) * (size + gap)}
          y={top + Math.floor(index / cols) * (size + gap)}
          width={size}
          height={size}
          rx={Math.min(1.2, size / 4)}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

/** The same small figure from each side. The face says which way it looks. */
export function ViewGlyph({ view }: { view: string }) {
  const line = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinejoin: 'round',
    strokeLinecap: 'round',
  } as const;
  const eye = (cx: number, cy: number) => <circle cx={cx} cy={cy} r={1.2} fill="currentColor" />;
  const body = <rect {...line} x={4} y={4} width={12} height={12} rx={2.5} />;
  let drawing: React.ReactNode;
  switch (view) {
    case 'Isometric':
      drawing = (
        <path {...line} d="M10 2.5 16.5 6v8L10 17.5 3.5 14V6ZM3.5 6 10 9.6 16.5 6M10 9.6v7.9" />
      );
      break;
    case 'Top Down':
      drawing = (
        <>
          <ellipse {...line} cx={10} cy={10} rx={7.2} ry={4.4} />
          <circle cx={10} cy={10} r={3} fill="currentColor" />
        </>
      );
      break;
    case 'Side Scroll':
      drawing = (
        <>
          {body}
          {eye(13, 8.5)}
        </>
      );
      break;
    case 'Front View':
      drawing = (
        <>
          {body}
          {eye(7.8, 8.5)}
          {eye(12.2, 8.5)}
        </>
      );
      break;
    case 'Back View':
      drawing = (
        <>
          {body}
          <rect x={7} y={8.4} width={6} height={5} rx={1.4} fill="currentColor" />
        </>
      );
      break;
    case '3/4 View':
      drawing = (
        <>
          <path {...line} d="M3.5 5.5 12 4v12l-8.5-1.5ZM12 4l4.5 2v8L12 16" />
          {eye(6.4, 8.8)}
          {eye(9.6, 8.4)}
        </>
      );
      break;
    default:
      // The angle of the source picture.
      drawing = (
        <>
          <rect {...line} x={2.5} y={4} width={15} height={12} rx={2.5} />
          <path {...line} d="m5 13.5 3.4-4 2.6 2.8 1.6-1.6 2.6 2.8" />
        </>
      );
  }
  return (
    <svg viewBox="0 0 20 20" width={20} height={20} aria-hidden="true">
      {drawing}
    </svg>
  );
}

/** Four cells, with or without a line between them. */
export function DividerGlyph({ color }: { color: string | null }) {
  return (
    <svg viewBox="0 0 20 20" width={20} height={20} aria-hidden="true">
      {[2, 11].flatMap((y) =>
        [2, 11].map((x) => (
          <rect
            key={`${x}-${y}`}
            x={x}
            y={y}
            width={7}
            height={7}
            rx={1.5}
            fill="currentColor"
            opacity={0.45}
          />
        )),
      )}
      {color ? (
        <>
          <path d="M10 1v18M1 10h18" stroke="var(--wb-muted)" strokeWidth={3} />
          <path d="M10 1v18M1 10h18" stroke={color} strokeWidth={2} />
        </>
      ) : null}
    </svg>
  );
}

/** The place of the own picture, before there is one. */
export function OwnPictureGlyph() {
  return (
    <svg viewBox="0 0 78 54" className="dock-tile-glyph" aria-hidden="true">
      <rect
        x={21}
        y={12}
        width={36}
        height={30}
        rx={4}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeDasharray="4 3"
        opacity={0.6}
      />
      <circle cx={31} cy={22} r={3} fill="currentColor" opacity={0.6} />
      <path d="m25 38 9-9 6 5 6-7 7 11Z" fill="currentColor" opacity={0.6} />
    </svg>
  );
}
