import type { scopedEn } from './scoped.en';
import type { ModuleDictionary } from './types';

export const scopedEs: ModuleDictionary<typeof scopedEn> = {
  'promptWizard.scoped.title.element': 'Prompt de una pieza (intercambio manual)',
  'promptWizard.scoped.title.style': 'Campos del estilo (intercambio manual)',
  'promptWizard.scoped.title.comparison': 'Comparación (intercambio manual)',
  'promptWizard.scoped.intro':
    'Esta sesión usa intercambio manual. Descarga el paquete o copia las instrucciones, dáselas a tu agente y pega aquí su respuesta en JSON.',
  'promptWizard.scoped.cancel': 'Cancelar',
  'promptWizard.report.elements.promptHint': 'Déjalo vacío y el agente lo escribe para esta pieza.',
  'promptWizard.report.elements.asking': 'Pidiendo el prompt al agente…',
  'promptWizard.report.elements.ask': 'Pedir al agente',
  'promptWizard.report.elements.askFailed':
    'El agente no escribió el prompt: {reason} Puedes escribirlo tú o pedirlo otra vez.',
};
