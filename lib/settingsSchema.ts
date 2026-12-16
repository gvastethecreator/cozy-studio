import type { MessageKey } from './i18n/en';

/**
 * Declarative map of Studio Settings: sections (left rail), groups (titled cards inside a section)
 * and rows (one setting each). Panels render rows by id through `SettingsRow`, so labels,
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
  | 'promptWizard'
  | 'maintenance'
  | 'about'
  | 'language'
  | 'startup'
  | 'styles'
  | 'userStyles'
  | 'workspaceStyles'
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
  | 'archive'
  | 'packs'
  | 'modules'
  | 'agents'
  | 'storage'
  | 'diagnostics'
  | 'duplicates'
  | 'repair'
  | 'updates'
  | 'guide';

export const SETTINGS_SECTIONS = [
  { id: 'general', labelKey: 'settings.nav.general', icon: 'general' },
  { id: 'appearance', labelKey: 'settings.nav.appearance', icon: 'appearance' },
  { id: 'providers', labelKey: 'settings.nav.providers', icon: 'providers' },
  { id: 'output', labelKey: 'settings.nav.output', icon: 'output' },
  { id: 'library', labelKey: 'settings.nav.library', icon: 'library' },
  { id: 'workspaces', labelKey: 'settings.nav.workspaces', icon: 'workspaces' },
  { id: 'styles', labelKey: 'settings.nav.styles', icon: 'styles' },
  { id: 'wildcards', labelKey: 'settings.nav.wildcards', icon: 'wildcards' },
  { id: 'helpers', labelKey: 'settings.nav.helpers', icon: 'helpers' },
  { id: 'extensions', labelKey: 'settings.nav.extensions', icon: 'extensions' },
  { id: 'prompt-wizard', labelKey: 'promptWizard.settings.nav', icon: 'promptWizard' },
  { id: 'maintenance', labelKey: 'settings.nav.maintenance', icon: 'maintenance' },
  { id: 'updates', labelKey: 'settings.nav.updates', icon: 'updates' },
  { id: 'help', labelKey: 'settings.nav.help', icon: 'about' },
] as const satisfies readonly {
  id: string;
  labelKey: MessageKey;
  icon: SettingsIconName;
}[];

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

type GroupDefinition = {
  id: string;
  section: SettingsSectionId;
  labelKey: MessageKey;
  icon: SettingsIconName;
};

export const SETTINGS_GROUPS = [
  {
    id: 'general.language',
    section: 'general',
    labelKey: 'settings.language.heading',
    icon: 'language',
  },
  {
    id: 'general.startup',
    section: 'general',
    labelKey: 'settings.general.startup',
    icon: 'startup',
  },
  {
    id: 'general.styles',
    section: 'general',
    labelKey: 'settings.general.styleDefaults',
    icon: 'styles',
  },
  {
    id: 'general.setup',
    section: 'general',
    labelKey: 'onboarding.settingsRow.title',
    icon: 'startup',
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
    id: 'appearance.history',
    section: 'appearance',
    labelKey: 'settings.group.history',
    icon: 'history',
  },
  {
    id: 'providers.default',
    section: 'providers',
    labelKey: 'settings.group.defaultProvider',
    icon: 'defaultProvider',
  },
  {
    id: 'providers.accounts',
    section: 'providers',
    labelKey: 'settings.group.accounts',
    icon: 'accounts',
  },
  {
    id: 'output.folder',
    section: 'output',
    labelKey: 'settings.group.outputFolder',
    icon: 'folder',
  },
  { id: 'output.naming', section: 'output', labelKey: 'settings.group.naming', icon: 'naming' },
  {
    id: 'library.view',
    section: 'library',
    labelKey: 'settings.group.libraryView',
    icon: 'layout',
  },
  {
    id: 'library.data',
    section: 'library',
    labelKey: 'settings.group.dataFolder',
    icon: 'dataFolder',
  },
  {
    id: 'library.sources',
    section: 'library',
    labelKey: 'settings.group.sources',
    icon: 'sources',
  },
  { id: 'library.organization', section: 'library', labelKey: 'settings.group.tags', icon: 'tags' },
  {
    id: 'library.archive',
    section: 'library',
    labelKey: 'settings.group.archive',
    icon: 'archive',
  },
  {
    id: 'workspaces.list',
    section: 'workspaces',
    labelKey: 'settings.group.workspacesList',
    icon: 'workspaces',
  },
  {
    id: 'workspaces.default',
    section: 'workspaces',
    labelKey: 'settings.group.workspacesDefault',
    icon: 'folder',
  },
  {
    id: 'styles.packs',
    section: 'styles',
    labelKey: 'settings.group.packs',
    icon: 'packs',
  },
  {
    id: 'styles.user',
    section: 'styles',
    labelKey: 'settings.group.userStyles',
    icon: 'userStyles',
  },
  {
    id: 'styles.workspace',
    section: 'styles',
    labelKey: 'settings.group.workspaceStyles',
    icon: 'workspaceStyles',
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
    id: 'helpers.list',
    section: 'helpers',
    labelKey: 'settings.group.helpers',
    icon: 'helpers',
  },
  {
    id: 'extensions.code',
    section: 'extensions',
    labelKey: 'settings.group.codeExtensions',
    icon: 'modules',
  },
  {
    id: 'prompt-wizard.main',
    section: 'prompt-wizard',
    labelKey: 'promptWizard.settings.nav',
    icon: 'promptWizard',
  },
  {
    id: 'maintenance.storage',
    section: 'maintenance',
    labelKey: 'settings.maintenance.heading',
    icon: 'storage',
  },
  {
    id: 'maintenance.duplicates',
    section: 'maintenance',
    labelKey: 'settings.duplicates.heading',
    icon: 'duplicates',
  },
  {
    id: 'maintenance.repair',
    section: 'maintenance',
    labelKey: 'settings.maintenance.repairData',
    icon: 'repair',
  },
  {
    id: 'maintenance.agents',
    section: 'maintenance',
    labelKey: 'settings.agents.heading',
    icon: 'agents',
  },
  {
    id: 'updates.studio',
    section: 'updates',
    labelKey: 'settings.group.updates',
    icon: 'updates',
  },
  { id: 'help.about', section: 'help', labelKey: 'settings.group.about', icon: 'about' },
  { id: 'help.guide', section: 'help', labelKey: 'settings.group.guide', icon: 'guide' },
] as const satisfies readonly GroupDefinition[];

export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]['id'];

type RowDefinition = {
  id: string;
  group: SettingsGroupId;
  labelKey: MessageKey;
  tooltipKey?: MessageKey;
  /** Row to focus when this row is conditionally hidden (for example while its toggle is off). */
  fallbackRow?: string;
  /** Extra English search words (synonyms); labels and tooltips are searched already. */
  keywords?: readonly string[];
};

export const SETTINGS_ROWS = [
  {
    id: 'language',
    group: 'general.language',
    labelKey: 'settings.language.label',
    tooltipKey: 'settings.language.hint',
    keywords: ['english', 'spanish', 'español'],
  },
  {
    id: 'startupWorkflow',
    group: 'general.startup',
    labelKey: 'settings.general.startupWorkflow',
    tooltipKey: 'settings.general.startupWorkflowHint',
    keywords: ['open', 'launch'],
  },
  {
    id: 'styleIntensity',
    group: 'general.styles',
    labelKey: 'settings.general.styleIntensity',
    tooltipKey: 'settings.general.styleIntensityHint',
    keywords: ['strength'],
  },
  {
    id: 'referenceMode',
    group: 'general.styles',
    labelKey: 'settings.general.referenceMode',
    tooltipKey: 'settings.general.referenceModeHint',
    keywords: ['preserve', 'reinterpret'],
  },
  {
    id: 'detailedInstructions',
    group: 'general.styles',
    labelKey: 'settings.general.detailedInstructions',
    tooltipKey: 'settings.general.detailedInstructionsHint',
  },
  {
    id: 'setupGuide',
    group: 'general.setup',
    labelKey: 'onboarding.settingsRow.title',
    tooltipKey: 'onboarding.settingsRow.description',
    keywords: ['onboarding', 'wizard', 'welcome'],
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
    ],
  },
  {
    id: 'appearanceMode',
    group: 'appearance.theme',
    labelKey: 'settings.row.appearanceMode',
    tooltipKey: 'settings.tip.appearanceMode',
    keywords: ['dark', 'light', 'system', 'night'],
  },
  {
    id: 'accent',
    group: 'appearance.theme',
    labelKey: 'settings.row.accent',
    tooltipKey: 'settings.tip.accent',
    keywords: ['color', 'highlight'],
  },
  {
    id: 'textSize',
    group: 'appearance.display',
    labelKey: 'settings.row.textSize',
    tooltipKey: 'settings.tip.textSize',
    keywords: ['font', 'typography', 'zoom'],
  },
  {
    id: 'motion',
    group: 'appearance.display',
    labelKey: 'settings.row.motion',
    tooltipKey: 'settings.tip.motion',
    keywords: ['animation', 'reduce'],
  },
  {
    id: 'zoomSensitivity',
    group: 'appearance.display',
    labelKey: 'settings.appearance.zoomSensitivity',
    tooltipKey: 'settings.appearance.zoomSensitivityHint',
    keywords: ['wheel', 'pinch'],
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
    keywords: ['density', 'padding'],
  },
  {
    id: 'uiSounds',
    group: 'appearance.sounds',
    labelKey: 'settings.row.uiSounds',
    tooltipKey: 'settings.tip.uiSounds',
    keywords: ['audio'],
  },
  {
    id: 'soundVolume',
    group: 'appearance.sounds',
    labelKey: 'settings.row.soundVolume',
    tooltipKey: 'settings.tip.soundVolume',
    fallbackRow: 'uiSounds',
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
    id: 'allResults',
    group: 'appearance.history',
    labelKey: 'settings.row.allResults',
    tooltipKey: 'settings.tip.allResults',
    keywords: ['carousel'],
  },
  {
    id: 'clearReview',
    group: 'appearance.history',
    labelKey: 'settings.row.clearReview',
    tooltipKey: 'settings.tip.clearReview',
    keywords: ['jobs', 'failed'],
  },
  {
    id: 'defaultProvider',
    group: 'providers.default',
    labelKey: 'settings.row.defaultProvider',
    tooltipKey: 'settings.tip.defaultProvider',
    keywords: ['chatgpt', 'codex', 'google', 'comfyui'],
  },
  {
    id: 'modelSettings',
    group: 'providers.default',
    labelKey: 'settings.row.modelSettings',
    tooltipKey: 'settings.tip.modelSettings',
    keywords: ['model', 'effort', 'reasoning'],
  },
  {
    id: 'accounts',
    group: 'providers.accounts',
    labelKey: 'settings.row.accounts',
    tooltipKey: 'settings.tip.accounts',
    keywords: ['sign in', 'login', 'credits', 'usage'],
  },
  {
    id: 'outputDirectory',
    group: 'output.folder',
    labelKey: 'settings.row.outputDirectory',
    tooltipKey: 'settings.tip.outputDirectory',
    keywords: ['folder', 'path', 'save'],
  },
  {
    id: 'workspaceFolders',
    group: 'output.folder',
    labelKey: 'settings.output.workspaceFolders',
    tooltipKey: 'settings.output.workspaceFoldersHint',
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
    keywords: ['subfolder', 'preset'],
  },
  {
    id: 'filenamePreset',
    group: 'output.naming',
    labelKey: 'settings.row.filenamePreset',
    tooltipKey: 'settings.tip.filenamePreset',
    keywords: ['name', 'template'],
  },
  {
    id: 'filenameTemplate',
    group: 'output.naming',
    labelKey: 'settings.row.filenameTemplate',
    tooltipKey: 'settings.tip.filenameTemplate',
    keywords: ['tokens'],
  },
  {
    id: 'libraryDetailsPanel',
    group: 'library.view',
    labelKey: 'settings.row.libraryDetailsPanel',
    tooltipKey: 'settings.tip.libraryDetailsPanel',
    keywords: ['details', 'inspector', 'side panel', 'selection'],
  },
  {
    id: 'dataFolder',
    group: 'library.data',
    labelKey: 'settings.row.dataFolder',
    tooltipKey: 'settings.tip.dataFolder',
    keywords: ['database', 'path'],
  },
  {
    id: 'externalFolder',
    group: 'library.data',
    labelKey: 'settings.row.externalFolder',
    tooltipKey: 'settings.tip.externalFolder',
    keywords: ['scan', 'import'],
  },
  {
    id: 'discoverImages',
    group: 'library.data',
    labelKey: 'settings.row.discoverImages',
    tooltipKey: 'settings.tip.discoverImages',
    keywords: ['scan', 'detect'],
  },
  {
    id: 'autoTagGenerated',
    group: 'library.data',
    labelKey: 'settings.row.autoTagGenerated',
    tooltipKey: 'settings.tip.autoTagGenerated',
    keywords: ['tags', 'organize', 'automatic'],
  },
  {
    id: 'importSources',
    group: 'library.sources',
    labelKey: 'settings.row.importSources',
    tooltipKey: 'settings.tip.importSources',
    keywords: ['external', 'output source', 'folder'],
  },
  {
    id: 'tagsCollections',
    group: 'library.organization',
    labelKey: 'settings.row.tagsCollections',
    tooltipKey: 'settings.tip.tagsCollections',
    keywords: ['rename', 'merge', 'organize'],
  },
  {
    id: 'libraryArchive',
    group: 'library.archive',
    labelKey: 'settings.row.libraryArchive',
    tooltipKey: 'settings.tip.libraryArchive',
    keywords: ['backup', 'zip', 'export', 'import'],
  },
  {
    id: 'workspaceMetadata',
    group: 'library.archive',
    labelKey: 'settings.row.workspaceMetadata',
    tooltipKey: 'settings.tip.workspaceMetadata',
    keywords: ['snapshot', 'legacy'],
  },
  {
    id: 'workspacesList',
    group: 'workspaces.list',
    labelKey: 'settings.row.workspacesList',
    tooltipKey: 'settings.tip.workspacesList',
    keywords: ['workspace', 'rename', 'emoji', 'color', 'appearance', 'create', 'delete'],
  },
  {
    id: 'defaultWorkspace',
    group: 'workspaces.default',
    labelKey: 'settings.row.defaultWorkspace',
    tooltipKey: 'settings.tip.defaultWorkspace',
    keywords: ['outputs', 'default', 'workspace'],
  },
  {
    id: 'workspaceFolderLayout',
    group: 'workspaces.default',
    labelKey: 'settings.row.workspaceFolderLayout',
    tooltipKey: 'settings.tip.workspaceFolderLayout',
    keywords: ['folder', 'output', 'directory', 'workspace'],
  },
  {
    id: 'stylePacks',
    group: 'styles.packs',
    labelKey: 'settings.row.stylePacks',
    tooltipKey: 'settings.tip.stylePacks',
    keywords: ['install', 'discover', 'updates', 'hub', 'extensions', 'styles', 'packs'],
  },
  {
    id: 'userStyles',
    group: 'styles.user',
    labelKey: 'settings.row.userStyles',
    tooltipKey: 'settings.tip.userStyles',
    keywords: ['my styles', 'custom', 'user', 'presets', 'styles'],
  },
  {
    id: 'workspaceStyles',
    group: 'styles.workspace',
    labelKey: 'settings.row.workspaceStyles',
    tooltipKey: 'settings.tip.workspaceStyles',
    keywords: ['project styles', 'scope', 'link', 'workspace', 'styles'],
  },
  {
    id: 'wildcardMenu',
    group: 'wildcards.prompts',
    labelKey: 'settings.row.wildcardMenu',
    tooltipKey: 'settings.tip.wildcardMenu',
    keywords: ['wildcards', 'lists', 'at', 'menu', 'tokens', 'chips'],
  },
  {
    id: 'wildcardBatchMode',
    group: 'wildcards.prompts',
    labelKey: 'settings.row.wildcardBatchMode',
    tooltipKey: 'settings.tip.wildcardBatchMode',
    keywords: ['wildcards', 'batch', 'random', 'per image', 'picks'],
  },
  {
    id: 'wildcardSources',
    group: 'wildcards.sources',
    labelKey: 'settings.row.wildcardSources',
    tooltipKey: 'settings.tip.wildcardSources',
    keywords: ['wildcards', 'lists', 'packs', 'collections', 'folder', 'sources'],
  },
  {
    id: 'helperList',
    group: 'helpers.list',
    labelKey: 'settings.row.helperList',
    tooltipKey: 'settings.tip.helperList',
    keywords: ['helpers', 'guides', 'skills', 'brief', 'prompt', 'pin', 'packs'],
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
      'prompt wizard',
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
    id: 'promptWizard',
    group: 'prompt-wizard.main',
    labelKey: 'promptWizard.settings.nav',
    keywords: ['analysis', 'agent'],
  },
  {
    id: 'storage',
    group: 'maintenance.storage',
    labelKey: 'settings.row.storage',
    tooltipKey: 'settings.tip.storage',
    keywords: ['audit', 'cleanup', 'thumbnails', 'logs', 'database'],
  },
  {
    id: 'agentDiagnostics',
    group: 'maintenance.storage',
    labelKey: 'settings.row.agentDiagnostics',
    tooltipKey: 'settings.tip.agentDiagnostics',
    // The diagnostic prompts sit inside the health dashboard's tiles.
    fallbackRow: 'storage',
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
    id: 'duplicateSameWorkspace',
    group: 'maintenance.duplicates',
    labelKey: 'settings.row.duplicateSameWorkspace',
    tooltipKey: 'settings.tip.duplicateSameWorkspace',
    keywords: ['import', 'same file', 'already in the library', 'link'],
  },
  {
    id: 'duplicateOtherWorkspace',
    group: 'maintenance.duplicates',
    labelKey: 'settings.row.duplicateOtherWorkspace',
    tooltipKey: 'settings.tip.duplicateOtherWorkspace',
    keywords: ['import', 'same file', 'workspace', 'skip'],
  },
  {
    id: 'duplicateTrash',
    group: 'maintenance.duplicates',
    labelKey: 'settings.row.duplicateTrash',
    tooltipKey: 'settings.tip.duplicateTrash',
    keywords: ['import', 'same file', 'trash', 'restore'],
  },
  {
    id: 'duplicates',
    group: 'maintenance.duplicates',
    labelKey: 'settings.duplicates.heading',
    tooltipKey: 'settings.duplicates.hint',
    keywords: ['same image', 'archive'],
  },
  {
    id: 'rebuild',
    group: 'maintenance.repair',
    labelKey: 'settings.maintenance.rebuild',
    tooltipKey: 'settings.maintenance.rebuildHint',
    keywords: ['reset', 'repair'],
  },
  {
    id: 'agentAccess',
    group: 'maintenance.agents',
    labelKey: 'settings.agents.access',
    tooltipKey: 'settings.agents.accessHint',
    keywords: ['mcp', 'claude', 'codex'],
  },
  {
    id: 'importFolders',
    group: 'maintenance.agents',
    labelKey: 'settings.agents.importFolders',
    tooltipKey: 'settings.agents.importFoldersHint',
    keywords: ['mcp', 'allowed'],
  },
  {
    id: 'studioUpdates',
    group: 'updates.studio',
    labelKey: 'settings.group.updates',
    tooltipKey: 'settings.tip.studioUpdates',
    keywords: ['version', 'restart', 'check', 'update and restart'],
  },
  {
    id: 'updateChannel',
    group: 'updates.studio',
    labelKey: 'updates.channel',
    tooltipKey: 'updates.git',
    keywords: ['channel', 'releases', 'commits', 'main'],
  },
  {
    id: 'notifyUpdates',
    group: 'updates.studio',
    labelKey: 'settings.row.notifyUpdates',
    tooltipKey: 'settings.tip.notifyUpdates',
  },
  {
    id: 'aboutStudio',
    group: 'help.about',
    labelKey: 'settings.group.about',
    tooltipKey: 'settings.tip.aboutStudio',
    keywords: ['version', 'license', 'licence', 'github', 'support', 'bug', 'links', 'licencias'],
  },
  {
    id: 'gettingStarted',
    group: 'help.guide',
    labelKey: 'settings.row.gettingStarted',
    tooltipKey: 'settings.tip.gettingStarted',
    keywords: ['help', 'guide', 'keyboard', 'shortcuts', 'atajos', 'teclado'],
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

export function sectionOfRow(id: SettingsRowId): SettingsSectionId {
  return settingsGroup(settingsRow(id).group).section;
}

export type SettingsSearchResult = {
  row: SettingsRowDefinition;
  section: SettingsSectionId;
  label: string;
  context: string;
};

/**
 * Rows whose label, tooltip, group, section or keywords contain every word of the query.
 * `translate` turns message keys into the active language.
 */
export function searchSettings(
  query: string,
  translate: (key: MessageKey) => string,
  visibleSections: readonly SettingsSectionId[],
): SettingsSearchResult[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const results: SettingsSearchResult[] = [];
  for (const row of SETTINGS_ROWS as readonly SettingsRowDefinition[]) {
    const group = settingsGroup(row.group);
    if (!visibleSections.includes(group.section)) continue;
    const label = translate(row.labelKey);
    const sectionLabel = translate(settingsSection(group.section).labelKey);
    const groupLabel = translate(group.labelKey);
    const haystack = [
      label,
      row.tooltipKey ? translate(row.tooltipKey) : '',
      groupLabel,
      sectionLabel,
      ...(row.keywords ?? []),
    ]
      .join(' ')
      .toLowerCase();
    if (words.every((word) => haystack.includes(word))) {
      results.push({
        row,
        section: group.section,
        label,
        context: groupLabel === sectionLabel ? sectionLabel : `${sectionLabel} · ${groupLabel}`,
      });
    }
  }
  return results;
}
