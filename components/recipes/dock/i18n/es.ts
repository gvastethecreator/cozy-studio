// Spanish texts of the workflow dock. Same keys as en.ts (typecheck fails if one is missing).
import type { PluralForms } from '../../../../lib/i18n/en';
import { cameraEs } from '../../camera/i18n/es';
import { characterEs } from '../../character/i18n/es';
import { perceptionEs } from '../../perception/i18n/es';
import { remasterEs } from '../../remaster/i18n/es';
import { spritesheetEs } from '../../spritesheet/i18n/es';
import { timelineEs } from '../../timeline/i18n/es';
import type { DockMessages } from './en';

export const dockEs: {
  [K in keyof DockMessages]: DockMessages[K] extends string ? string : PluralForms;
} = {
  'dock.label': 'Controles de {workflow}',
  'dock.view.label': 'Vista del lienzo',
  'dock.view.results': 'Resultados',
  'dock.advanced.title': 'Ajustes',
  'dock.advanced.open': 'Más ajustes',
  'dock.advanced.openChanged': 'Más ajustes · con cambios',
  'dock.advanced.close': 'Cerrar ajustes',
  'dock.advanced.reset': 'Restablecer estos ajustes',
  'dock.advanced.resetOff': 'No hay nada que restablecer',
  'dock.auto': 'Auto',
  'dock.auto.on': 'Studio elige este valor. Cámbialo para elegir el tuyo.',
  'dock.auto.back': 'Volver al valor automático',
  'dock.stepper.less': 'Una menos',
  'dock.stepper.more': 'Una más',
  'dock.run.ready': 'Listo',
  'dock.run.running': 'Trabajando',
  'dock.run.stop': 'Detener',
  'dock.run.stopHint': 'Detiene lo que falta. Las imágenes terminadas se quedan.',
  'dock.run.stopping': 'Deteniendo',
  'dock.run.stopped': 'Detenido',
  'dock.run.done': 'Terminado',
  'dock.run.retry': 'Reintentar',
  'dock.run.review': 'Revísalo en Actividad',
  'dock.run.failed': {
    one: 'Falló {count} imagen',
    other: 'Fallaron {count} imágenes',
  },
  'dock.run.toReview': {
    one: '{count} imagen por revisar',
    other: '{count} imágenes por revisar',
  },
  'dock.run.toReviewHint':
    'El proveedor pudo crearla y cobrarla. Revísala antes de pedirla otra vez.',
  'dock.run.openReview': 'Revisar',
  'dock.run.progress': '{done} de {total}',
  'dock.run.busy': 'Se está creando otra imagen',
  'dock.run.cost': {
    one: '{count} imagen con {provider}',
    other: '{count} imágenes con {provider}',
  },
  'dock.empty.upload': 'Añadir una imagen',
  'dock.empty.drop': 'Suelta una imagen aquí o pulsa para elegirla',
  'dock.empty.library': 'Elegir de la Biblioteca',
  'dock.picture.error': 'Esta imagen no se abrió',
  ...remasterEs,
  ...cameraEs,
  ...characterEs,
  ...spritesheetEs,
  ...timelineEs,
  ...perceptionEs,
};
