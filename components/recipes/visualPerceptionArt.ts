import type { VisualPerceptionMode } from '../../packages/shared/src/visualPerceptionContract';
import depthCard from '../../assets/workflow-cards/visual-perception/depth-card.webp';
import depthIcon from '../../assets/workflow-cards/visual-perception/depth-icon.webp';
import normalsCard from '../../assets/workflow-cards/visual-perception/normals-card.webp';
import normalsIcon from '../../assets/workflow-cards/visual-perception/normals-icon.webp';
import segmentationCard from '../../assets/workflow-cards/visual-perception/segmentation-card.webp';
import segmentationIcon from '../../assets/workflow-cards/visual-perception/segmentation-icon.webp';
import shaderSheetCard from '../../assets/workflow-cards/visual-perception/shader-sheet-card.webp';
import shaderSheetIcon from '../../assets/workflow-cards/visual-perception/shader-sheet-icon.webp';

/** Example art per perception mode: a square icon for the mode tile and a 4:3 example output. */
export const VISUAL_PERCEPTION_MODE_ART: Record<
  VisualPerceptionMode,
  { icon: string; card: string }
> = {
  normals: { icon: normalsIcon, card: normalsCard },
  depth: { icon: depthIcon, card: depthCard },
  segmentation: { icon: segmentationIcon, card: segmentationCard },
  shader_sheet: { icon: shaderSheetIcon, card: shaderSheetCard },
};
