// Spanish texts for the shared depth model. Same keys as en.ts (typecheck fails if one is missing).
import type { PluralForms } from '../../../../lib/i18n/en';
import type { DepthMessages } from './en';

export const depthEs: {
  [K in keyof DepthMessages]: DepthMessages[K] extends string ? string : PluralForms;
} = {
  'depth.model.title': 'Modelo de profundidad',
  'depth.model.ready': 'Listo',
  'depth.model.missing': 'Sin descargar',
  'depth.model.downloading': 'Descargando · {percent} %',
  'depth.model.failed': 'La descarga falló: {message}',
  'depth.model.about':
    '{model} · {license}. Se ejecuta en este navegador y no gasta llamadas de imagen. Carpeta: {folder}',
  'depth.model.download': 'Descargar · {size}',
  'depth.model.downloadHint':
    'Descarga el modelo de profundidad una vez desde Hugging Face. Studio comprueba el archivo antes de usarlo.',
  'depth.model.cancel': 'Cancelar',
  'depth.model.changeFolder': 'Cambiar carpeta',
  'depth.model.defaultFolder': 'Usar la carpeta predeterminada',
  'depth.model.remove': 'Quitar el modelo',
  'depth.model.statusError': 'No se pudo leer el estado del modelo de profundidad: {message}',
  'depth.run.local': 'Calcular profundidad',
  'depth.run.localHint': 'Se ejecuta en este equipo. No gasta llamadas de imagen.',
  'depth.running': 'Calculando profundidad…',
  'depth.done': 'Profundidad lista · {backend} · {ms} ms',
};
