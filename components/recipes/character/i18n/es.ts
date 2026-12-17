// Spanish texts for the Character Sheet workflow. Same keys as en.ts (typecheck fails if one is
// missing).
import type { CharacterMessages } from './en';

export const characterEs: Record<keyof CharacterMessages, string> = {
  'character.empty': 'Añade tu personaje o descríbelo en el prompt',
  'character.picture': 'El personaje de la hoja',
  'character.sheet.turnaround': 'Vistas',
  'character.sheet.turnaroundHint': 'De frente, de lado y de espaldas, en posición recta.',
  'character.sheet.isometric': 'Isométrica',
  'character.sheet.isometricHint': 'Cuatro vistas desde arriba, dos de frente y dos de espaldas.',
  'character.sheet.action': 'Acción',
  'character.sheet.actionHint': 'Una pose de acción, un retrato y una vista de espaldas.',
  'character.sheet.expressions': 'Expresiones',
  'character.sheet.expressionsHint': 'Seis caras, desde tranquila hasta lista para pelear.',
  'character.sheet.wireframe': 'Malla 3D',
  'character.sheet.wireframeHint': 'El cuerpo como una malla 3D de líneas.',
  'character.sheet.anatomy': 'Anatomía',
  'character.sheet.anatomyHint': 'Músculos y huesos, como en un manual de dibujo.',
  'character.sheet.clothes': 'Ropa',
  'character.sheet.clothesHint': 'Cada pieza del traje, por separado.',
  'character.framing.off': 'La hoja «{sheet}» no lo usa.',
  'character.framing.hint': 'Cuánto del cuerpo se ve en cada vista.',
  'character.group.design': 'Diseño',
  'character.group.sheet': 'Hoja',
  'character.focus.hint': 'La parte que recibe más detalle. El resto del diseño no cambia.',
  'character.style.hint': 'El acabado de toda la hoja.',
  'character.style.source': 'Como en tu imagen',
  'character.style.prompt': 'Según el prompt',
  'character.identity': 'Personaje',
  'character.identity.hint':
    'Con una imagen, la hoja conserva ese personaje. Sin ella, Studio lo diseña a partir del prompt.',
  'character.identity.picture': 'El de tu imagen',
  'character.identity.new': 'Uno nuevo',
  'character.background': 'Fondo',
  'character.background.hint':
    'Para quitar el fondo, activa la transparencia en el cuadro del prompt.',
  'character.background.studio': 'Gris claro liso',
  'character.background.source': 'Como en tu imagen',
  'character.background.transparent': 'Transparente',
};
