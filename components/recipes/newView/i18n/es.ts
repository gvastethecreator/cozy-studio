// Spanish texts for the New view workflow. Same keys as en.ts (typecheck fails if one is missing).
import type { PluralForms } from '../../../../lib/i18n/en';
import type { NewViewMessages } from './en';

export const newViewEs: {
  [K in keyof NewViewMessages]: NewViewMessages[K] extends string ? string : PluralForms;
} = {
  'newView.editor': 'Nueva vista',
  'newView.step.camera': 'Cámara',
  'newView.step.shape': 'Forma',
  'newView.step.shapeHint':
    'Opcional. Con profundidad, la vista previa gira las formas de la imagen y la guía de cámara puede ir al modelo. Sin ella, la imagen gira como una tarjeta plana.',
  'newView.step.output': 'Salida',
  'newView.source.none': 'Adjunta una imagen en el compositor.',
  'newView.preset.label': 'Preajuste',
  'newView.preset.left': 'Izquierda',
  'newView.preset.right': 'Derecha',
  'newView.preset.side': 'Lateral',
  'newView.preset.high': 'Alta',
  'newView.preset.low': 'Baja',
  'newView.preset.top-down': 'Cenital',
  'newView.preset.back': 'Detrás',
  'newView.preset.custom': 'Personalizada',
  'newView.pad.label': 'Posición de la cámara',
  'newView.pad.hint':
    'Arrastra en horizontal para orbitar y en vertical para inclinar. El centro es la cámara original. También puedes arrastrar sobre la imagen; las flechas la mueven.',
  'newView.pad.value': 'Órbita {azimuth}°, inclinación {elevation}°',
  'newView.reset': 'Restablecer',
  'newView.framing.label': 'Encuadre',
  'newView.framing.wider': 'Más abierto',
  'newView.framing.same': 'Igual',
  'newView.framing.closer': 'Más cerca',
  'newView.variants': 'Variantes',
  'newView.variants.hint': 'Cada variante es una llamada de imagen.',
  'newView.guide': 'Guía de cámara',
  'newView.guide.hint':
    'Envía la vista previa local como segunda imagen, para que el modelo siga su ángulo. No añade llamadas.',
  'newView.guide.needDepth': 'Calcula la profundidad primero: la guía necesita las formas.',
  'newView.guide.tooFar': 'La guía funciona hasta 60° de órbita y 45° de inclinación.',
  'newView.provider.google': 'Nano Banana 3',
  'newView.provider.googleHint': 'Recomendado: mantiene el sujeto y la escena más coherentes.',
  'newView.provider.googleSet': 'Usar Nano Banana 3',
  'newView.provider.chatgpt': 'ChatGPT',
  'newView.provider.experimental': 'Experimental',
  'newView.provider.chatgptHint':
    'ChatGPT suele redibujar el sujeto o ignorar los giros grandes de cámara. Compara con el original antes de quedártelo.',
  'newView.provider.dryRun': 'Prueba en seco · sin llamada al proveedor',
  'newView.provider.unsupported': 'Elige Google, ChatGPT o Prueba en seco para una nueva vista.',
  'newView.action': {
    one: 'Nueva vista · {count} llamada',
    other: 'Nueva vista · {count} llamadas',
  },
  'newView.action.hint': {
    one: 'Gasta {count} llamada de imagen en {provider}. La vista previa es local y gratis.',
    other: 'Gasta {count} llamadas de imagen en {provider}. La vista previa es local y gratis.',
  },
  'newView.view.preview': 'Vista previa',
  'newView.view.original': 'Original',
  'newView.view.depth': 'Profundidad',
  'newView.view.empty': 'Adjunta una imagen para mover la cámara.',
  'newView.view.flat': 'Vista previa plana',
  'newView.view.flatHint':
    'Sin profundidad la imagen gira como una tarjeta plana. Calcula la profundidad para girar las formas.',
  'newView.view.tooFar': 'Sin vista previa tras 60° · 45°',
  'newView.view.tooFarHint':
    'Pasados esos ángulos, una deformación local muestra sobre todo huecos. El modelo sí puede ir más lejos.',
  'newView.queued': 'Enviado. Los resultados se abren en Resultados y quedan en tu Biblioteca.',
  'newView.error': 'Nueva vista: {message}',
};
