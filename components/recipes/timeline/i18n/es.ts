// Spanish texts for the Timeline Frame workflow. Same keys as en.ts (typecheck fails if one is
// missing).
import type { TimelineMessages } from './en';

export const timelineEs: Record<keyof TimelineMessages, string> = {
  'timeline.empty': 'Añade el primer fotograma de la escena',
  'timeline.direction': 'Fotograma nuevo',
  'timeline.direction.backward': 'Antes',
  'timeline.direction.backwardHint': 'Qué pasó antes de este fotograma.',
  'timeline.direction.forward': 'Después',
  'timeline.direction.forwardHint': 'Qué pasa después de este fotograma.',
  'timeline.interval.later': 'Cuánto después',
  'timeline.interval.earlier': 'Cuánto antes',
  'timeline.new.after': 'Después',
  'timeline.new.before': 'Antes',
  'timeline.motion.hint': 'Cuánto cambian la pose y el lugar entre los dos fotogramas.',
  'timeline.camera.lockedHint': 'El mismo lugar, lente y encuadre.',
  'timeline.camera.dynamicHint': 'Puede moverse un poco para seguir la acción.',
  'timeline.onion.hint': 'El fotograma de al lado, tenue, encima.',
  'timeline.onion.off': 'Todavía no hay un fotograma de ese lado para comparar.',
  'timeline.replace.hint': 'Usa otra imagen. Empieza una secuencia nueva.',
  'timeline.group.light': 'Luz',
  'timeline.group.sequence': 'Secuencia',
  'timeline.light.hint': 'Auto conserva la luz, y la deja cambiar con las horas y los años.',
  'timeline.follows': 'Sigue a',
  'timeline.follows.hint':
    'El fotograma en uso da la pose y el lugar. El primero conserva el personaje y el estilo.',
  'timeline.follows.prompt': 'El prompt',
  'timeline.follows.frame': 'Este fotograma',
  'timeline.follows.both': 'Este y el primero',
  'timeline.place': 'Posición',
  'timeline.place.hint': 'El número del fotograma nuevo en la secuencia. El primero es el 0.',
};
