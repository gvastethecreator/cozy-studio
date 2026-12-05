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
  'promptWizard.shell.welcome.recent': 'Proyectos recientes',
  'promptWizard.shell.welcome.emptyTitle': 'Todavía no hay proyectos',
  'promptWizard.shell.welcome.emptyBody':
    'Crea uno para conservar análisis y prompts relacionados.',
  'promptWizard.shell.welcome.openProject': 'Abrir proyecto {name}',
  'promptWizard.shell.welcome.trashProject': 'Mover {name} a la papelera',
  'promptWizard.shell.welcome.confirmTrash.title': 'Mover proyecto a la papelera',
  'promptWizard.shell.welcome.confirmTrash.body':
    '«{name}» y sus sesiones van a la papelera. Puedes restaurarlos desde allí.',
  'promptWizard.shell.welcome.confirmTrash.confirm': 'Mover a la papelera',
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
  'promptWizard.shell.trash.localImage': 'Imagen local',
  'promptWizard.shell.trash.visualAsset': 'Imagen',
  'promptWizard.shell.trash.unknown': 'Elemento desconocido',
  'promptWizard.shell.trash.kind.WORKSPACE': 'Proyecto',
  'promptWizard.shell.trash.kind.SESSION': 'Sesión',
  'promptWizard.shell.trash.kind.ASSET': 'Imagen',

  'promptWizard.shell.library.opening': 'Abriendo la biblioteca…',
  'promptWizard.shell.library.failedTitle': 'No se pudo abrir la biblioteca',
  'promptWizard.shell.library.failed': 'No se pudo abrir la biblioteca local.',
  'promptWizard.shell.library.retry': 'Reintentar',
};
