import type { analysisEn } from './analysis.en';
import type { ModuleDictionary } from './types';

export const analysisEs: ModuleDictionary<typeof analysisEn> = {
  'promptWizard.analysis.overlay.cancel': 'Cancelar',
  'promptWizard.analysis.step.waiting': 'Esperando a {agent}',
  'promptWizard.analysis.step.saving': 'Guardando el informe validado',
  'promptWizard.analysis.status.working': 'Trabajando',
  'promptWizard.analysis.status.saving': 'Guardando',
  'promptWizard.analysis.toast.needImage': 'Primero carga una imagen.',
  'promptWizard.analysis.toast.agentNotReady':
    'Comprueba que el agente elegido esté disponible y con la sesión iniciada.',
  'promptWizard.analysis.toast.modelMissing': 'Elige un modelo de visión local que esté instalado.',
  'promptWizard.analysis.toast.done': 'Análisis completado.',
  'promptWizard.analysis.toast.openBreakdown': 'Abrir desglose',
  'promptWizard.analysis.batch.title': {
    one: '¿Analizar {count} imagen?',
    other: '¿Analizar {count} imágenes?',
  },
  'promptWizard.analysis.batch.body': {
    one: 'Prompt Wizard abre una sesión para la imagen y {agent} la analiza. El análisis usa tu cuenta de {agent}.',
    other:
      'Prompt Wizard abre una sesión para cada imagen y {agent} las analiza de una en una en segundo plano. Cada análisis usa tu cuenta de {agent}.',
  },
  'promptWizard.analysis.batch.capped':
    'Un lote admite hasta {max} imágenes: hay {total} seleccionadas, así que solo entran las primeras {max}.',
  'promptWizard.analysis.batch.confirm': {
    one: 'Analizar imagen',
    other: 'Analizar {count} imágenes',
  },
  'promptWizard.analysis.batch.stopped': {
    one: 'El análisis por lotes se detuvo. {count} imagen no se analizó; su sesión espera en el proyecto.',
    other:
      'El análisis por lotes se detuvo. {count} imágenes no se analizaron; sus sesiones esperan en el proyecto.',
  },
  'promptWizard.analysis.error.title': 'El análisis no terminó',
  'promptWizard.analysis.error.generic': 'El análisis falló.',
  'promptWizard.analysis.error.timeout': '{agent} no respondió a tiempo.',
  'promptWizard.analysis.error.retry': 'Reintentar',
  'promptWizard.analysis.error.dismiss': 'Cerrar',
  'promptWizard.analysis.newSession.title': '¿Crear una sesión nueva?',
  'promptWizard.analysis.newSession.body':
    'Esta sesión ya tiene un informe. La imagen nueva se abre en otra sesión y esta se queda como está.',
  'promptWizard.analysis.newSession.confirm': 'Crear sesión nueva',
  'promptWizard.analysis.newSession.cancel': 'Cancelar',
  'promptWizard.analysis.newSession.created': 'Sesión nueva creada con la imagen.',
  'promptWizard.analysis.view.modelMissing': 'Elige un modelo local para analizar.',
  'promptWizard.analysis.view.ready':
    'El agente recibe esta imagen y tus instrucciones. El informe se guarda en este proyecto.',
  'promptWizard.analysis.view.notReady':
    'Comprueba que el agente admita imágenes y que hayas iniciado sesión en él.',
  'promptWizard.analysis.view.analyzing': 'Analizando…',
  'promptWizard.analysis.view.analyzeAgain': 'Analizar de nuevo',
  'promptWizard.analysis.view.analyze': 'Analizar imagen',
  'promptWizard.analysis.view.checkAgents': 'Comprobar agentes',
  'promptWizard.analysis.view.closeOptions': 'Cerrar opciones del informe',
  'promptWizard.analysis.view.openOptions': 'Opciones del informe',
  'promptWizard.analysis.view.ingestTitle': 'Analizar una imagen',
  'promptWizard.analysis.view.ingestBody':
    'Sube una referencia, elige un agente y crea prompts para generar en Cozy Studio.',
  'promptWizard.analysis.view.referenceCaption': 'Imagen de referencia',
  'promptWizard.analysis.view.referenceAlt': 'Referencia para analizar',
  'promptWizard.analysis.view.savedLine': '{name} · Imagen en la Biblioteca de Cozy',
  'promptWizard.analysis.view.prepTitle': 'Crear informe y prompts',
  'promptWizard.analysis.view.prepBody':
    'Elige el agente de esta sesión. Puedes ajustar el formato y los detalles antes de empezar.',
  'promptWizard.analysis.view.prepFooter':
    'Después podrás editar los prompts y enviar la referencia a Cozy Studio desde cada resultado.',
  'promptWizard.analysis.view.reportTitle': 'Informe técnico',
  'promptWizard.analysis.view.analyzedAlt': 'Referencia analizada',
  'promptWizard.analysis.view.reanalyze': 'Volver a analizar',
  'promptWizard.analysis.view.promptsTitle': 'Prompts para generar',
  'promptWizard.analysis.view.promptsHint':
    'Revisa un prompt y abre Cozy Studio desde su tarjeta para generar con tu referencia.',
  'promptWizard.analysis.view.reportResize': 'Ajustar el ancho de la columna del informe',
  'promptWizard.analysis.view.gridLayout': 'Cuadrícula',
  'promptWizard.analysis.view.listLayout': 'Lista',
  'promptWizard.analysis.view.promptChanged': 'El prompt cambió en otra ventana o agente.',
  'promptWizard.analysis.upload.video':
    'Prompt Wizard analiza imágenes. Elige una imagen, no un video.',
  'promptWizard.analysis.upload.attach': 'Adjuntar archivo',
  'promptWizard.analysis.upload.processing': 'Procesando archivo…',
  'promptWizard.analysis.upload.preview': 'Vista previa',
  'promptWizard.analysis.upload.noImage': 'Sin imagen',
  'promptWizard.analysis.upload.limit': 'Las imágenes grandes se ajustan a 2560 px.',
  'promptWizard.analysis.upload.canvas': 'No se pudo procesar la imagen.',
  'promptWizard.analysis.upload.failed': 'No se pudo cargar el archivo.',
  'promptWizard.analysis.upload.change': 'Cambiar imagen de referencia',
  'promptWizard.analysis.upload.drop': 'Suelta la imagen aquí',
  'promptWizard.analysis.upload.pick': 'Selecciona o arrastra una imagen',
  // Flujo de análisis.
  'promptWizard.flow.sessionAgent': 'Agente de esta sesión',
  'promptWizard.flow.idle.status': 'Listo',
  'promptWizard.flow.idle.step': 'Sin análisis activo',
  'promptWizard.flow.start.status': 'Preparando',
  'promptWizard.flow.start.step': 'Preparando la solicitud',
  'promptWizard.flow.log.start': 'Preparando la imagen y la solicitud de análisis.',
  'promptWizard.flow.log.image':
    'Imagen enviada al agente: {size}{sent} (original guardado {original}).',
  'promptWizard.flow.log.phase': '{phase} ({seconds} s)',
  'promptWizard.flow.abort.replaced': 'Sustituido por un nuevo análisis.',
  'promptWizard.flow.abort.timedOut': 'El análisis superó su plazo.',
  'promptWizard.flow.abort.cancelled': 'Análisis cancelado.',
  'promptWizard.flow.outcome.completed.status': 'Completado',
  'promptWizard.flow.outcome.completed.step': 'Guardado localmente',
  'promptWizard.flow.outcome.cancelled.status': 'Cancelado',
  'promptWizard.flow.outcome.cancelled.step': 'Cancelado por ti',
  'promptWizard.flow.outcome.timed_out.status': 'Tiempo agotado',
  'promptWizard.flow.outcome.timed_out.step': 'El agente no respondió a tiempo',
  'promptWizard.flow.outcome.failed.status': 'Error',
  'promptWizard.flow.outcome.failed.step': 'El análisis no terminó',
  'promptWizard.flow.phase.preparing': 'Preparando la imagen',
  'promptWizard.flow.phase.starting': 'Iniciando {agent}',
  'promptWizard.flow.phase.thinking': 'Pensando',
  'promptWizard.flow.phase.writing': 'Escribiendo el informe',
  'promptWizard.flow.engine.waiting_gpu': 'Esperando la GPU',
  'promptWizard.flow.engine.waiting_comfy': 'Esperando la GPU (ComfyUI está generando)',
  'promptWizard.flow.engine.loading': 'Cargando el modelo',
  'promptWizard.flow.engine.skipWait': 'Analizar sin esperar',
  'promptWizard.flow.engine.skipWaitHint':
    'Carga el modelo ahora junto a lo que ocupa la GPU. Puede ir más lento y los dos pueden competir por la memoria.',
  'promptWizard.flow.overlay.limit': 'Se detiene a los {limit} si el agente no ha respondido.',
  'promptWizard.flow.reason.checking': 'Comprobando los agentes…',
  'promptWizard.flow.reason.notChecked':
    'Los agentes aún no se han comprobado. Compruébalos o usa el intercambio manual.',
  'promptWizard.flow.reason.notDetected':
    '{agent} no está instalado o Cozy no lo encuentra. Instálalo y vuelve a comprobar.',
  'promptWizard.flow.reason.unsupported':
    'Esta versión de {agent} no es compatible. Actualízala y vuelve a comprobar.',
  'promptWizard.flow.reason.noImage': '{agent} no acepta imágenes, así que no puede analizar una.',
  'promptWizard.flow.reason.signIn':
    '{agent} necesita que inicies sesión. Ejecuta claude en una terminal, inicia sesión y vuelve a comprobar.',
  'promptWizard.flow.reason.authUnverified':
    'Cozy no pudo confirmar la sesión de {agent}. Revísala en una terminal y vuelve a comprobar.',
  'promptWizard.flow.reason.acpError':
    '{agent} no respondió como se esperaba. Comprueba que esté al día y vuelve a comprobar.',
  'promptWizard.flow.reason.generic': '{agent} no está listo para analizar.',
  'promptWizard.flow.reason.useManual': 'Usar intercambio manual',
  'promptWizard.flow.exchange.locked':
    'Los pasos 2 y 3 se abren cuando el paquete o las instrucciones están listos.',
  'promptWizard.flow.error.ran': 'Estuvo en marcha {time} antes de detenerse.',
  'promptWizard.flow.error.retryLighter': 'Reintentar con menos esfuerzo',
  'promptWizard.flow.error.retryLonger': 'Reintentar con más tiempo ({limit})',
  'promptWizard.flow.error.network':
    'Cozy Studio no respondió. Comprueba que esté abierto y vuelve a intentar.',
  'promptWizard.flow.error.timeout':
    '{agent} no respondió a tiempo. Reintenta con menos esfuerzo o más tiempo, o usa el intercambio manual.',
  'promptWizard.flow.error.cancelled': 'El análisis se canceló antes de terminar.',
  'promptWizard.flow.error.launch':
    'Cozy no pudo iniciar {agent}. Comprueba que esté instalado y al día.',
  'promptWizard.flow.error.process':
    '{agent} se detuvo antes de terminar. Reintenta o revísalo en su propia terminal.',
  'promptWizard.flow.error.signIn':
    '{agent} necesita que inicies sesión. Hazlo desde su terminal y reintenta.',
  'promptWizard.flow.error.authUnverified':
    'Cozy no pudo confirmar la sesión de {agent}. Revísala en su terminal y reintenta.',
  'promptWizard.flow.error.rateLimited':
    '{agent} informó un límite de uso. Reintenta cuando tu cuenta tenga margen otra vez.',
  'promptWizard.flow.error.imageRejected':
    '{agent} no pudo leer esta imagen. No se guardó ningún análisis.',
  'promptWizard.flow.error.imageTooLarge': 'La imagen es demasiado grande para enviarla al agente.',
  'promptWizard.flow.error.imageMissing':
    'Esta imagen ya no está en la Biblioteca. Vuelve a añadirla para analizarla.',
  'promptWizard.flow.error.toolActivity':
    '{agent} intentó usar herramientas o automatizaciones, que Prompt Wizard no permite.',
  'promptWizard.flow.error.protocol':
    '{agent} usa un protocolo que Prompt Wizard no admite. Actualízalo y reintenta.',
  'promptWizard.flow.error.acpImage': '{agent} no anuncia soporte de imagen. No se envió nada.',
  'promptWizard.flow.error.noReport':
    '{agent} terminó sin un informe válido. Reintenta o usa el intercambio manual.',
  'promptWizard.flow.error.codex': 'Cozy no entregó su Codex, así que no se analizó nada.',
  'promptWizard.flow.error.ollamaDown':
    'Ollama no responde. Inícialo con ollama serve o abre la aplicación, y reintenta.',
  'promptWizard.flow.error.ollamaModel':
    'Elige un modelo de visión local instalado en Ajustes → Prompt Wizard.',
  'promptWizard.flow.error.engineFailed':
    'El motor del modelo local se detuvo o no arrancó. Reintenta; si vuelve a fallar, revisa el motor en Ajustes → Prompt Wizard → Modelo local.',
  'promptWizard.flow.error.engineNoMemory':
    'No hay memoria libre suficiente en la GPU o en el sistema para cargar el modelo local. Cierra lo que la usa, o libera la GPU en Ajustes, y reintenta.',
  'promptWizard.flow.error.busy': 'Hay otro análisis en curso. Espera a que termine y reintenta.',
  'promptWizard.flow.error.manual':
    '{agent} usa intercambio manual. Exporta el paquete e importa su informe.',
  'promptWizard.flow.error.invalid': 'La solicitud no es válida para {agent}.',
  'promptWizard.flow.error.shuttingDown':
    'Cozy Studio se está cerrando. Ábrelo de nuevo y reintenta.',
  'promptWizard.flow.error.chatgptExhausted':
    'El uso de ChatGPT se agotó hasta que se reinicie la ventana. Elige otro agente o espera.',
  'promptWizard.flow.error.chatgptStopped':
    'La ventana de uso se agotó y los Ajustes de Studio indican no gastar créditos de ChatGPT. Elige otro agente o espera.',

  'promptWizard.contract.error.noTransport': 'Este agente no tiene conexión de análisis.',
  'promptWizard.contract.error.invalidProvider': 'El agente elegido no es válido.',
  'promptWizard.contract.error.invalidSession': 'Elige primero una sesión local.',
  'promptWizard.contract.error.invalidScopeInput':
    'Falta la parte que analizar o es demasiado larga.',
  'promptWizard.contract.error.invalidVariants': 'La selección de variantes no es válida.',
  'promptWizard.contract.error.invalidCount': 'El número de prompts debe ir de 1 a 24.',
  'promptWizard.contract.error.invalidAspectRatio': 'La proporción de la imagen no es válida.',
  'promptWizard.contract.error.invalidFormat': 'El formato elegido no es válido.',
  'promptWizard.contract.error.instructionTooLong':
    'Las instrucciones son demasiado largas. Acorta las instrucciones propias.',
  'promptWizard.contract.error.unsupportedMedia':
    'El análisis admite imágenes JPEG, PNG, WebP y GIF. El video no se admite aquí.',
  'promptWizard.contract.error.invalidImage': 'Los datos de la imagen no son válidos.',
  'promptWizard.contract.error.imageTooLarge': 'La imagen pesa más de 8 MiB.',
  'promptWizard.contract.error.imageTypeMismatch':
    'El contenido de la imagen no coincide con su tipo declarado.',
  'promptWizard.contract.error.alreadyImported':
    'Este paquete ya se importó. Prepara otro para un análisis nuevo.',
  'promptWizard.contract.error.outdatedPackage':
    'Este paquete usa un formato de informe anterior. Prepara un paquete nuevo.',
  'promptWizard.contract.error.scopeMismatch': 'Esta respuesta es de otro tipo de paquete.',
  'promptWizard.contract.error.notJson': 'Importa el documento JSON completo, sin texto adicional.',
  'promptWizard.contract.error.notObject': 'El informe debe ser un objeto JSON.',
  'promptWizard.contract.error.requestMismatch':
    'Esta respuesta es de otra solicitud, otra imagen u otra versión del contrato.',
  'promptWizard.contract.error.packageTooLarge': 'El paquete supera el límite permitido.',
  'promptWizard.contract.error.invalidFileName': 'El paquete tiene un nombre de archivo no válido.',
  'promptWizard.contract.error.reportInvalid': 'El informe no cumple el contrato ({detail}).',
};
