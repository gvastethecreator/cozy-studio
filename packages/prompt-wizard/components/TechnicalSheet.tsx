import type { Session } from '../types';

export interface TechnicalSheetProps {
  session: Session;
}

/**
 * Palette, light, camera, technique and materials. Data
 * in `session.measured` is "medido"; everything else from `visualAnalysis` is "estimado" with the
 * agent's confidence.
 */
export function TechnicalSheet(_props: TechnicalSheetProps) {
  return null;
}
