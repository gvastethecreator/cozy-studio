import React from 'react';
import type { PreferredWorkflow } from '../../packages/shared/src/workflowCatalog';
import defaultArt from '../../assets/workflow-cards/default.webp';

const WORKFLOW_CARDS: Record<PreferredWorkflow, { description: string; image: string }> = {
  default: { description: 'Turn a prompt and references into an image.', image: defaultArt },
};

export function WorkflowCardArt({ id }: { id: PreferredWorkflow }) {
  return (
    <img
      className="create-workflow-card-art"
      src={WORKFLOW_CARDS[id].image}
      width={640}
      height={480}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}

export function WorkflowCardDescription({ id }: { id: PreferredWorkflow }) {
  return <>{WORKFLOW_CARDS[id].description}</>;
}

export function workflowCardDescription(id: PreferredWorkflow): string {
  return WORKFLOW_CARDS[id].description;
}
