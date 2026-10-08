import React from 'react';
import mascot from '../../assets/logo.svg';
import type { PreferredWorkflow } from '../../packages/shared/src/workflowCatalog';

const cup = (x: number, y: number, size: number, rotation = 0) => (
  <image
    href={mascot}
    x={x}
    y={y}
    width={size}
    height={size * 1.16}
    transform={`rotate(${rotation} ${x + size / 2} ${y + size / 2})`}
  />
);
const frame = (x: number, y: number, width: number, height: number) => (
  <rect
    x={x}
    y={y}
    width={width}
    height={height}
    rx="8"
    fill="#fffaf0"
    stroke="#c9bcaa"
    strokeWidth="2"
  />
);
const spark = (x: number, y: number) => (
  <path d={`M${x} ${y - 13}q0 13 13 13q-13 0-13 13q0-13-13-13q13 0 13-13Z`} fill="#d28a36" />
);

/** Small editorial scenes built from the canonical Cozy mascot, not generated examples. */
const WORKFLOW_CARDS: Record<PreferredWorkflow, { description: string; art: React.ReactNode }> = {
  default: {
    description: 'Turn a prompt and references into an image.',
    art: (
      <>
        {frame(54, 35, 212, 166)}
        <path d="M75 175h168" stroke="#ded3c1" strokeWidth="2" />
        {cup(113, 57, 92)}
        {spark(224, 73)}
        <path d="m230 160 30-31 9 9-31 30-13 5Z" fill="#d28a36" />
      </>
    ),
  },
};

export function WorkflowCardArt({ id }: { id: PreferredWorkflow }) {
  return (
    <svg
      className="create-workflow-card-art"
      viewBox="0 0 320 240"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="320" height="240" fill="#f2ebdf" />
      {WORKFLOW_CARDS[id].art}
    </svg>
  );
}

export function WorkflowCardDescription({ id }: { id: PreferredWorkflow }) {
  return <>{WORKFLOW_CARDS[id].description}</>;
}
