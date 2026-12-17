// Spanish texts for the Remaster workflow. Same keys as en.ts (typecheck fails if one is missing).
import type { RemasterMessages } from './en';

export const remasterEs: Record<keyof RemasterMessages, string> = {
  'remaster.empty': 'Restaura una imagen antigua o dañada',
  'remaster.picture': 'La imagen que vas a remasterizar',
  'remaster.goal': 'Qué hacer',
  'remaster.goal.restore': 'Restaurar',
  'remaster.goal.restoreHint': 'Repara esta misma imagen y conserva todo lo que hay en ella.',
  'remaster.goal.reinterpretHint':
    'Vuelve a crear la imagen con otro acabado, otra luz y otro color.',
  'remaster.style.archive': 'Archivo',
  'remaster.style.realistic': 'Realista',
  'remaster.style.cinematic': 'Cine',
  'remaster.style.digital': 'Digital',
  'remaster.style.film': 'Película',
  'remaster.style.oil': 'Óleo',
  'remaster.fidelity.hint':
    'Cuánto se parece el resultado a tu imagen. Por debajo de 50 se crea de nuevo en vez de editarse.',
  'remaster.fidelity.close': 'Fiel',
  'remaster.fidelity.moderate': 'Con cambios',
  'remaster.fidelity.free': 'Libre',
  'remaster.group.likeness': 'Parecido al original',
  'remaster.group.look': 'Luz y color',
  'remaster.group.detail': 'Detalle',
  'remaster.lighting.hint': 'Conserva la luz de la imagen, corrígela o elige otra.',
  'remaster.correction.hint': 'Conserva caras y formas como están, o deja que Studio las repare.',
  'remaster.text.hint': 'Qué hacer con las letras y los carteles de la imagen.',
  'remaster.color.hint': 'Conserva los colores de la imagen, corrígelos o hazlos más intensos.',
  'remaster.detail.hint': 'Conserva el detalle de la imagen, o enfócala y añade un efecto.',
};
