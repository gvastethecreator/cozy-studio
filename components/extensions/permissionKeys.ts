import type { TranslationKey } from '../../lib/i18n';
import type { CodeExtensionPermission } from '../../packages/shared/src/extensionApi/manifest';
export const PERMISSION_KEYS: Record<CodeExtensionPermission, TranslationKey> = {
  storage: 'extensions.permission.storage',
  'catalog.read': 'extensions.permission.catalogRead',
  'catalog.organize': 'extensions.permission.catalogOrganize',
  'generation.submit': 'extensions.permission.generationSubmit',
  'analysis.run': 'extensions.permission.analysisRun',
  'jobs.read': 'extensions.permission.jobsRead',
  'jobs.submit': 'extensions.permission.jobsSubmit',
  runtime: 'extensions.permission.runtime',
  'workflows.contribute': 'extensions.permission.workflowsContribute',
  'workflows.pixels': 'extensions.permission.workflowPixels',
  'workflows.runs': 'extensions.permission.workflowRuns',
  'outputs.capture': 'extensions.permission.outputsCapture',
  'providers.presets': 'extensions.permission.providersPresets',
  'providers.contribute': 'extensions.permission.providersContribute',
  'credentials.broker': 'extensions.permission.credentialsBroker',
  'wildcards.read': 'extensions.permission.wildcardsRead',
  'helpers.read': 'extensions.permission.helpersRead',
  'comfy.launch': 'extensions.permission.comfyLaunch',
  'images.process': 'extensions.permission.imagesProcess',
  'library.save': 'extensions.permission.librarySave',
};
