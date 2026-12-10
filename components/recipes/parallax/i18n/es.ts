// Spanish texts for the Parallax workflow. Same keys as en.ts (typecheck fails if one is missing).
import type { PluralForms } from '../../../../lib/i18n/en';
import type { ParallaxMessages } from './en';

export const parallaxEs: {
  [K in keyof ParallaxMessages]: ParallaxMessages[K] extends string ? string : PluralForms;
} = {
  'parallax.editor': 'Parallax',
  'parallax.step.source': 'Imagen de origen',
  'parallax.step.depth': 'Profundidad',
  'parallax.step.layers': 'Capas',
  'parallax.step.fill': 'Fondo oculto',
  'parallax.step.motion': 'Movimiento y exportación',
  'parallax.source.none': 'Adjunta una imagen en el compositor para empezar.',
  'parallax.source.size': '{width} × {height} px',
  'parallax.source.scaled': 'Se trabaja a {width} × {height} px.',
  'parallax.depth.modelReady': '{model} está listo en este equipo.',
  'parallax.depth.modelMissing': '{model} no está descargado ({size}).',
  'parallax.depth.modelDownloading': 'Descargando {model}: {percent} %',
  'parallax.depth.modelFailed': 'La descarga falló: {message}',
  'parallax.depth.license':
    '{license} · se ejecuta en este navegador · no gasta llamadas de imagen',
  'parallax.depth.folder': 'Carpeta: {folder}',
  'parallax.depth.download': 'Descargar modelo de profundidad ({size})',
  'parallax.depth.cancel': 'Cancelar descarga',
  'parallax.depth.changeFolder': 'Cambiar carpeta…',
  'parallax.depth.defaultFolder': 'Usar carpeta predeterminada',
  'parallax.depth.remove': 'Quitar modelo',
  'parallax.depth.runLocal': 'Calcular profundidad en local',
  'parallax.depth.runModel': 'Pedir la profundidad al modelo de imagen · 1 llamada',
  'parallax.depth.modelHint':
    'Sin el modelo local, el modelo de imagen dibuja el mapa de profundidad. Eso cuesta una llamada de imagen más.',
  'parallax.depth.running': 'Calculando profundidad…',
  'parallax.depth.done': 'Profundidad lista ({backend}, {ms} ms).',
  'parallax.depth.doneModel': 'Profundidad lista desde el modelo de imagen.',
  'parallax.depth.statusError':
    'Studio no pudo leer el estado del modelo de profundidad: {message}',
  'parallax.layers.count': 'Capas',
  'parallax.layers.split': 'Corte {index}',
  'parallax.layers.auto': 'Corte automático',
  'parallax.layers.focus': 'Capa quieta',
  'parallax.layers.name.back': 'Fondo',
  'parallax.layers.name.front': 'Frente',
  'parallax.layers.name.middle': 'Medio {index}',
  'parallax.layers.needDepth': 'Calcula primero la profundidad.',
  'parallax.fill.action': {
    one: 'Rellenar fondo · {count} llamada',
    other: 'Rellenar fondo · {count} llamadas',
  },
  'parallax.fill.spend': {
    one: 'Usa {count} llamada de imagen en {provider}. El corte, la vista previa y la exportación son locales y gratis.',
    other:
      'Usa {count} llamadas de imagen en {provider}. El corte, la vista previa y la exportación son locales y gratis.',
  },
  'parallax.fill.running': 'Rellenando plano {plate} de {plates}…',
  'parallax.fill.done': 'Fondo rellenado. Los resultados también están en tu Biblioteca.',
  'parallax.fill.cancel': 'Detener',
  'parallax.fill.stale':
    'Las capas cambiaron después del relleno. Rellena otra vez para que coincidan.',
  'parallax.fill.unfilled':
    'Aún sin rellenar: la vista previa muestra el origen detrás de cada capa.',
  'parallax.provider.google': 'Nano Banana 3 edita solo la zona de la máscara. Recomendado.',
  'parallax.provider.googleSet': 'Usar Nano Banana 3',
  'parallax.provider.chatgpt':
    'ChatGPT puede repintar fuera de la máscara. Studio conserva solo los píxeles de dentro.',
  'parallax.provider.dryRun': 'Prueba en seco: rellenos de muestra, sin llamar a ningún proveedor.',
  'parallax.provider.experimental': 'Experimental',
  'parallax.view.preview': 'Vista previa',
  'parallax.view.layers': 'Capas',
  'parallax.view.depth': 'Profundidad',
  'parallax.view.empty': 'Adjunta una imagen y calcula su profundidad para ver las capas.',
  'parallax.motion.label': 'Movimiento',
  'parallax.motion.orbit': 'Órbita',
  'parallax.motion.sway': 'Vaivén',
  'parallax.motion.pointer': 'Puntero',
  'parallax.intensity.label': 'Intensidad',
  'parallax.intensity.subtle': 'Suave',
  'parallax.intensity.medium': 'Media',
  'parallax.intensity.strong': 'Fuerte',
  'parallax.export.zip': 'Descargar capas (ZIP)',
  'parallax.export.webm': 'Grabar vídeo (WebM)',
  'parallax.export.recording': 'Grabando…',
  'parallax.export.noWebm': 'Este navegador no puede grabar WebM.',
  'parallax.error': 'Parallax: {message}',
};
