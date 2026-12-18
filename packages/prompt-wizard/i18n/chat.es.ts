import type { chatEn } from './chat.en';
import type { ModuleDictionary } from './types';

export const chatEs: ModuleDictionary<typeof chatEn> = {
  'promptWizard.chat.title': 'Chat del Wizard',
  'promptWizard.chat.open': 'Chat del Wizard',
  'promptWizard.chat.openHint':
    'Pregunta por una imagen, o pide prompts y variaciones. Las imágenes seleccionadas van con el chat.',
  'promptWizard.chat.newChat': 'Chat nuevo',
  'promptWizard.chat.close': 'Cerrar el chat',
  'promptWizard.chat.history': 'Chats',
  'promptWizard.chat.historyEmpty': 'Todavía no hay chats.',
  'promptWizard.chat.deleteChat': 'Eliminar chat',
  'promptWizard.chat.turnActiveHint': 'Termina o rechaza el turno pendiente primero.',
  'promptWizard.chat.agent': 'Agente',
  'promptWizard.chat.agentHint':
    'El agente que responde en el chat. Un turno de texto con Claude usa el modelo de chat de Ajustes; un turno con imagen usa el modelo de análisis.',
  'promptWizard.chat.empty': 'Pregunta por una imagen, o describe los prompts que quieres.',
  'promptWizard.chat.placeholder': 'Pregunta, o describe lo que quieres…',
  'promptWizard.chat.send': 'Enviar',
  'promptWizard.chat.cancel': 'Detener',
  'promptWizard.chat.thinking': 'Pensando…',
  'promptWizard.chat.needsImage': 'Adjunta una imagen para esto, o elige Prompts.',
  'promptWizard.chat.dismiss': 'Cerrar aviso',
  'promptWizard.chat.intent.ask': 'Preguntar a la imagen',
  'promptWizard.chat.intent.askHint': 'Una pregunta sobre la imagen adjunta.',
  'promptWizard.chat.intent.prompts': 'Prompts',
  'promptWizard.chat.intent.promptsHint':
    'Prompts escritos a partir de tus palabras. Funciona sin imagen.',
  'promptWizard.chat.intent.variations': 'Variaciones',
  'promptWizard.chat.intent.variationsHint':
    'Variantes del prompt de la imagen adjunta, cada una cambia una cosa que nombras.',
  'promptWizard.chat.intent.video': 'Video',
  'promptWizard.chat.intent.videoHint': 'Un prompt de video por tarjeta, desde tus palabras.',
  'promptWizard.chat.context.image': 'Imagen',
  'promptWizard.chat.context.prompt': 'Prompt',
  'promptWizard.chat.context.remove': 'Quitar {name}',
  'promptWizard.chat.context.addStyle': 'Estilo',
  'promptWizard.chat.context.addStyleHint':
    'Añade un estilo para los prompts. Solo su nombre va al agente; Usar en Crear aplica el estilo.',
  'promptWizard.chat.card.copy': 'Copiar',
  'promptWizard.chat.card.copied': 'Copiado',
  'promptWizard.chat.card.save': 'Guardar',
  'promptWizard.chat.card.saveHint': 'Guarda este prompt en el estante de Prompts.',
  'promptWizard.chat.card.saved': 'Guardado',
  'promptWizard.chat.card.useInCreate': 'Usar en Crear',
  'promptWizard.chat.card.useInCreateHint':
    'Pone este prompt en la caja de Crear, con las imágenes del chat como referencias si las hay.',
  'promptWizard.chat.card.variationHint':
    'Abre Crear con los ajustes de la imagen original y este prompt.',
  'promptWizard.chat.card.noCreate': 'Crear no está abierto en esta página.',
  'promptWizard.chat.card.axis': 'Cambia: {axis}',
  'promptWizard.chat.credits.title': '¿Usar créditos de ChatGPT?',
  'promptWizard.chat.credits.body':
    'La ventana de uso se agotó. Este turno puede gastar créditos de ChatGPT (saldo {balance}).',
  'promptWizard.chat.credits.unknown':
    'Studio no puede leer el uso de ChatGPT ahora. Este turno puede gastar créditos.',
  'promptWizard.chat.credits.unlimited': 'ilimitado',
  'promptWizard.chat.credits.confirm': 'Usar créditos en este turno',
  'promptWizard.chat.credits.decline': 'Ahora no',
  'promptWizard.chat.mascot.idle': 'El Wizard está listo',
  'promptWizard.chat.mascot.listening': 'El Wizard escucha',
  'promptWizard.chat.mascot.thinking': 'El Wizard está pensando',
  'promptWizard.chat.mascot.waiting': 'El Wizard espera al agente',
  'promptWizard.chat.mascot.answering': 'El Wizard está respondiendo',
  'promptWizard.chat.mascot.done': 'El Wizard respondió',
  'promptWizard.chat.mascot.saved': 'Guardado',
  'promptWizard.chat.mascot.needs-you': 'El Wizard te necesita',
  'promptWizard.chat.mascot.error': 'El turno falló',
  'promptWizard.chat.mascot.cancelled': 'El turno se detuvo',
  'promptWizard.chat.mascot.offline': 'No hay ningún agente listo',
};
