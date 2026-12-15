import type { shellEn } from './shell.en';
import type { ModuleDictionary } from './types';

export const shellEs: ModuleDictionary<typeof shellEn> = {
  'promptWizard.shell.loadingTool': 'Preparando herramienta…',
  'promptWizard.shell.inspectorResize': 'Ajustar el ancho del inspector de Prompt Wizard',
  'promptWizard.shell.opening': 'Abriendo…',
  'promptWizard.shell.sessionCreateFailed': 'No se pudo crear la sesión. Inténtalo de nuevo.',
  'promptWizard.shell.inboxName': 'Sin proyecto',
  'promptWizard.shell.newProjectName': 'Nuevo proyecto',
  'promptWizard.shell.appearance.toCarbon': 'Cambiar a Carbon',
  'promptWizard.shell.appearance.toPaper': 'Cambiar a Paper',

  'promptWizard.shell.bar.label': 'Prompt Wizard',
  'promptWizard.shell.bar.route': 'Dónde estás',
  'promptWizard.shell.bar.projects': 'Proyectos',
  'promptWizard.shell.bar.prompts': 'Prompts',
  'promptWizard.shell.bar.trash': 'Papelera',
  'promptWizard.shell.bar.settings': 'Ajustes',
  'promptWizard.shell.bar.settingsLabel': 'Abrir los ajustes de Prompt Wizard',
  'promptWizard.shell.bar.shortcuts': 'Atajos de teclado',
  'promptWizard.shell.bar.inspectorOpen': 'Abrir inspector',
  'promptWizard.shell.bar.inspectorClose': 'Cerrar inspector',
  'promptWizard.shell.bar.untitledProject': 'Proyecto sin nombre',
  'promptWizard.shell.bar.untitledSession': 'Sesión sin nombre',

  'promptWizard.shell.welcome.title': 'Analiza referencias visuales',
  'promptWizard.shell.welcome.intro':
    'Extrae decisiones técnicas y crea prompts reutilizables a partir de tus imágenes.',
  'promptWizard.shell.welcome.dropTitle': 'Suelta o pega una imagen',
  'promptWizard.shell.welcome.dropBody':
    'Se abre una sesión con la imagen lista para analizar. También puedes pulsar para elegir un archivo.',
  'promptWizard.shell.welcome.dropActive': 'Suelta la imagen aquí',
  'promptWizard.shell.welcome.dropBusy': 'Preparando la imagen…',
  'promptWizard.shell.welcome.dropLabel': 'Suelta, pega o elige una imagen para analizar',
  'promptWizard.shell.welcome.dropNotImage':
    'Eso no es una imagen. Suelta un archivo PNG, JPG o WebP.',
  'promptWizard.shell.welcome.dropFailed': 'No se pudo leer la imagen.',
  'promptWizard.shell.welcome.createProject': 'Crear proyecto',
  'promptWizard.shell.welcome.createProjectBody': 'Agrupa sesiones, referencias y resultados.',
  'promptWizard.shell.welcome.emptyTitle': 'Todavía no hay proyectos',
  'promptWizard.shell.welcome.emptyBody':
    'Crea uno para conservar análisis y prompts relacionados.',
  'promptWizard.shell.welcome.openProject': 'Abrir proyecto {name}',
  'promptWizard.shell.welcome.trashProject': 'Mover {name} a la papelera',
  'promptWizard.shell.welcome.confirmTrash.title': 'Mover proyecto a la papelera',
  'promptWizard.shell.welcome.confirmTrash.body':
    '«{name}» y sus sesiones van a la papelera. Puedes restaurarlos desde allí.',
  'promptWizard.shell.welcome.confirmTrash.confirm': 'Mover a la papelera',
  'promptWizard.shell.welcome.library.title': 'Analizar desde la Biblioteca',
  'promptWizard.shell.welcome.library.count': { one: 'Última {count}', other: 'Últimas {count}' },
  'promptWizard.shell.welcome.library.analyze': 'Analizar esta imagen de la Biblioteca',
  'promptWizard.shell.welcome.library.empty':
    'Aquí aparecen tus últimas imágenes de la Biblioteca. Haz clic en una para analizarla.',
  'promptWizard.shell.sessions': {
    one: '{count} sesión',
    other: '{count} sesiones',
  },

  'promptWizard.shell.confirm.cancel': 'Cancelar',

  'promptWizard.shell.project.nameLabel': 'Nombre del proyecto',
  'promptWizard.shell.project.editName': 'Editar nombre del proyecto',
  'promptWizard.shell.project.untitled': 'Proyecto sin nombre',
  'promptWizard.shell.project.defaultDescription':
    'Espacio de trabajo para análisis, referencias y prompts relacionados.',
  'promptWizard.shell.project.updated': 'Actualizado {date}',
  'promptWizard.shell.project.delete': 'Eliminar proyecto',
  'promptWizard.shell.project.deleteShort': 'Eliminar',
  'promptWizard.shell.project.deleteTitle': 'Mover proyecto a la papelera',
  'promptWizard.shell.project.deleteBody': {
    one: '«{name}» y su {count} sesión irán a la papelera. Podrás restaurarlo desde allí.',
    other: '«{name}» y sus {count} sesiones irán a la papelera. Podrás restaurarlo desde allí.',
  },
  'promptWizard.shell.project.deleteConfirm': 'Mover a la papelera',
  'promptWizard.shell.sessions.title': 'Sesiones',
  'promptWizard.shell.sessions.subtitle': 'Continúa un análisis o empieza uno nuevo.',
  'promptWizard.shell.sessions.new': 'Nueva sesión',
  'promptWizard.shell.sessions.empty':
    'Todavía no hay sesiones. Crea una para analizar una imagen.',
  'promptWizard.shell.sessions.open': 'Abrir sesión {name}',
  'promptWizard.shell.sessions.trash': 'Mover {name} a la papelera',
  'promptWizard.shell.sessions.kind': 'Imagen',
  'promptWizard.shell.sessions.analyzed': 'Análisis completado',

  'promptWizard.shell.rail.label': 'Proyectos y sesiones',
  'promptWizard.shell.rail.openProject': 'Abrir proyecto {name}',
  'promptWizard.shell.rail.openSession': 'Abrir sesión {name}',
  'promptWizard.shell.rail.newSession': 'Nueva sesión',
  'promptWizard.shell.rail.backToProjects': 'Volver a proyectos',

  'promptWizard.shell.trash.title': 'Papelera',
  'promptWizard.shell.trash.subtitle': {
    one: 'Los elementos se conservan {days} días · {count} en espera',
    other: 'Los elementos se conservan {days} días · {count} en espera',
  },
  'promptWizard.shell.trash.emptyAll': 'Vaciar papelera',
  'promptWizard.shell.trash.emptyAllTitle': 'Eliminar todo lo de la papelera',
  'promptWizard.shell.trash.emptyAllBody': 'Se elimina todo para siempre. No se puede deshacer.',
  'promptWizard.shell.trash.emptyTitle': 'La papelera está vacía',
  'promptWizard.shell.trash.emptyBody':
    'Los proyectos, sesiones e imágenes eliminados aparecen aquí antes de borrarse del todo.',
  'promptWizard.shell.trash.restore': 'Restaurar',
  'promptWizard.shell.trash.deleteForever': 'Eliminar {name} para siempre',
  'promptWizard.shell.trash.deleteTitle': 'Eliminar para siempre',
  'promptWizard.shell.trash.deleteBody':
    '«{name}» se eliminará para siempre. No podrás restaurarlo.',
  'promptWizard.shell.trash.deleteConfirm': 'Eliminar',
  'promptWizard.shell.trash.expiring': 'Por expirar',
  'promptWizard.shell.trash.expiresIn': 'Expira en {days} d',
  'promptWizard.shell.trash.unnamed': 'Sin nombre',
  'promptWizard.shell.trash.kind.WORKSPACE': 'Proyecto',
  'promptWizard.shell.trash.kind.SESSION': 'Sesión',

  'promptWizard.shell.library.opening': 'Abriendo la biblioteca…',
  'promptWizard.shell.library.failedTitle': 'No se pudo abrir la biblioteca',
  'promptWizard.shell.library.failed': 'No se pudo abrir la biblioteca local.',
  'promptWizard.shell.library.retry': 'Reintentar',
  'promptWizard.shell.errorBoundary.title': 'Error crítico',
  'promptWizard.shell.errorBoundary.fallback':
    'Ocurrió un error inesperado al dibujar la pantalla.',
  'promptWizard.shell.errorBoundary.reload': 'Recargar',
  'promptWizard.shell.shortcuts.title': 'Atajos de teclado',
  'promptWizard.shell.shortcuts.show': 'Mostrar atajos',
  'promptWizard.shell.shortcuts.closeDialog': 'Cerrar el diálogo activo',
  'promptWizard.shell.shortcuts.close': 'Cerrar la ayuda de atajos',
  'promptWizard.shell.media.noData': 'No hay datos ni URL de previsualización para esta imagen.',
  'promptWizard.shell.media.readFailed': 'No se pudo leer el archivo de la imagen.',
  'promptWizard.shell.media.fetchFailed': 'No se pudo cargar la imagen ({status}).',
  'promptWizard.shell.media.remoteFailed':
    'No se pudo procesar la imagen remota. Revisa la conexión o los permisos CORS.',
  'promptWizard.library.error.newerVersion':
    'La biblioteca la guardó una versión más nueva de Prompt Wizard. No se modificó.',
  'promptWizard.library.error.revisionCorrupt':
    'La revisión guardada está dañada y no se reescribió.',
  'promptWizard.library.error.projectChangedRefresh':
    'El proyecto cambió en otra sesión. Actualiza la biblioteca antes de guardar; no se sobrescribió nada.',
  'promptWizard.library.error.projectChanged':
    'El proyecto cambió en otra sesión. No se sobrescribió nada.',
  'promptWizard.library.error.inboxExists': 'Ya existe la bandeja Sin proyecto.',
  'promptWizard.library.error.projectNotFound': 'No se encontró el proyecto.',
  'promptWizard.library.error.pickTwoProjects': 'Selecciona dos proyectos distintos.',
  'promptWizard.library.error.sessionNotFound': 'No se encontró la sesión.',
  'promptWizard.library.error.sessionOtherProject': 'La sesión pertenece a otro proyecto.',
  'promptWizard.library.error.sessionTrashed':
    'Esa sesión se movió a la papelera. Restáurala antes de guardarla.',
  'promptWizard.library.error.patchMalformed': 'El parche de la sesión está malformado.',
  'promptWizard.library.error.patchIdVersion': 'El parche no puede cambiar el id ni la versión.',
  'promptWizard.library.error.trashItemNotFound': 'No se encontró el elemento de la papelera.',
  'promptWizard.library.error.projectIdExists': 'Ya existe un proyecto con ese identificador.',
  'promptWizard.library.error.sessionExists': 'Ya existe esa sesión.',
  'promptWizard.library.error.notProjectOrSession':
    'Este elemento no es un proyecto ni una sesión.',
  'promptWizard.library.error.preferencesCorrupt':
    'Las preferencias guardadas están dañadas y no se reescribieron.',
  'promptWizard.library.error.backupNoVersion':
    'El backup no tiene una versión conocida de la biblioteca.',
  'promptWizard.library.error.backupMalformed': 'El backup está malformado.',
  'promptWizard.library.error.backupMissingImage': 'Al backup le falta una imagen de una sesión.',
  'promptWizard.library.error.libraryChangedRestore':
    'La biblioteca cambió mientras se preparaba la restauración. No se sobrescribió nada.',
  'promptWizard.library.error.backupDuplicateIds': 'El backup contiene identificadores duplicados.',
  'promptWizard.library.error.libraryVersionCorrupt':
    'La versión de la biblioteca está dañada. No se modificó.',
  'promptWizard.library.error.libraryBusy':
    'La biblioteca local está ocupada. Reintenta la escritura.',
  'promptWizard.library.error.copyVerifyFailed': 'La copia no superó la verificación.',
  'promptWizard.library.error.projectCorrupt':
    'El proyecto guardado está dañado y no se reescribió.',
  'promptWizard.library.error.sessionImageMissing':
    'La imagen de la sesión no está en la biblioteca.',
  'promptWizard.library.error.recordCorrupt':
    'Un registro guardado está dañado y no se reescribió.',
  'promptWizard.library.error.receiptsInvalid': 'Los recibos del parche no son válidos.',
  'promptWizard.library.error.receiptMalformed': 'Un recibo del parche está malformado.',
  'promptWizard.library.error.receiptNoRequestId': 'Un recibo del parche no tiene requestId.',
  'promptWizard.library.error.receiptNeedsTarget': 'Un recibo necesita resultId o elementId.',
  'promptWizard.library.error.imageTypeInvalid': 'El tipo de imagen no es válido.',
  'promptWizard.library.error.backupImageMalformed': 'Una imagen del backup está malformada.',
  'promptWizard.library.error.backupImageIdMismatch':
    'Una imagen del backup no coincide con su id.',
  'promptWizard.library.error.sessionChangedElsewhere':
    'La sesión cambió en otra pestaña o por un agente. Actualiza antes de guardar; no se sobrescribió nada.',
  'promptWizard.library.error.backupCopyFailed':
    'No se pudo crear la copia de seguridad {target}{detail}. La biblioteca no cambió.',
  'promptWizard.library.error.imageNotBase64':
    'La imagen debe ir en base64, sin espacios ni rutas.',
  'promptWizard.library.error.imageTooLarge': 'La imagen supera el tamaño permitido.',
  'promptWizard.library.error.imageEncodingInvalid': 'La codificación de la imagen no es válida.',
  'promptWizard.library.error.imageContentMismatch':
    'El contenido de la imagen no coincide con su tipo.',
  'promptWizard.library.error.pngHeader': 'El PNG no tiene un encabezado válido.',
  'promptWizard.library.error.imageDimensions':
    'La imagen debe medir entre 1 y {maxEdge} px por lado.',
  'promptWizard.library.error.jpegMalformed': 'El JPEG está malformado.',
  'promptWizard.library.error.jpegNoSize': 'El JPEG no declara su tamaño.',
  'promptWizard.library.error.webpMalformed': 'El WebP está malformado.',
  'promptWizard.library.error.webpNoSize': 'El WebP no declara su tamaño.',
  'promptWizard.library.error.cozyLibraryUnavailable': 'La biblioteca de Cozy no está disponible.',
  'promptWizard.library.error.chatNotFound': 'No se encontró el chat.',
  'promptWizard.library.error.savedPromptNotFound': 'No se encontró el prompt guardado.',
  'promptWizard.library.error.sessionImageGone':
    'La sesión no tiene una imagen adjunta, o ya no está en la biblioteca de Cozy.',
  'promptWizard.shell.sessionNoNotes': 'La sesión ya no admite notas de análisis.',
  'promptWizard.shell.welcome.today': 'Hoy',
  'promptWizard.shell.welcome.yesterday': 'Ayer',
  'promptWizard.shell.welcome.daysAgo': 'Hace {count} días',
  'promptWizard.shell.welcome.recent': 'Análisis recientes ({count})',
  'promptWizard.shell.welcome.search': 'Filtrar sesiones o etiquetas…',
  'promptWizard.shell.welcome.filter': 'Filtrar sesiones',
  'promptWizard.shell.welcome.all': 'Todos',
  'promptWizard.shell.welcome.analyzed': 'Analizados',
  'promptWizard.shell.welcome.pending': 'Pendientes',
  'promptWizard.shell.welcome.palette': 'Paleta de colores y regiones de píxeles',
  'promptWizard.shell.welcome.overlays': 'Guías de composición, luz y cámara',
  'promptWizard.shell.welcome.ready': 'Prompts listos para enviar a Crear',
  'promptWizard.shell.welcome.empty': 'Ningún análisis coincide con el filtro actual.',
  'promptWizard.shell.welcome.analyzing': 'Analizando',
  'promptWizard.shell.welcome.done': 'Analizado',
  'promptWizard.shell.welcome.waiting': 'Pendiente',
  'promptWizard.shell.welcome.new': 'Nuevo',
  'promptWizard.shell.welcome.archive': 'Archivo de prompts',
  'promptWizard.shell.welcome.styles': 'Estilos guardados',
  'promptWizard.trace.title': 'Historial de procesamiento',
  'promptWizard.trace.templateId': 'ID de plantilla: {id}',
  'promptWizard.trace.steps': 'Pasos ejecutados',
  'promptWizard.trace.rules': 'Reglas aplicadas',
  'promptWizard.trace.slotBadge': 'MOD',
  'promptWizard.trace.tokens': 'Tokens procesados: ~{count}',
  'promptWizard.trace.close': 'Cerrar registro',
  'promptWizard.report.iso': 'ISO: {value}',
  'promptWizard.shell.workspaceInitials': 'ES',
  'promptWizard.shell.errorBoundary.details': 'Detalles técnicos',
  'promptWizard.cozy.replaceCreate': 'Reemplazar en Crear',
  'promptWizard.cozy.append': 'Añadir al final',
};
