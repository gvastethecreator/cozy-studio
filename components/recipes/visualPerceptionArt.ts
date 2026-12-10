import type { VisualPerceptionMode } from '../../packages/shared/src/visualPerceptionContract';

/** Example art per perception mode: a square icon for the mode tile and a 4:3 example output. */
export const VISUAL_PERCEPTION_MODE_ART: Record<
  VisualPerceptionMode,
  { icon?: string; card?: string; fallback: string }
> = {
  normals: {
    fallback:
      'radial-gradient(circle at 38% 34%, #c4e0ff 0%, #8f9cff 34%, #8080ff 52%, #5a4fc8 78%, #2d2a6e 100%)',
  },
  depth: {
    fallback: 'linear-gradient(to top, #f2f2f2 0%, #9a9a9a 45%, #3a3a3a 75%, #0d0d0d 100%)',
  },
  segmentation: {
    fallback:
      'conic-gradient(from 30deg at 45% 55%, #e4572e 0 22%, #2e86ab 22% 48%, #f1c40f 48% 70%, #3bb273 70% 100%)',
  },
  shader_sheet: {
    fallback:
      'linear-gradient(90deg, transparent 49.5%, #000 49.5% 50.5%, transparent 50.5%), linear-gradient(transparent 49.5%, #000 49.5% 50.5%, transparent 50.5%), conic-gradient(#8080ff 0 25%, #e4572e 25% 50%, #6b6b6b 50% 75%, #d9c7a7 75% 100%)',
  },
};
