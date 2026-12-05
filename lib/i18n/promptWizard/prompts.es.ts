import type { promptsEn } from './prompts.en';
import type { ModuleDictionary } from './types';

export const promptsEs: ModuleDictionary<typeof promptsEn> = {
  'promptWizard.generate.region': 'Generar con Cozy Studio',
  'promptWizard.generate.checking': 'Comprobando Cozy…',
  'promptWizard.generate.ready': 'Listo para generar',
  'promptWizard.generate.checkAgain': 'Volver a comprobar',
  'promptWizard.generate.status.pending': 'Guardada, sin enviar',
  'promptWizard.generate.status.unknown': 'Sin confirmar',
  'promptWizard.generate.status.rejected': 'No aceptada',
  'promptWizard.generate.status.queued': 'En cola',
  'promptWizard.generate.status.running': 'Generando',
  'promptWizard.generate.status.needs_review': 'Pendiente de revisar en Jobs',
  'promptWizard.generate.status.completed': 'Hecha',
  'promptWizard.generate.status.partial': 'Hecha en parte',
  'promptWizard.generate.status.failed': 'Falló',
  'promptWizard.generate.status.cancelled': 'Cancelada',
  'promptWizard.generate.results': { one: '{count} imagen', other: '{count} imágenes' },
  'promptWizard.generate.provider': 'Proveedor de imagen',
  'promptWizard.generate.providerMissing': '{name} — no disponible',
  'promptWizard.generate.providerNotSetUp': '{name} — sin configurar',
  'promptWizard.generate.summary': '{ratio} · {size} · 1 imagen',
  'promptWizard.generate.useReference': 'Usar la imagen analizada como referencia',
  'promptWizard.generate.promptChanged':
    'La prompt cambió. Esta solicitud conserva el texto que envió.',
  'promptWizard.generate.needsReview': 'Abre el trabajo en Jobs y termina su revisión.',
  'promptWizard.generate.generate': 'Generar en Cozy',
  'promptWizard.generate.generateAnother': 'Generar otra',
  'promptWizard.generate.retry': 'Reintentar la misma solicitud',
  'promptWizard.generate.cancel': 'Cancelar',
  'promptWizard.generate.showInJobs': 'Ver en Jobs',
  'promptWizard.generate.details': 'Detalles',
  'promptWizard.generate.refresh': 'Actualizar estado',
  'promptWizard.generate.requestId': 'Solicitud',
  'promptWizard.generate.jobIds': 'Trabajos',
  'promptWizard.generate.openImage': 'Abrir la imagen {index} en el visor',
  'promptWizard.generate.imageAlt': 'Imagen generada en Cozy',
  'promptWizard.generate.imageLoading': 'Cargando imagen…',
  'promptWizard.generate.imageMissing': 'Esta imagen ya no está en la Biblioteca.',
  'promptWizard.generate.asReference': 'Referencia',
  'promptWizard.generate.moreResults': 'Hay más imágenes de esta solicitud en la Biblioteca.',
  'promptWizard.generate.error.invalid_request':
    'La solicitud no es válida. Revisa la prompt y las opciones.',
  'promptWizard.generate.error.rejected':
    'Cozy no aceptó la solicitud. Revisa la prompt, las opciones y el proveedor.',
  'promptWizard.generate.error.conflict':
    'Cozy tiene otra solicitud con esta identidad. Actualiza su estado.',
  'promptWizard.generate.error.not_found': 'Cozy no encontró esta solicitud.',
  'promptWizard.generate.error.unavailable': 'Cozy Studio no responde.',
  'promptWizard.generate.error.uncertain':
    'Puede que Cozy aceptara la solicitud. Actualiza su estado o reintenta la misma solicitud.',
  'promptWizard.generate.error.cancelled': 'La acción se detuvo antes de terminar.',
  'promptWizard.generate.error.invalid_response':
    'Cozy envió una respuesta que Prompt Wizard no entiende. Actualiza el estado.',
  'promptWizard.generate.error.http_error':
    'Cozy devolvió un error. Revisa Jobs antes de volver a generar.',
  'promptWizard.generate.error.save': 'No se pudo guardar la solicitud. No se envió nada.',
  'promptWizard.generate.error.invalidLink':
    'La solicitud guardada no es válida. Revísala en Jobs antes de volver a generar.',
};
