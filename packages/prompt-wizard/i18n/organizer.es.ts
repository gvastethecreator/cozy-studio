import type { organizerEn } from './organizer.en';
import type { ModuleDictionary } from './types';

export const organizerEs: ModuleDictionary<typeof organizerEn> = {
  'promptWizard.organizer.title': 'Cozy Organizer',
  'promptWizard.organizer.help':
    'Propone etiquetas y colecciones, te las muestra para revisar y no cambia nada hasta que aplicas. Nunca mueve, archiva ni borra imágenes, y cada corrida se puede deshacer.',
  'promptWizard.organizer.close': 'Cerrar Cozy Organizer',
  'promptWizard.organizer.scope': 'Alcance',
  'promptWizard.organizer.scope.selection': 'Selección ({count})',
  'promptWizard.organizer.scope.unorganized': 'Sin organizar',
  'promptWizard.organizer.scope.full': 'Todas las imágenes',
  'promptWizard.organizer.workspaces': 'Espacios de trabajo',
  'promptWizard.organizer.workspaces.all': 'Todos',
  'promptWizard.organizer.guidance': 'Indicaciones (opcional)',
  'promptWizard.organizer.guidance.placeholder': 'p. ej. separa props y personajes',
  'promptWizard.organizer.engine': 'Cómo',
  'promptWizard.organizer.engine.agent': 'Agente',
  'promptWizard.organizer.engine.agentHint':
    '{agent} mira las imágenes en lotes de 12. Usa el uso de tu agente.',
  'promptWizard.organizer.engine.suggest': 'Sugerir',
  'promptWizard.organizer.engine.suggestHint':
    'Gratis. Solo lee prompts y resúmenes del Wizard, así que las imágenes sin texto no cambian.',
  'promptWizard.organizer.start.agent': 'Iniciar corrida con agente',
  'promptWizard.organizer.start.suggest': 'Sugerir un plan',
  'promptWizard.organizer.confirm.title': '¿Iniciar la corrida con agente?',
  'promptWizard.organizer.confirm.body': {
    one: '{count} imagen en {batches} lote, con {agent}.',
    other: '{count} imágenes en {batches} lotes, con {agent}.',
  },
  'promptWizard.organizer.confirm.truncated':
    'El alcance tiene más imágenes; esta corrida cubre las primeras {max}.',
  'promptWizard.organizer.confirm.start': 'Iniciar',
  'promptWizard.organizer.confirm.cancel': 'Volver',
  'promptWizard.organizer.agentNotReady':
    'El agente de análisis no está listo. Elige uno en Ajustes.',
  'promptWizard.organizer.plans': 'Planes recientes',
  'promptWizard.organizer.plans.empty': 'Aún no hay planes.',
  'promptWizard.organizer.plan.meta': '{groups} grupos · {images} imágenes',
  'promptWizard.organizer.plan.agentSource': 'Plan del agente',
  'promptWizard.organizer.plan.suggestSource': 'Sugerir',
  'promptWizard.organizer.plan.mcpSource': 'Agente MCP',
  'promptWizard.organizer.status.analyzing': 'Analizando',
  'promptWizard.organizer.status.pending_review': 'Listo para revisar',
  'promptWizard.organizer.status.confirmed': 'Confirmado',
  'promptWizard.organizer.status.applying': 'Aplicando',
  'promptWizard.organizer.status.applied': 'Aplicado',
  'promptWizard.organizer.status.undone': 'Deshecho',
  'promptWizard.organizer.status.partially_undone': 'Deshecho en parte',
  'promptWizard.organizer.status.failed': 'Detenido',
  'promptWizard.organizer.status.cancelled': 'Cancelado',
  'promptWizard.organizer.empty.title': 'Elige un alcance y empieza',
  'promptWizard.organizer.progress': 'Lote {done} de {total}',
  'promptWizard.organizer.progress.merging': 'Unificando nombres',
  'promptWizard.organizer.progress.reading': 'Preparando hojas de contacto',
  'promptWizard.organizer.progress.elapsed': '{seconds} s',
  'promptWizard.organizer.cancelRun': 'Cancelar corrida',
  'promptWizard.organizer.summary.scanned': '{count} revisadas',
  'promptWizard.organizer.summary.truncated':
    'Alcance cortado en {count} imágenes: corre otra vez para el resto.',
  'promptWizard.organizer.summary.skipped': '{count} fuera',
  'promptWizard.organizer.summary.unchanged': '{count} sin cambios',
  'promptWizard.organizer.noGroups': 'No hay nada que cambiar en este alcance.',
  'promptWizard.organizer.group.collection': 'Nombre de la colección',
  'promptWizard.organizer.group.collectionPlaceholder': 'Sin colección (solo etiquetas)',
  'promptWizard.organizer.group.include': 'Incluir este grupo',
  'promptWizard.organizer.group.images': {
    one: '{count} imagen',
    other: '{count} imágenes',
  },
  'promptWizard.organizer.group.removeTag': 'Quitar la etiqueta {tag}',
  'promptWizard.organizer.group.addTag': 'Añadir etiqueta',
  'promptWizard.organizer.group.tagPlaceholder': '+ etiqueta',
  'promptWizard.organizer.image.legend':
    'Cada imagen recibe las etiquetas de su fila: las suyas en negrita y después las del grupo.',
  'promptWizard.organizer.image.excluded': 'Fuera de este plan',
  'promptWizard.organizer.image.noTags': 'Solo la colección, sin etiquetas',
  'promptWizard.organizer.group.showAll': 'Ver las {count}',
  'promptWizard.organizer.group.showLess': 'Ver menos',
  'promptWizard.organizer.group.excludeImage': 'Dejar fuera esta imagen',
  'promptWizard.organizer.group.includeImage': 'Incluir esta imagen',
  'promptWizard.organizer.footer.ready':
    '{images} imágenes · {collections} colecciones · {tags} etiquetas',
  'promptWizard.organizer.footer.applied': {
    one: 'Aplicado en {count} cambio. Deshacer revierte toda la corrida.',
    other: 'Aplicado en {count} cambios. Deshacer revierte toda la corrida.',
  },
  'promptWizard.organizer.footer.undone': 'Se revirtieron todos los cambios de esta corrida.',
  'promptWizard.organizer.footer.partiallyUndone': {
    one: 'Revertido, salvo {count} cambio cuyo historial Studio ya no guarda.',
    other: 'Revertido, salvo {count} cambios cuyo historial Studio ya no guarda.',
  },
  'promptWizard.organizer.footer.interruptedApply':
    'Studio se detuvo mientras aplicaba. Termina el resto o deshaz lo escrito.',
  'promptWizard.organizer.footer.interruptedAnalysis':
    'Studio se detuvo durante la corrida del agente. No se cambió nada.',
  'promptWizard.organizer.apply': 'Aplicar {count} imágenes',
  'promptWizard.organizer.retry': 'Terminar el resto',
  'promptWizard.organizer.undo': 'Deshacer corrida',
  'promptWizard.organizer.toast.applied': {
    one: 'Se organizó {count} imagen.',
    other: 'Se organizaron {count} imágenes.',
  },
  'promptWizard.organizer.toast.undone': 'Corrida del Organizer deshecha.',
  'promptWizard.organizer.error.load': 'No se pudieron cargar los planes del Organizer.',
  'promptWizard.organizer.error.invalidTag': 'Esa no es una etiqueta válida.',
  'promptWizard.library.error.planNotConfirmed': 'Confirma el plan en Studio antes de aplicarlo.',
  'promptWizard.library.error.organizerPlanStatus':
    'El plan no puede hacer eso en su estado actual.',
  'promptWizard.library.error.organizerTooManyImages':
    'Un plan puede cubrir hasta {max} imágenes; este tiene {count}. Reduce el alcance.',
  'promptWizard.library.error.organizerPlanStale':
    'La Biblioteca cambió desde la vista previa: {count} imágenes se movieron, fueron a la papelera o llegaron al límite de etiquetas y salieron del plan. Revísalo y aplica otra vez.',
  'promptWizard.library.error.organizerTooManyBatches':
    'Este plan necesita {count} cambios en un espacio; Studio puede deshacer hasta {max} como una corrida. Reduce el alcance o quita etiquetas.',
  'promptWizard.library.error.organizerApplyFailed':
    'Se detuvo al aplicar: {detail} Los lotes ya escritos se mantienen; termina el resto o deshaz la corrida.',
  'promptWizard.library.error.organizerNewerChange':
    'Primero hay que deshacer un cambio más reciente en este espacio (Cambios recientes en Etiquetas o Colecciones). No se revirtió nada.',
  'promptWizard.library.error.organizerBusy': 'Hay otro análisis o corrida del Organizer en curso.',
  'promptWizard.library.error.organizerNoImages': 'Ninguna imagen coincide con este alcance.',
};
