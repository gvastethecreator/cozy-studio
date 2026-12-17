// Small drawings of a camera position: from the side for the height, and through the lens for the
// framing. They need no 3D view.
import React from 'react';

/** The subject on the right and the camera on an arc around it. */
export function HeightGlyph({ elevation }: { elevation: number }) {
  const angle = (elevation * Math.PI) / 180;
  const x = 14.5 - Math.cos(angle) * 10;
  const y = 10 - Math.sin(angle) * 8;
  return (
    <svg viewBox="0 0 20 20" width={20} height={20} aria-hidden="true">
      <path d={`M${x} ${y}L14.5 10`} stroke="currentColor" strokeWidth={1.4} opacity={0.55} />
      <circle cx={14.5} cy={10} r={3.2} fill="currentColor" opacity={0.55} />
      <circle cx={x} cy={y} r={2.5} fill="currentColor" />
    </svg>
  );
}

/** A person in the frame; `scale` is how much of the frame the person fills. */
export function FramingGlyph({ scale }: { scale: number }) {
  return (
    <svg viewBox="0 0 22 18" width={22} height={18} aria-hidden="true">
      <svg x={1.5} y={1.5} width={19} height={15} viewBox="-9.5 -7.5 19 15">
        <g transform={`translate(0 ${scale * 1.6}) scale(${scale})`} fill="currentColor">
          <circle cx={0} cy={-2.6} r={1.5} />
          <path d="M-2.4 3.6V1.6a2.4 2.4 0 0 1 4.8 0v2Z" />
        </g>
      </svg>
      <rect
        x={1}
        y={1}
        width={20}
        height={16}
        rx={3}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
      />
    </svg>
  );
}

/** Seen from above: the subject looks down the page, the camera stands around it. */
export function OrbitGlyph({ azimuth }: { azimuth: number }) {
  const angle = (azimuth * Math.PI) / 180;
  const x = 39 + Math.sin(angle) * 19;
  const y = 27 + Math.cos(angle) * 19;
  return (
    <svg viewBox="0 0 78 54" className="camera-orbit-glyph" aria-hidden="true">
      <circle cx={39} cy={27} r={19} fill="none" stroke="currentColor" opacity={0.25} />
      <path d={`M${x} ${y}L39 27`} stroke="currentColor" opacity={0.4} />
      <circle cx={39} cy={27} r={6} fill="currentColor" opacity={0.55} />
      <circle cx={39} cy={32} r={2.2} fill="currentColor" opacity={0.9} />
      <circle cx={x} cy={y} r={4} fill="currentColor" />
    </svg>
  );
}
