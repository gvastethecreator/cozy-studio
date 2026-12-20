import React from 'react';

export function WorkflowCardArt({ src }: { src: string }) {
  return (
    <img
      className="create-workflow-card-art"
      src={src}
      width={640}
      height={480}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}
