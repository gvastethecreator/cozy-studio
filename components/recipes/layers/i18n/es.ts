// Spanish texts for the Layers workflow. Same keys as en.ts (typecheck fails if one is missing).
import type { PluralForms } from '../../../../lib/i18n/en';
import type { LayersMessages } from './en';

export const layersEs: {
  [K in keyof LayersMessages]: LayersMessages[K] extends string ? string : PluralForms;
} = {
  'layers.editor': 'Capas',
  'layers.step.elements': 'Elementos',
  'layers.step.elementsHint':
    'Nombra cada cosa que quieras pasar a su propia capa. Lo de arriba de la lista queda delante. El fondo se crea siempre.',
  'layers.step.shape': 'Forma',
  'layers.step.shapeHint':
    'Opcional. Con profundidad puedes señalar un elemento en la imagen, y Studio ordena las capas por distancia.',
  'layers.step.output': 'Salida',
  'layers.source.none': 'Adjunta una imagen en el compositor.',
  'layers.element.placeholder': 'p. ej. la mujer',
  'layers.element.name': 'Elemento {index}',
  'layers.element.add': 'Añadir elemento',
  'layers.element.remove': 'Quitar',
  'layers.element.up': 'Traer adelante',
  'layers.element.down': 'Llevar atrás',
  'layers.element.pick': 'Señalarlo en la imagen',
  'layers.element.picking': 'Haz clic en el elemento sobre la imagen',
  'layers.element.picked': 'Marcado en la imagen',
  'layers.element.redo': 'Redibujar esta capa · 1 llamada',
  'layers.element.show': 'Mostrar u ocultar esta capa',
  'layers.background': 'Fondo',
  'layers.order.depth': 'Ordenar por profundidad',
  'layers.order.depthHint': 'Pone arriba el elemento marcado más cercano.',
  'layers.pick.needDepth': 'Calcula la profundidad para señalar elementos.',
  'layers.provider.google': 'Nano Banana 3',
  'layers.provider.googleHint':
    'Recomendado: capas de elementos con transparencia y fondo reparado con máscara.',
  'layers.provider.googleSet': 'Usar Nano Banana 3',
  'layers.provider.chatgpt': 'ChatGPT',
  'layers.provider.experimental': 'Experimental',
  'layers.provider.chatgptHint':
    'ChatGPT puede mover un elemento o ignorar la máscara. Compara la pila con el original.',
  'layers.provider.dryRun': 'Prueba en seco · sin proveedor ni transparencia',
  'layers.provider.unsupported': 'Elige Google, ChatGPT o Prueba en seco para crear capas.',
  'layers.action': {
    one: 'Crear capas · {count} llamada',
    other: 'Crear capas · {count} llamadas',
  },
  'layers.action.hint': {
    one: 'Gasta {count} llamada de imagen en {provider}: el fondo y una por elemento. Señalar, la pila y la exportación son locales y gratis.',
    other:
      'Gasta {count} llamadas de imagen en {provider}: el fondo y una por elemento. Señalar, la pila y la exportación son locales y gratis.',
  },
  'layers.cancel': 'Detener',
  'layers.running': 'Dibujando {layer} · {done} de {total}…',
  'layers.done': 'Capas listas. Cada una está también en tu Biblioteca.',
  'layers.export.zip': 'Descargar capas (ZIP)',
  'layers.export.hint': 'Un PNG por capa, la pila y layers.json con el orden.',
  'layers.view.stack': 'Pila',
  'layers.view.layers': 'Capas',
  'layers.view.original': 'Original',
  'layers.view.empty': 'Adjunta una imagen para separarla en capas.',
  'layers.view.notMade': 'Aún sin crear',
  'layers.error': 'Capas: {message}',
};
