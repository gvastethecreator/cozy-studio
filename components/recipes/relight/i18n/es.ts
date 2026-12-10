// Spanish texts for the Relight workflow. Same keys as en.ts (typecheck fails if one is missing).
import type { PluralForms } from '../../../../lib/i18n/en';
import type { RelightMessages } from './en';

export const relightEs: {
  [K in keyof RelightMessages]: RelightMessages[K] extends string ? string : PluralForms;
} = {
  'relight.editor': 'Reiluminar',
  'relight.step.light': 'Luz',
  'relight.step.shape': 'Forma',
  'relight.step.shapeHint':
    'Opcional. Con profundidad, la vista previa y la guía de luz siguen las formas de la imagen. Sin ella, la imagen se trata como plana.',
  'relight.step.output': 'Salida',
  'relight.source.none': 'Adjunta una imagen en el compositor.',
  'relight.preset.label': 'Preajuste',
  'relight.preset.golden-hour': 'Hora dorada',
  'relight.preset.studio-soft': 'Softbox',
  'relight.preset.overcast': 'Nublado',
  'relight.preset.neon': 'Neón',
  'relight.preset.candle': 'Vela',
  'relight.preset.moonlight': 'Luz de luna',
  'relight.preset.rim': 'Contraluz',
  'relight.preset.custom': 'Personalizada',
  'relight.pad.label': 'Posición de la luz',
  'relight.pad.hint':
    'Arrastra la luz, aquí o sobre la imagen. El centro es justo de frente. Las flechas la mueven.',
  'relight.pad.value': 'Izquierda a derecha {x}, abajo a arriba {y}',
  'relight.behind': 'Luz trasera',
  'relight.behind.hint': 'Pone la luz detrás del sujeto, para un borde brillante.',
  'relight.color': 'Color',
  'relight.softness.label': 'Sombras',
  'relight.softness.hard': 'Duras',
  'relight.softness.soft': 'Suaves',
  'relight.intensity.label': 'Intensidad',
  'relight.intensity.low': 'Baja',
  'relight.intensity.medium': 'Media',
  'relight.intensity.high': 'Alta',
  'relight.variants': 'Variantes',
  'relight.variants.hint': 'Cada variante es una llamada de imagen.',
  'relight.guide': 'Guía de luz',
  'relight.guide.hint':
    'Envía la vista previa local como segunda imagen, para que el modelo siga su dirección de luz. No añade llamadas.',
  'relight.provider.google': 'Nano Banana 3',
  'relight.provider.googleHint': 'Recomendado: conserva mejor el sujeto y el encuadre.',
  'relight.provider.googleSet': 'Usar Nano Banana 3',
  'relight.provider.chatgpt': 'ChatGPT',
  'relight.provider.experimental': 'Experimental',
  'relight.provider.chatgptHint':
    'ChatGPT puede redibujar detalles o mover el encuadre. Compara con el original antes de quedártelo.',
  'relight.provider.dryRun': 'Prueba en seco · sin llamar al proveedor',
  'relight.provider.unsupported': 'Elige Google, ChatGPT o Prueba en seco para reiluminar.',
  'relight.action': {
    one: 'Reiluminar · {count} llamada',
    other: 'Reiluminar · {count} llamadas',
  },
  'relight.action.hint': {
    one: 'Gasta {count} llamada de imagen en {provider}. La vista previa es local y gratis.',
    other: 'Gasta {count} llamadas de imagen en {provider}. La vista previa es local y gratis.',
  },
  'relight.view.preview': 'Vista previa',
  'relight.view.original': 'Original',
  'relight.view.depth': 'Profundidad',
  'relight.view.empty': 'Adjunta una imagen para previsualizar la luz.',
  'relight.queued': 'Enviado. Los resultados se abren en Resultados y quedan en tu Biblioteca.',
  'relight.error': 'Reiluminar: {message}',
};
