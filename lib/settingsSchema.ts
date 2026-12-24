import type { MessageKey } from './i18n/en';

/**
 * Declarative map of Studio Settings: areas and sections (left rail), groups (titled cards inside a
 * section) and rows (one setting each). Panels render rows by id through `SettingsRow`, so labels,
 * tooltips, search and deep links all come from this one list and cannot drift.
 */

export type SettingsIconName =
  | 'general'
  | 'appearance'
  | 'providers'
  | 'output'
  | 'library'
  | 'workspaces'
  | 'extensions'
  | 'maintenance'
  | 'about'
  | 'startup'
  | 'styles'
  | 'userStyles'
  | 'wildcards'
  | 'helpers'
  | 'theme'
  | 'display'
  | 'fineTune'
  | 'sounds'
  | 'layout'
  | 'history'
  | 'defaultProvider'
  | 'accounts'
  | 'folder'
  | 'naming'
  | 'dataFolder'
  | 'sources'
  | 'tags'
  | 'packs'
  | 'gift'
  | 'modules'
  | 'agents'
  | 'storage'
  | 'diagnostics'
  | 'duplicates'
  | 'updates'
  | 'guide';

/** The captions that part the sections in the list: five kinds of thing a person comes here for. */
export const SETTINGS_AREAS = [
  {
    labelKey: 'settings.area.studio',
    sections: [
      { id: 'general', labelKey: 'settings.nav.general', icon: 'general' },
      { id: 'appearance', labelKey: 'settings.nav.appearance', icon: 'appearance' },
    ],
  },
  {
    labelKey: 'settings.area.create',
    sections: [
      { id: 'providers', labelKey: 'settings.nav.providers', icon: 'providers' },
      { id: 'styles', labelKey: 'settings.nav.styles', icon: 'styles' },
      { id: 'wildcards', labelKey: 'settings.nav.wildcards', icon: 'wildcards' },
    ],
  },
  {
    labelKey: 'settings.area.images',
    sections: [
      { id: 'library', labelKey: 'settings.nav.library', icon: 'library' },
      { id: 'workspaces', labelKey: 'settings.nav.workspaces', icon: 'workspaces' },
      { id: 'output', labelKey: 'settings.nav.output', icon: 'output' },
    ],
  },
  {
    labelKey: 'settings.area.extend',
    sections: [
      { id: 'extensions', labelKey: 'settings.nav.extensions', icon: 'extensions' },
      { id: 'agents', labelKey: 'settings.nav.agents', icon: 'agents' },
    ],
  },
  {
    labelKey: 'settings.area.system',
    sections: [
      { id: 'maintenance', labelKey: 'settings.nav.maintenance', icon: 'maintenance' },
      { id: 'help', labelKey: 'settings.nav.help', icon: 'about' },
    ],
  },
] as const satisfies readonly {
  labelKey: MessageKey;
  sections: readonly { id: string; labelKey: MessageKey; icon: SettingsIconName }[];
}[];

export const SETTINGS_SECTIONS = SETTINGS_AREAS.flatMap((area) => [...area.sections]);

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

/** Sections that joined another one. Links and agents may still use their names. */
export const JOINED_SETTINGS_SECTIONS = {
  helpers: { section: 'wildcards', row: 'helperList' },
  updates: { section: 'help', row: 'studioUpdates' },
} as const satisfies Record<string, { section: SettingsSectionId; row: string }>;

export type JoinedSettingsSection = keyof typeof JOINED_SETTINGS_SECTIONS;

type GroupDefinition = {
  id: string;
  section: SettingsSectionId;
  labelKey: MessageKey;
  icon: SettingsIconName;
};

export const SETTINGS_GROUPS = [
  {
    id: 'general.main',
    section: 'general',
    labelKey: 'settings.nav.general',
    icon: 'general',
  },
  {
    id: 'appearance.theme',
    section: 'appearance',
    labelKey: 'settings.group.theme',
    icon: 'theme',
  },
  {
    id: 'appearance.display',
    section: 'appearance',
    labelKey: 'settings.group.display',
    icon: 'display',
  },
  {
    id: 'appearance.fineTune',
    section: 'appearance',
    labelKey: 'settings.group.fineTune',
    icon: 'fineTune',
  },
  {
    id: 'appearance.sounds',
    section: 'appearance',
    labelKey: 'settings.group.sounds',
    icon: 'sounds',
  },
  {
    id: 'appearance.layout',
    section: 'appearance',
    labelKey: 'settings.group.layout',
    icon: 'layout',
  },
  {
    id: 'providers.default',
    section: 'providers',
    labelKey: 'settings.group.defaultProvider',
    icon: 'defaultProvider',
  },
  {
    id: 'providers.connected',
    section: 'providers',
    labelKey: 'settings.group.connected',
    icon: 'providers',
  },
  {
    id: 'providers.accounts',
    section: 'providers',
    labelKey: 'settings.group.accounts',
    icon: 'accounts',
  },
  {
    id: 'styles.packs',
    section: 'styles',
    labelKey: 'settings.group.packs',
    icon: 'packs',
  },
  {
    id: 'styles.store',
    section: 'styles',
    labelKey: 'settings.group.giftsAndStore',
    icon: 'gift',
  },
  {
    id: 'styles.user',
    section: 'styles',
    labelKey: 'settings.group.userStyles',
    icon: 'userStyles',
  },
  {
    id: 'styles.defaults',
    section: 'styles',
    labelKey: 'settings.general.styleDefaults',
    icon: 'styles',
  },
  {
    id: 'wildcards.prompts',
    section: 'wildcards',
    labelKey: 'settings.group.wildcardPrompts',
    icon: 'wildcards',
  },
  {
    id: 'wildcards.sources',
    section: 'wildcards',
    labelKey: 'settings.group.wildcardSources',
    icon: 'sources',
  },
  {
    id: 'wildcards.helpers',
    section: 'wildcards',
    labelKey: 'settings.group.helpers',
    icon: 'helpers',
  },
  {
    id: 'library.sources',
    section: 'library',
    labelKey: 'settings.group.sources',
    icon: 'sources',
  },
  { id: 'library.organization', section: 'library', labelKey: 'settings.group.tags', icon: 'tags' },
  {
    id: 'library.view',
    section: 'library',
    labelKey: 'settings.nav.library',
    icon: 'library',
  },
  {
    id: 'workspaces.list',
    section: 'workspaces',
    labelKey: 'settings.group.workspacesList',
    icon: 'workspaces',
  },
  {
    id: 'output.folder',
    section: 'output',
    labelKey: 'settings.group.outputFolder',
    icon: 'folder',
  },
  { id: 'output.naming', section: 'output', labelKey: 'settings.group.naming', icon: 'naming' },
  {
    id: 'extensions.code',
    section: 'extensions',
    labelKey: 'settings.group.codeExtensions',
    icon: 'modules',
  },
  {
    id: 'agents.connect',
    section: 'agents',
    labelKey: 'settings.agents.heading',
    icon: 'agents',
  },
  {
    id: 'agents.access',
    section: 'agents',
    labelKey: 'settings.agents.access',
    icon: 'agents',
  },
  {
    id: 'agents.folders',
    section: 'agents',
    labelKey: 'settings.agents.importFolders',
    icon: 'folder',
  },
  {
    id: 'agents.prompts',
    section: 'agents',
    labelKey: 'settings.row.agentDiagnostics',
    icon: 'diagnostics',
  },
  {
    id: 'maintenance.storage',
    section: 'maintenance',
    labelKey: 'settings.maintenance.heading',
    icon: 'storage',
  },
  {
    id: 'help.version',
    section: 'help',
    labelKey: 'settings.group.version',
    icon: 'updates',
  },
  { id: 'help.guide', section: 'help', labelKey: 'settings.group.help', icon: 'guide' },
] as const satisfies readonly GroupDefinition[];

export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]['id'];

type RowDefinition = {
  id: string;
  group: SettingsGroupId;
  labelKey: MessageKey;
  tooltipKey?: MessageKey;
  /** Row to focus when this row is conditionally hidden (for example while its toggle is off). */
  fallbackRow?: string;
  /** The group heading stands for this row: its own label is for search and screen readers. */
  namesGroup?: true;
  /** Extra English search words (synonyms); labels and tooltips are searched already. */
  keywords?: readonly string[];
};

export const SETTINGS_ROWS = [
  {
    id: 'language',
    group: 'general.main',
    labelKey: 'settings.language.label',
    tooltipKey: 'settings.language.hint',
    keywords: ['english', 'spanish', 'español', 'translation', 'idioma', 'traducción'],
  },
  {
    id: 'startupWorkflow',
    group: 'general.main',
    labelKey: 'settings.general.startupWorkflow',
    tooltipKey: 'settings.general.startupWorkflowHint',
    keywords: ['open', 'launch', 'start', 'abrir', 'inicio', 'arranque'],
  },
  {
    id: 'allResults',
    group: 'general.main',
    labelKey: 'settings.row.allResults',
    tooltipKey: 'settings.tip.allResults',
    keywords: ['carousel', 'history', 'recent', 'historial', 'recientes'],
  },
  {
    id: 'clearReview',
    group: 'general.main',
    labelKey: 'settings.row.clearReview',
    tooltipKey: 'settings.tip.clearReview',
    keywords: ['jobs', 'failed', 'clear', 'activity', 'trabajos', 'limpiar', 'actividad'],
  },
  {
    id: 'theme',
    group: 'appearance.theme',
    labelKey: 'settings.row.theme',
    tooltipKey: 'settings.tip.theme',
    keywords: [
      'paper',
      'graphite',
      'slate',
      'sage',
      'lavender',
      'ink',
      'dune',
      'midnight',
      'color',
      'tema',
      'colores',
    ],
  },
  {
    id: 'appearanceMode',
    group: 'appearance.theme',
    labelKey: 'settings.row.appearanceMode',
    tooltipKey: 'settings.tip.appearanceMode',
    keywords: ['dark', 'light', 'system', 'night', 'oscuro', 'claro', 'noche', 'modo'],
  },
  {
    id: 'accent',
    group: 'appearance.theme',
    labelKey: 'settings.row.accent',
    tooltipKey: 'settings.tip.accent',
    keywords: ['color', 'highlight', 'violeta'],
  },
  {
    id: 'textSize',
    group: 'appearance.display',
    labelKey: 'settings.row.textSize',
    tooltipKey: 'settings.tip.textSize',
    keywords: ['font', 'typography', 'zoom', 'letter', 'size', 'letra', 'fuente', 'tamaño'],
  },
  {
    id: 'motion',
    group: 'appearance.display',
    labelKey: 'settings.row.motion',
    tooltipKey: 'settings.tip.motion',
    keywords: ['animation', 'reduce', 'movimiento', 'animaciones', 'reducir'],
  },
  {
    id: 'zoomSensitivity',
    group: 'appearance.display',
    labelKey: 'settings.appearance.zoomSensitivity',
    tooltipKey: 'settings.appearance.zoomSensitivityHint',
    keywords: ['wheel', 'pinch', 'rueda', 'acercar'],
  },
  {
    id: 'surfaceBrightness',
    group: 'appearance.fineTune',
    labelKey: 'settings.row.surfaceBrightness',
    tooltipKey: 'settings.tip.surfaceBrightness',
  },
  {
    id: 'surfaceContrast',
    group: 'appearance.fineTune',
    labelKey: 'settings.row.surfaceContrast',
    tooltipKey: 'settings.tip.surfaceContrast',
  },
  {
    id: 'surfaceSaturation',
    group: 'appearance.fineTune',
    labelKey: 'settings.row.surfaceSaturation',
    tooltipKey: 'settings.tip.surfaceSaturation',
  },
  {
    id: 'surfaceTint',
    group: 'appearance.fineTune',
    labelKey: 'settings.row.surfaceTint',
    tooltipKey: 'settings.tip.surfaceTint',
  },
  {
    id: 'spacing',
    group: 'appearance.fineTune',
    labelKey: 'settings.row.spacing',
    tooltipKey: 'settings.tip.spacing',
    keywords: ['density', 'padding', 'compact', 'espacio entre controles', 'compacto'],
  },
  {
    id: 'uiSounds',
    group: 'appearance.sounds',
    labelKey: 'settings.row.uiSounds',
    tooltipKey: 'settings.tip.uiSounds',
    keywords: ['audio', 'noise', 'mute', 'ruido', 'silenciar'],
  },
  {
    id: 'soundVolume',
    group: 'appearance.sounds',
    labelKey: 'settings.row.soundVolume',
    tooltipKey: 'settings.tip.soundVolume',
    fallbackRow: 'uiSounds',
    keywords: ['loud', 'volumen'],
  },
  {
    id: 'toolsPanel',
    group: 'appearance.layout',
    labelKey: 'settings.row.toolsPanel',
    keywords: ['left', 'right'],
  },
  {
    id: 'jobsPanel',
    group: 'appearance.layout',
    labelKey: 'settings.row.jobsPanel',
    keywords: ['left', 'right'],
  },
  {
    id: 'createThumbnails',
    group: 'appearance.layout',
    labelKey: 'settings.row.createThumbnails',
    tooltipKey: 'settings.tip.createThumbnails',
    keywords: ['carousel', 'filmstrip', 'results', 'right', 'below'],
  },
  {
    id: 'compactControls',
    group: 'appearance.layout',
    labelKey: 'settings.row.compactControls',
    tooltipKey: 'settings.tip.compactControls',
  },
  {
    id: 'defaultProvider',
    group: 'providers.default',
    labelKey: 'settings.row.defaultProvider',
    tooltipKey: 'settings.tip.defaultProvider',
    namesGroup: true,
    keywords: ['chatgpt', 'codex', 'google', 'comfyui', 'openai', 'gemini', 'proveedor'],
  },
  {
    id: 'modelSettings',
    group: 'providers.default',
    labelKey: 'settings.row.modelSettings',
    tooltipKey: 'settings.tip.modelSettings',
    keywords: ['model', 'effort', 'reasoning', 'quality', 'modelo', 'calidad', 'razonamiento'],
  },
  {
    id: 'accounts',
    group: 'providers.accounts',
    labelKey: 'settings.row.accounts',
    tooltipKey: 'settings.tip.accounts',
    namesGroup: true,
    keywords: [
      'sign in',
      'login',
      'credits',
      'usage',
      'api key',
      'key',
      'token',
      'sign out',
      'session',
      'iniciar sesión',
      'cerrar sesión',
      'cuenta',
      'clave de api',
      'créditos',
      'uso',
      'openai',
      'chatgpt',
      'google',
      'gemini',
      'grok',
      'codex',
      'comfyui',
      'fal',
      'replicate',
      'neon',
    ],
  },
  {
    id: 'stylePacks',
    group: 'styles.packs',
    labelKey: 'settings.row.stylePacks',
    tooltipKey: 'settings.tip.stylePacks',
    keywords: [
      'install',
      'discover',
      'updates',
      'hub',
      'extensions',
      'styles',
      'packs',
      'instalar',
      'descargar',
      'paquetes',
      'estilos',
    ],
  },
  {
    id: 'giftPacks',
    group: 'styles.store',
    labelKey: 'settings.row.giftPacks',
    tooltipKey: 'settings.tip.giftPacks',
    keywords: ['gift', 'free pack', 'status bar', 'regalo', 'barra de estado'],
  },
  {
    id: 'storeLinks',
    group: 'styles.store',
    labelKey: 'settings.row.storeLinks',
    tooltipKey: 'settings.tip.storeLinks',
    keywords: ['shop', 'buy', 'more packs', 'tienda', 'comprar', 'enlaces'],
  },
  {
    id: 'userStyles',
    group: 'styles.user',
    labelKey: 'settings.row.userStyles',
    tooltipKey: 'settings.tip.userStyles',
    keywords: ['my styles', 'custom', 'user', 'presets', 'styles', 'mis estilos', 'propios'],
  },
  {
    id: 'styleIntensity',
    group: 'styles.defaults',
    labelKey: 'settings.general.styleIntensity',
    tooltipKey: 'settings.general.styleIntensityHint',
    keywords: ['strength', 'fuerza', 'intensidad'],
  },
  {
    id: 'referenceMode',
    group: 'styles.defaults',
    labelKey: 'settings.general.referenceMode',
    tooltipKey: 'settings.general.referenceModeHint',
    keywords: ['preserve', 'reinterpret', 'reference image', 'conservar', 'imagen de referencia'],
  },
  {
    id: 'detailedInstructions',
    group: 'styles.defaults',
    labelKey: 'settings.general.detailedInstructions',
    tooltipKey: 'settings.general.detailedInstructionsHint',
    keywords: ['prompt', 'instrucciones'],
  },
  {
    id: 'wildcardMenu',
    group: 'wildcards.prompts',
    labelKey: 'settings.row.wildcardMenu',
    tooltipKey: 'settings.tip.wildcardMenu',
    keywords: [
      'wildcards',
      'lists',
      'at',
      'menu',
      'tokens',
      'chips',
      'wildcard',
      'random words',
      'comodín',
      'listas',
    ],
  },
  {
    id: 'wildcardBatchMode',
    group: 'wildcards.prompts',
    labelKey: 'settings.row.wildcardBatchMode',
    tooltipKey: 'settings.tip.wildcardBatchMode',
    keywords: [
      'wildcards',
      'batch',
      'random',
      'per image',
      'picks',
      'wildcard',
      'comodín',
      'al azar',
    ],
  },
  {
    id: 'wildcardSources',
    group: 'wildcards.sources',
    labelKey: 'settings.row.wildcardSources',
    tooltipKey: 'settings.tip.wildcardSources',
    namesGroup: true,
    keywords: [
      'wildcards',
      'lists',
      'packs',
      'collections',
      'folder',
      'sources',
      'wildcard',
      'comodín',
      'importar listas',
    ],
  },
  {
    id: 'helperList',
    group: 'wildcards.helpers',
    labelKey: 'settings.row.helperList',
    tooltipKey: 'settings.tip.helperList',
    namesGroup: true,
    keywords: [
      'helpers',
      'guides',
      'skills',
      'brief',
      'prompt',
      'pin',
      'packs',
      'guide',
      'guías',
      'ayudas del prompt',
    ],
  },
  {
    id: 'importSources',
    group: 'library.sources',
    labelKey: 'settings.row.importSources',
    tooltipKey: 'settings.tip.importSources',
    keywords: [
      'external',
      'output source',
      'folder',
      'import images',
      'comfyui',
      'add folder',
      'remove folder',
      'photos',
      'scan',
      'importar imágenes',
      'buscar imágenes',
      'añadir carpeta',
      'quitar carpeta',
      'fotos',
    ],
  },
  {
    id: 'importWorkspace',
    group: 'library.sources',
    labelKey: 'settings.row.importWorkspace',
    tooltipKey: 'settings.tip.importWorkspace',
    keywords: ['destination', 'import into', 'destino', 'importar en'],
  },
  {
    id: 'discoverImages',
    group: 'library.sources',
    labelKey: 'settings.row.discoverImages',
    tooltipKey: 'settings.tip.discoverImages',
    keywords: ['scan', 'detect', 'detectar', 'buscar imágenes nuevas'],
  },
  {
    id: 'importDuplicates',
    group: 'library.sources',
    labelKey: 'settings.row.importDuplicates',
    tooltipKey: 'settings.tip.importDuplicates',
    keywords: ['duplicate', 'same file', 'duplicados', 'repetidas'],
  },
  {
    id: 'duplicateSameWorkspace',
    group: 'library.sources',
    labelKey: 'settings.row.duplicateSameWorkspace',
    tooltipKey: 'settings.tip.duplicateSameWorkspace',
    keywords: [
      'import',
      'same file',
      'already in the library',
      'link',
      'duplicate',
      'duplicados',
      'repetidas',
    ],
  },
  {
    id: 'duplicateOtherWorkspace',
    group: 'library.sources',
    labelKey: 'settings.row.duplicateOtherWorkspace',
    tooltipKey: 'settings.tip.duplicateOtherWorkspace',
    keywords: ['import', 'same file', 'workspace', 'skip', 'duplicate', 'duplicados', 'repetidas'],
  },
  {
    id: 'duplicateTrash',
    group: 'library.sources',
    labelKey: 'settings.row.duplicateTrash',
    tooltipKey: 'settings.tip.duplicateTrash',
    keywords: ['import', 'same file', 'trash', 'restore', 'duplicate', 'duplicados', 'papelera'],
  },
  {
    id: 'tagsCollections',
    group: 'library.organization',
    labelKey: 'settings.row.tagsCollections',
    tooltipKey: 'settings.tip.tagsCollections',
    keywords: [
      'rename',
      'merge',
      'organize',
      'tag',
      'collection',
      'etiqueta',
      'colección',
      'organizar',
    ],
  },
  {
    id: 'libraryDetailsPanel',
    group: 'library.view',
    labelKey: 'settings.row.libraryDetailsPanel',
    tooltipKey: 'settings.tip.libraryDetailsPanel',
    keywords: ['details', 'inspector', 'side panel', 'selection', 'panel', 'detalles'],
  },
  {
    id: 'autoTagGenerated',
    group: 'library.view',
    labelKey: 'settings.row.autoTagGenerated',
    tooltipKey: 'settings.tip.autoTagGenerated',
    keywords: ['tags', 'organize', 'automatic', 'etiquetar', 'automático'],
  },
  {
    id: 'dataFolder',
    group: 'library.view',
    labelKey: 'settings.row.dataFolder',
    tooltipKey: 'settings.tip.dataFolder',
    keywords: [
      'database',
      'path',
      'where',
      'location',
      'base de datos',
      'ubicación',
      'carpeta de datos',
    ],
  },
  {
    id: 'workspacesList',
    group: 'workspaces.list',
    labelKey: 'settings.row.workspacesList',
    tooltipKey: 'settings.tip.workspacesList',
    namesGroup: true,
    keywords: [
      'workspace',
      'rename',
      'emoji',
      'color',
      'appearance',
      'create',
      'delete',
      'project',
      'proyecto',
      'crear',
      'borrar',
      'renombrar',
      'default',
      'predeterminado',
    ],
  },
  {
    id: 'workspaceName',
    group: 'workspaces.list',
    labelKey: 'settings.row.workspaceName',
    tooltipKey: 'settings.tip.workspaceName',
    keywords: ['rename workspace', 'emoji', 'color', 'renombrar espacio'],
  },
  {
    id: 'collectionFolders',
    group: 'workspaces.list',
    labelKey: 'settings.workspaces.collectionFolders',
    tooltipKey: 'settings.workspaces.collectionFoldersHint',
    keywords: ['collection', 'subfolder', 'move images', 'colección', 'subcarpeta'],
  },
  {
    id: 'workspaceFolderLayout',
    group: 'workspaces.list',
    labelKey: 'settings.row.workspaceFolderLayout',
    tooltipKey: 'settings.tip.workspaceFolderLayout',
    keywords: ['folder', 'output', 'directory', 'workspace'],
  },
  {
    id: 'workspaceStyles',
    group: 'workspaces.list',
    labelKey: 'settings.row.workspaceStyles',
    tooltipKey: 'settings.tip.workspaceStyles',
    keywords: [
      'project styles',
      'scope',
      'link',
      'workspace',
      'styles',
      'estilos del proyecto',
      'vincular',
    ],
  },
  {
    id: 'libraryArchive',
    group: 'workspaces.list',
    labelKey: 'settings.row.libraryArchive',
    tooltipKey: 'settings.tip.libraryArchive',
    keywords: [
      'backup',
      'zip',
      'export',
      'import',
      'copy',
      'move to another computer',
      'copia de seguridad',
      'respaldo',
      'exportar',
      'importar',
      'otro equipo',
    ],
  },
  {
    id: 'workspaceMetadata',
    group: 'workspaces.list',
    labelKey: 'settings.row.workspaceMetadata',
    tooltipKey: 'settings.tip.workspaceMetadata',
    keywords: ['snapshot', 'legacy'],
  },
  {
    id: 'outputDirectory',
    group: 'output.folder',
    labelKey: 'settings.row.outputDirectory',
    tooltipKey: 'settings.tip.outputDirectory',
    keywords: [
      'folder',
      'path',
      'save',
      'images',
      'where',
      'download',
      'guardar',
      'carpeta',
      'ruta',
      'dónde se guardan',
    ],
  },
  {
    id: 'workspaceFolders',
    group: 'output.folder',
    labelKey: 'settings.output.workspaceFolders',
    tooltipKey: 'settings.output.workspaceFoldersHint',
    keywords: ['folder per workspace', 'carpeta por espacio'],
  },
  {
    id: 'applyWorkspaceFolders',
    group: 'output.folder',
    labelKey: 'settings.output.applyWorkspaceFolders',
    tooltipKey: 'settings.output.applyWorkspaceFoldersHint',
    fallbackRow: 'workspaceFolders',
    keywords: ['move'],
  },
  {
    id: 'folderStructure',
    group: 'output.naming',
    labelKey: 'settings.row.folderStructure',
    tooltipKey: 'settings.tip.folderStructure',
    keywords: ['subfolder', 'preset', 'date', 'subcarpeta', 'fecha'],
  },
  {
    id: 'filenamePreset',
    group: 'output.naming',
    labelKey: 'settings.row.filenamePreset',
    tooltipKey: 'settings.tip.filenamePreset',
    keywords: ['name', 'template', 'file name', 'rename', 'nombre del archivo'],
  },
  {
    id: 'filenameTemplate',
    group: 'output.naming',
    labelKey: 'settings.row.filenameTemplate',
    tooltipKey: 'settings.tip.filenameTemplate',
    keywords: ['tokens', 'file name', 'nombre del archivo', 'plantilla'],
  },
  {
    id: 'codeExtensions',
    group: 'extensions.code',
    labelKey: 'settings.row.codeExtensions',
    tooltipKey: 'settings.tip.codeExtensions',
    keywords: [
      'code extensions',
      'extensions',
      'workflows',
      'trust',
      'permissions',
      'enable',
      'disable',
      'features',
      'optional',
      'add-ons',
      'remaster',
      'character lab',
      'character sheet',
      'camera',
      'cinematic',
      'storyboard',
      'timeline',
      'animation',
      'sprite sheet',
      'sprite atlas',
      'modules',
      'turn on',
    ],
  },
  {
    id: 'agentConnect',
    group: 'agents.connect',
    labelKey: 'settings.agents.connect',
    namesGroup: true,
    tooltipKey: 'settings.agents.connectHint',
    keywords: [
      'mcp',
      'connect',
      'conectar',
      'agente',
      'claude',
      'codex',
      'grok',
      'antigravity',
      'gemini',
      'cursor',
      'copilot',
      'vs code',
      'opencode',
      'terminal',
    ],
  },
  {
    id: 'agentAccess',
    group: 'agents.access',
    labelKey: 'settings.agents.access',
    tooltipKey: 'settings.agents.accessHint',
    keywords: ['mcp', 'agent', 'permissions', 'permisos', 'acceso de agentes', 'control'],
  },
  {
    id: 'importFolders',
    group: 'agents.folders',
    labelKey: 'settings.agents.importFolders',
    tooltipKey: 'settings.agents.importFoldersHint',
    keywords: ['mcp', 'allowed', 'permissions', 'permisos', 'carpetas permitidas'],
  },
  {
    id: 'agentDiagnostics',
    group: 'agents.prompts',
    labelKey: 'settings.row.agentDiagnostics',
    tooltipKey: 'settings.tip.agentDiagnostics',
    keywords: [
      'mcp',
      'prompts',
      'missing images',
      'duplicates',
      'broken thumbnails',
      'schema',
      'sign in',
      'slow library',
      'troubleshoot',
      'diagnostics',
    ],
  },
  {
    id: 'storage',
    group: 'maintenance.storage',
    labelKey: 'settings.row.storage',
    tooltipKey: 'settings.tip.storage',
    keywords: [
      'audit',
      'cleanup',
      'thumbnails',
      'logs',
      'database',
      'free up space',
      'disk',
      'size',
      'clean',
      'liberar espacio',
      'disco',
      'limpiar',
      'miniaturas',
      'registros',
      'tamaño',
    ],
  },
  {
    id: 'duplicates',
    group: 'maintenance.storage',
    labelKey: 'settings.duplicates.heading',
    tooltipKey: 'settings.duplicates.hint',
    keywords: [
      'same image',
      'archive',
      'duplicate',
      'copies',
      'repeated',
      'duplicados',
      'copias',
      'repetidas',
    ],
  },
  {
    id: 'emptyTrash',
    group: 'maintenance.storage',
    labelKey: 'library.trash.empty',
    tooltipKey: 'settings.health.doTip.trash',
    keywords: [
      'trash',
      'bin',
      'delete',
      'permanently',
      'free up space',
      'papelera',
      'borrar',
      'eliminar',
      'liberar espacio',
    ],
  },
  {
    id: 'rebuild',
    group: 'maintenance.storage',
    labelKey: 'settings.maintenance.rebuild',
    tooltipKey: 'settings.maintenance.rebuildHint',
    keywords: [
      'reset',
      'repair',
      'delete everything',
      'start over',
      'factory',
      'restablecer',
      'borrar todo',
      'de fábrica',
    ],
  },
  {
    id: 'studioUpdates',
    group: 'help.version',
    labelKey: 'settings.group.updates',
    tooltipKey: 'settings.tip.studioUpdates',
    keywords: [
      'version',
      'check',
      'update and restart',
      'update',
      'upgrade',
      'new version',
      'actualizar',
      'versión nueva',
    ],
  },
  {
    id: 'updateChannel',
    group: 'help.version',
    labelKey: 'updates.channel',
    tooltipKey: 'updates.git',
    keywords: ['channel', 'releases', 'commits', 'main', 'beta', 'canal'],
  },
  {
    id: 'notifyUpdates',
    group: 'help.version',
    labelKey: 'settings.row.notifyUpdates',
    tooltipKey: 'settings.tip.notifyUpdates',
    keywords: ['notice', 'notification', 'aviso', 'notificación', 'actualizar'],
  },
  {
    id: 'restartStudio',
    group: 'help.version',
    labelKey: 'updates.restartStudio',
    keywords: ['restart', 'reboot', 'reiniciar', 'apagar'],
  },
  {
    id: 'aboutStudio',
    group: 'help.guide',
    labelKey: 'settings.group.about',
    tooltipKey: 'settings.tip.aboutStudio',
    keywords: [
      'version',
      'license',
      'licence',
      'github',
      'support',
      'bug',
      'links',
      'licencias',
      'what is this',
      'novedades',
      'error',
      'soporte',
      'versión',
    ],
  },
  {
    id: 'setupGuide',
    group: 'help.guide',
    labelKey: 'onboarding.settingsRow.title',
    tooltipKey: 'onboarding.settingsRow.description',
    keywords: [
      'onboarding',
      'wizard',
      'welcome',
      'first steps',
      'configurar',
      'asistente',
      'primeros pasos',
    ],
  },
  {
    id: 'gettingStarted',
    group: 'help.guide',
    labelKey: 'settings.row.gettingStarted',
    tooltipKey: 'settings.tip.gettingStarted',
    keywords: ['help', 'guide', 'ayuda', 'guía'],
  },
  {
    id: 'keyboardShortcuts',
    group: 'help.guide',
    labelKey: 'settings.guide.shortcutsTitle',
    tooltipKey: 'settings.guide.shortcutsDetail',
    keywords: ['keyboard', 'shortcuts', 'keys', 'hotkeys', 'atajos', 'teclado', 'teclas'],
  },
] as const satisfies readonly RowDefinition[];

export type SettingsRowId = (typeof SETTINGS_ROWS)[number]['id'];
export type SettingsRowDefinition = RowDefinition & { id: SettingsRowId };

export function settingsRow(id: SettingsRowId): SettingsRowDefinition {
  return SETTINGS_ROWS.find((row) => row.id === id)!;
}

export function settingsGroup(id: SettingsGroupId): GroupDefinition {
  return SETTINGS_GROUPS.find((group) => group.id === id)!;
}

export function settingsSection(id: SettingsSectionId) {
  return SETTINGS_SECTIONS.find((section) => section.id === id)!;
}

export type SettingsSearchResult = {
  row: SettingsRowDefinition;
  section: SettingsSectionId;
  label: string;
  context: string;
};

/** Lowercase and without accents, so "sesion" finds "sesión". */
export const plainText = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * Rows whose label, tooltip, group, section or keywords have a word that starts like each word of
 * the query: first the rows named so, then those with it as a keyword, then those that mention it.
 * `translate` turns message keys into the active language; keywords cover both languages.
 */
export function searchSettings(
  query: string,
  translate: (key: MessageKey) => string,
  visibleSections: readonly SettingsSectionId[],
  hiddenRows: readonly SettingsRowId[] = [],
): SettingsSearchResult[] {
  // A plural finds the singular too.
  const words = plainText(query)
    .split(/[^\p{L}\p{N}@]+/u)
    .map((word) => (word.length > 3 ? word.replace(/s$/, '') : word))
    .filter(Boolean);
  if (words.length === 0) return [];
  const results: Array<SettingsSearchResult & { rank: number }> = [];
  for (const row of SETTINGS_ROWS as readonly SettingsRowDefinition[]) {
    const group = settingsGroup(row.group);
    if (!visibleSections.includes(group.section) || hiddenRows.includes(row.id)) continue;
    const label = translate(row.labelKey);
    const sectionLabel = translate(settingsSection(group.section).labelKey);
    const groupLabel = translate(group.labelKey);
    let text = '';
    const rank = [
      label,
      [groupLabel, sectionLabel, ...(row.keywords ?? [])].join(' '),
      row.tooltipKey ? translate(row.tooltipKey) : '',
    ].findIndex((part) => {
      text += ` ${plainText(part).replace(/[^\p{L}\p{N}@]+/gu, ' ')}`;
      return words.every((word) => text.includes(` ${word}`));
    });
    if (rank < 0) continue;
    results.push({
      row,
      section: group.section,
      label,
      context: groupLabel === sectionLabel ? sectionLabel : `${sectionLabel} · ${groupLabel}`,
      rank,
    });
  }
  return results.sort((left, right) => left.rank - right.rank);
}
