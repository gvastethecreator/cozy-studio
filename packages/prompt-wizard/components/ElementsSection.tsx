import type { Session } from '../types';

export interface ElementsSectionProps {
  session: Session;
}

/**
 * Pieces grouped by kind, each with checkbox, editable
 * prompt, copy and remove, "Añadir pieza", and "Generar seleccionadas" through `generateBatch`.
 * The piece focused from the image overlay comes from `store/reportFocus.ts`.
 */
export function ElementsSection(_props: ElementsSectionProps) {
  return null;
}
