import React from 'react';
import type { PreferredWorkflow } from '../../packages/shared/src/workflowCatalog';
import { workflowCardDescription } from '../../lib/workflowCardMeta';
import defaultArt from '../../assets/workflow-cards/default.webp';
import remasterArt from '../../assets/workflow-cards/remaster.webp';
import visualPerceptionArt from '../../assets/workflow-cards/visual-perception.webp';
import parallaxArt from '../../assets/workflow-cards/parallax.webp';
import relightArt from '../../assets/workflow-cards/relight.webp';
import layersArt from '../../assets/workflow-cards/layers.webp';
import newViewArt from '../../assets/workflow-cards/new-view.webp';
import characterPosesArt from '../../assets/workflow-cards/character-poses.webp';
import characterSpritesArt from '../../assets/workflow-cards/character-sprites.webp';
import characterScenesArt from '../../assets/workflow-cards/character-scenes.webp';
import characterVariantsArt from '../../assets/workflow-cards/character-variants.webp';
import characterTransformsArt from '../../assets/workflow-cards/character-transforms.webp';
import characterArt from '../../assets/workflow-cards/character.webp';
import characterLabArt from '../../assets/workflow-cards/character-lab.webp';
import cameraArt from '../../assets/workflow-cards/camera.webp';
import cinematicArt from '../../assets/workflow-cards/cinematic.webp';
import timelineArt from '../../assets/workflow-cards/timeline.webp';
import animationSequenceArt from '../../assets/workflow-cards/animation-sequence.webp';
import spritesheetArt from '../../assets/workflow-cards/spritesheet.webp';
import spriteAtlasArt from '../../assets/workflow-cards/sprite-atlas.webp';

const WORKFLOW_CARDS: Record<PreferredWorkflow, string> = {
  default: defaultArt,
  remaster: remasterArt,
  'visual-perception': visualPerceptionArt,
  parallax: parallaxArt,
  relight: relightArt,
  layers: layersArt,
  'new-view': newViewArt,
  'character-poses': characterPosesArt,
  'character-sprites': characterSpritesArt,
  'character-scenes': characterScenesArt,
  'character-variants': characterVariantsArt,
  'character-transforms': characterTransformsArt,
  character: characterArt,
  'character-lab': characterLabArt,
  camera: cameraArt,
  cinematic: cinematicArt,
  timeline: timelineArt,
  'animation-sequence': animationSequenceArt,
  spritesheet: spritesheetArt,
  'sprite-atlas': spriteAtlasArt,
};

export function WorkflowCardArt({ id }: { id: PreferredWorkflow }) {
  return (
    <img
      className="create-workflow-card-art"
      src={WORKFLOW_CARDS[id]}
      width={640}
      height={480}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}

export function WorkflowCardDescription({ id }: { id: PreferredWorkflow }) {
  return <>{workflowCardDescription(id)}</>;
}
