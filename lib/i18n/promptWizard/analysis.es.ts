import type { analysisEn } from './analysis.en';
import type { ModuleDictionary } from './types';

export const analysisEs: ModuleDictionary<typeof analysisEn> = {
  'promptWizard.analysis.overlay.title': 'Analizando con {agent}',
  'promptWizard.analysis.overlay.aria': 'Análisis de {name}',
  'promptWizard.analysis.overlay.ariaNoName': 'Análisis en curso',
  'promptWizard.analysis.overlay.hint':
    'Puede tardar un minuto o más. El informe se guarda cuando esté listo.',
  'promptWizard.analysis.overlay.elapsed': '{seconds} s',
  'promptWizard.analysis.overlay.cancel': 'Cancelar',
  'promptWizard.analysis.overlay.progress': 'Progreso',
  'promptWizard.analysis.overlay.log': 'Registro del análisis',
  'promptWizard.analysis.overlay.previewAlt': 'Referencia en análisis',
  'promptWizard.analysis.overlay.previewLoading': 'Cargando vista previa…',
  'promptWizard.analysis.step.waiting': 'Esperando a {agent}',
  'promptWizard.analysis.step.saving': 'Guardando el informe validado',
  'promptWizard.analysis.status.working': 'Trabajando',
  'promptWizard.analysis.status.saving': 'Guardando',
  'promptWizard.analysis.toast.needImage': 'Primero carga una imagen.',
  'promptWizard.analysis.toast.agentNotReady':
    'Comprueba que el agente elegido esté disponible y con la sesión iniciada.',
  'promptWizard.analysis.toast.modelMissing': 'Elige un modelo de visión local que esté instalado.',
  'promptWizard.analysis.toast.done': 'Análisis completado.',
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
  'promptWizard.analysis.view.savedLine': '{name} · Imagen guardada en la biblioteca local',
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
  'promptWizard.analysis.upload.limit': 'Las imágenes grandes se ajustan a 2560 px.',
  'promptWizard.analysis.upload.canvas': 'No se pudo procesar la imagen.',
  'promptWizard.analysis.upload.failed': 'No se pudo cargar el archivo.',
  'promptWizard.analysis.upload.change': 'Cambiar imagen de referencia',
  'promptWizard.analysis.upload.drop': 'Suelta la imagen aquí',
  'promptWizard.analysis.upload.pick': 'Selecciona o arrastra una imagen',
};
