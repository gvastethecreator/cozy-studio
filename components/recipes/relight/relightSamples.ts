// One sample photo in each light, for the tiles while there is no picture to show them on.
import type { RelightPresetId } from '../../../packages/shared/src/relight';
import candle from '../../../assets/workflow-cards/relight/candle.webp';
import goldenHour from '../../../assets/workflow-cards/relight/golden-hour.webp';
import moonlight from '../../../assets/workflow-cards/relight/moonlight.webp';
import neon from '../../../assets/workflow-cards/relight/neon.webp';
import overcast from '../../../assets/workflow-cards/relight/overcast.webp';
import rim from '../../../assets/workflow-cards/relight/rim.webp';
import studioSoft from '../../../assets/workflow-cards/relight/studio-soft.webp';

export const RELIGHT_SAMPLES: Record<RelightPresetId, string> = {
  'golden-hour': goldenHour,
  'studio-soft': studioSoft,
  overcast,
  neon,
  candle,
  moonlight,
  rim,
};
