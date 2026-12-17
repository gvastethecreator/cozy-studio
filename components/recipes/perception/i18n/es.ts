// Spanish texts for the Visual Perception workflow. Same keys as en.ts (typecheck fails if one is
// missing).
import type { PluralForms } from '../../../../lib/i18n/en';
import type { PerceptionMessages } from './en';

export const perceptionEs: {
  [K in keyof PerceptionMessages]: PerceptionMessages[K] extends string ? string : PluralForms;
} = {
  'perceive.empty': 'Añade la imagen que quieres leer',
  'perceive.picture': 'La imagen que se va a leer',
  'perceive.map': 'Mapa que quieres',
  'perceive.blockers': 'Objetos que tapan',
  'perceive.separate': 'Separar',
  'perceive.legend': 'Superficies que miran',
  'perceive.legend.viewer': 'A ti',
  'perceive.legend.left': 'A la izquierda',
  'perceive.legend.right': 'A la derecha',
  'perceive.legend.up': 'Arriba',
  'perceive.legend.down': 'Abajo',
  'perceive.marks': 'Marcas',
  'perceive.marks.count': { one: '{count} marca', other: '{count} marcas' },
  'perceive.marks.empty': 'Marca lo que quieres',
  'perceive.marks.undo': 'Quitar la última marca',
  'perceive.marks.clear': 'Quitar todas las marcas',
  'perceive.marks.copied': 'Copiado',
  'perceive.mark.point': 'Punto {index}',
  'perceive.mark.box': 'Recuadro {index}',
  'perceive.mark.hint': 'Arrastra para mover. Suprimir la quita.',
  'perceive.mark.name': 'Un nombre, si quieres',
  'perceive.tool': 'Cómo marcar',
  'perceive.tool.point': 'Punto',
  'perceive.tool.pointHint': 'Pulsa sobre el objeto.',
  'perceive.tool.box_2d': 'Recuadro',
  'perceive.tool.box_2dHint': 'Arrastra alrededor del objeto.',
  'perceive.color': 'Color {hex}',
  'perceive.color.any': 'Otro color',
  'perceive.group.reading': 'Cómo leer la imagen',
  'perceive.group.result': 'Qué obtienes',
  'perceive.focus': 'Fijarse en',
  'perceive.focus.hint': 'Lo que más importa. Déjalo vacío para leer toda la imagen.',
  'perceive.focus.example': 'Solo las botellas de vidrio',
  'perceive.file': 'Archivo',
  'perceive.file.value': 'PNG, misma forma',
  'perceive.setup': 'Ajustes del modelo',
  'perceive.setup.ready': 'Los mejores para mapas',
  'perceive.setup.changed': 'Los tuyos',
};
