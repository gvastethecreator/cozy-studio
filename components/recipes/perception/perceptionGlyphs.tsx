// One small drawing for each kind of map. The flat colors say what the map separates.
import React from 'react';

const RED = '#ff5a4f';
const CYAN = '#22c7dd';
const YELLOW = '#e9b50b';
const GREEN = '#3fbf62';

const LINE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const MUTED = { fill: 'currentColor', opacity: 0.35 } as const;

const DRAWINGS: Record<string, React.ReactNode> = {
  // Segmentation
  instance: (
    <>
      <circle cx={6} cy={7} r={4} fill={RED} />
      <circle cx={16} cy={7} r={4} fill={CYAN} />
      <circle cx={11} cy={16} r={4} fill={YELLOW} />
    </>
  ),
  semantic: (
    <>
      <circle cx={6} cy={7} r={4} fill={RED} />
      <circle cx={16} cy={7} r={4} fill={RED} />
      <rect x={4} y={13} width={14} height={6} rx={1.5} fill={CYAN} />
    </>
  ),
  referring: (
    <>
      <circle cx={6} cy={14} r={4} {...MUTED} />
      <circle cx={16} cy={14} r={4} fill={RED} />
      <path {...LINE} d="M3 4h16M3 7h7" />
    </>
  ),
  typography: (
    <>
      <path d="M6 5 2 17M6 5l4 12M3.4 13h5.2" stroke={RED} strokeWidth={2.2} fill="none" />
      <path
        d="M13 5v12M13 5h3a3 3 0 0 1 0 6h-3 3.5a3 3 0 0 1 0 6H13"
        stroke={CYAN}
        strokeWidth={2.2}
        fill="none"
      />
    </>
  ),
  world_knowledge: (
    <>
      <rect x={2} y={13} width={5} height={6} rx={1} fill={RED} />
      <rect x={8.5} y={9} width={5} height={10} rx={1} fill={YELLOW} />
      <rect x={15} y={4} width={5} height={15} rx={1} fill={GREEN} />
    </>
  ),
  face_orientation: (
    <>
      <path d="M11 2.5 19 7l-8 4.5L3 7Z" fill={GREEN} />
      <path d="M3 8.5l7.2 4v7.5L3 16Z" fill={RED} />
      <path d="m19 8.5-7.2 4v7.5L19 16Z" fill={CYAN} />
    </>
  ),
  geometric: (
    <>
      <rect
        {...LINE}
        x={3}
        y={3}
        width={11}
        height={10}
        rx={1}
        stroke={CYAN}
        strokeDasharray="3 2"
      />
      <circle cx={16} cy={16} r={3} fill={RED} />
      <circle {...LINE} cx={16} cy={16} r={5} opacity={0.5} strokeWidth={1.2} />
    </>
  ),
  // Shader sheets
  gbuffer_relighting: (
    <>
      <rect x={2} y={5} width={8} height={12} rx={1.5} fill="#8080ff" />
      <path
        d="M12 6.5A1.5 1.5 0 0 1 13.5 5h5A1.5 1.5 0 0 1 20 6.5V11h-8Z"
        fill="currentColor"
        opacity={0.3}
      />
      <path
        d="M12 11h8v4.5a1.5 1.5 0 0 1-1.5 1.5h-5a1.5 1.5 0 0 1-1.5-1.5Z"
        fill="currentColor"
        opacity={0.85}
      />
    </>
  ),
  character_parts: (
    <>
      <circle cx={11} cy={5} r={3} fill={YELLOW} />
      <rect x={7.5} y={9} width={7} height={6} rx={1.5} fill={RED} />
      <rect x={3.5} y={9} width={3} height={6} rx={1.5} fill={CYAN} />
      <rect x={15.5} y={9} width={3} height={6} rx={1.5} fill={CYAN} />
      <rect x={7.5} y={16} width={3} height={4.5} rx={1} fill={GREEN} />
      <rect x={11.5} y={16} width={3} height={4.5} rx={1} fill={GREEN} />
    </>
  ),
  shader_25d: (
    <>
      <rect x={2} y={2.5} width={8} height={7.5} rx={1.5} fill="#8080ff" />
      <rect x={12} y={2.5} width={8} height={7.5} rx={1.5} fill={RED} />
      <rect x={2} y={12} width={8} height={7.5} rx={1.5} {...MUTED} />
      <rect x={12} y={12} width={8} height={7.5} rx={1.5} fill={YELLOW} />
    </>
  ),
  // Depth scales
  auto: (
    <>
      <path {...LINE} d="M3 17h16M3 17l3-3M3 17l3 3M19 17l-3-3M19 17l-3 3" strokeWidth={1.4} />
      <path d="m11 3 1.5 3.5L16 8l-3.5 1.5L11 13 9.5 9.5 6 8l3.5-1.5Z" fill="currentColor" />
    </>
  ),
  macro: (
    <>
      <circle cx={11} cy={7.5} r={2} fill="currentColor" />
      <path
        {...LINE}
        d="M11 5.5c-1-3.5 1-3.5 0-3.5s1 0 0 3.5M9 8c-4 1-4-1-4-.5s1 2.5 4 .5M13 8c4 1 4-1 4-.5s-1 2.5-4 .5M11 10v9M11 16c2 0 4-1 4-3-2 0-4 1-4 3Z"
      />
    </>
  ),
  indoor: <path {...LINE} d="M3 10.5 11 3.5l8 7M5 9.5V19h12V9.5M9 19v-5h4v5" />,
  outdoor: (
    <>
      <path {...LINE} d="m2 18 6-9 4 5.5 2.5-3.5L20 18Z" />
      <circle cx={16} cy={5.5} r={2} fill="currentColor" />
    </>
  ),
};

export function PerceptionGlyph({ kind }: { kind: string }) {
  return (
    <svg viewBox="0 0 22 22" width={22} height={22} aria-hidden="true">
      {DRAWINGS[kind]}
    </svg>
  );
}

export function MarkToolGlyph({ tool }: { tool: 'point' | 'box_2d' }) {
  return (
    <svg viewBox="0 0 20 20" width={18} height={18} aria-hidden="true">
      {tool === 'point' ? (
        <>
          <circle cx={10} cy={10} r={3} fill="currentColor" />
          <path {...LINE} d="M10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3" />
        </>
      ) : (
        <rect {...LINE} x={3} y={4} width={14} height={12} rx={1.5} strokeDasharray="3.5 2.5" />
      )}
    </svg>
  );
}
