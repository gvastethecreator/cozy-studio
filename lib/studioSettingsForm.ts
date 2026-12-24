import type { TranslationKey } from './i18n';
import type { GenerationProviderId } from '../packages/shared/src/generationContracts';
import type { PreferredWorkflow } from '../packages/shared/src/workflowCatalog';
import { OUTPUT_FOLDER_TOKENS } from '../packages/shared/src/outputLayout';
import {
  createDefaultEditableStudioSettings,
  DEFAULT_DUPLICATE_IMPORT_POLICY,
  type DuplicateImportPolicy,
  type EditableStudioSettings,
  type EditableStudioSettingsPatch,
  type StudioOutputSubfolderToken,
} from '../packages/shared/src/studioSettings';

export const OUTPUT_SUBFOLDER_PRESETS: {
  labelKey: TranslationKey;
  value: StudioOutputSubfolderToken[];
}[] = [
  { labelKey: 'settings.output.preset.flat', value: [] },
  { labelKey: 'settings.output.preset.workspace', value: ['workspace'] },
  { labelKey: 'settings.output.preset.date', value: ['date'] },
  { labelKey: 'settings.output.preset.workspaceDate', value: ['workspace', 'date'] },
  {
    labelKey: 'settings.output.preset.dateProviderWorkflow',
    value: ['date', 'provider', 'recipe'],
  },
  { labelKey: 'settings.output.preset.dateModelWorkflow', value: ['date', 'model', 'recipe'] },
  { labelKey: 'settings.output.preset.providerRecipe', value: ['provider', 'recipe'] },
  { labelKey: 'settings.output.preset.recipeDate', value: ['recipe', 'date'] },
  { labelKey: 'settings.output.preset.workflowDate', value: ['workflow', 'date'] },
  { labelKey: 'settings.output.preset.providerWorkflow', value: ['provider', 'workflow'] },
];

export interface StudioSettingsFormState {
  language: EditableStudioSettings['language'];
  preferredWorkflow: PreferredWorkflow;
  outputDirectory: string;
  defaultProviderId: GenerationProviderId;
  outputSubfolderPreset: string;
  outputFileNameTemplate: string;
  autoDetectOutputSources: boolean;
  notifyOnUpdates: boolean;
  giftPacks: boolean;
  storeLinks: boolean;
  updateChannel: EditableStudioSettings['updateChannel'];
  clearReviewJobsOnStartup: boolean;
  toolsPanelSide: EditableStudioSettings['toolsPanelSide'];
  jobsPanelSide: EditableStudioSettings['jobsPanelSide'];
  createThumbnailPosition: EditableStudioSettings['createThumbnailPosition'];
  defaultStyleIntensity: number;
  defaultStyleReferenceMode: EditableStudioSettings['defaultStyleReferenceMode'];
  mcpAccess: EditableStudioSettings['mcpAccess'];
  mcpAllowedImportRoots: string;
  chatgptCreditSpend: EditableStudioSettings['chatgptCreditSpend'];
  commandCenterCompactMode: boolean;
  intentionalStylesV1: boolean;
  autoTagGenerated: boolean;
  libraryDetailsPanel: boolean;
  showWorkspaceHistoryInCarousel: boolean;
  duplicateImports: DuplicateImportPolicy;
  providerDefaults: EditableStudioSettings['providerDefaults'];
}

export function encodeSubfolderTokens(value: StudioOutputSubfolderToken[]) {
  return value.join('/');
}

export function createInitialStudioSettingsFormState(): StudioSettingsFormState {
  return {
    language: 'en',
    defaultProviderId: 'chatgpt',
    preferredWorkflow: 'default',
    outputDirectory: '',
    outputSubfolderPreset: encodeSubfolderTokens([]),
    outputFileNameTemplate:
      createDefaultEditableStudioSettings().outputOrganization.fileNameTemplate,
    autoDetectOutputSources: true,
    notifyOnUpdates: false,
    giftPacks: true,
    storeLinks: true,
    updateChannel: 'commits',
    clearReviewJobsOnStartup: false,
    toolsPanelSide: 'left',
    jobsPanelSide: 'right',
    createThumbnailPosition: 'right',
    defaultStyleIntensity: 0.75,
    defaultStyleReferenceMode: 'preserve',
    mcpAccess: 'read',
    chatgptCreditSpend: 'ask',
    mcpAllowedImportRoots: '',
    commandCenterCompactMode: false,
    intentionalStylesV1: false,
    autoTagGenerated: true,
    libraryDetailsPanel: true,
    showWorkspaceHistoryInCarousel: true,
    duplicateImports: { ...DEFAULT_DUPLICATE_IMPORT_POLICY },
    providerDefaults: {},
  };
}

export function getStudioSettingsFormState(
  settings: EditableStudioSettings,
): StudioSettingsFormState {
  return {
    language: settings.language,
    defaultProviderId: settings.defaultProviderId,
    preferredWorkflow: settings.preferredWorkflow ?? 'default',
    outputDirectory: settings.outputDirectory ?? '',
    outputSubfolderPreset: encodeSubfolderTokens(settings.outputOrganization.subfolderTokens),
    outputFileNameTemplate: settings.outputOrganization.fileNameTemplate,
    autoDetectOutputSources: settings.autoDetectOutputSources,
    notifyOnUpdates: settings.notifyOnUpdates,
    giftPacks: settings.giftPacks ?? true,
    storeLinks: settings.storeLinks ?? true,
    updateChannel: settings.updateChannel,
    clearReviewJobsOnStartup: settings.clearReviewJobsOnStartup,
    toolsPanelSide: settings.toolsPanelSide,
    jobsPanelSide: settings.jobsPanelSide,
    createThumbnailPosition: settings.createThumbnailPosition ?? 'right',
    defaultStyleIntensity: settings.defaultStyleIntensity,
    defaultStyleReferenceMode: settings.defaultStyleReferenceMode,
    mcpAccess: settings.mcpAccess,
    chatgptCreditSpend: settings.chatgptCreditSpend,
    mcpAllowedImportRoots: settings.mcpAllowedImportRoots.join('\n'),
    commandCenterCompactMode: settings.commandCenterCompactMode,
    intentionalStylesV1: settings.intentionalStylesV1,
    autoTagGenerated: settings.autoTagGenerated ?? true,
    libraryDetailsPanel: settings.libraryDetailsPanel ?? true,
    showWorkspaceHistoryInCarousel: settings.showWorkspaceHistoryInCarousel ?? true,
    duplicateImports: { ...DEFAULT_DUPLICATE_IMPORT_POLICY, ...settings.duplicateImports },
    providerDefaults: settings.providerDefaults,
  };
}

export function buildStudioSettingsPatch(
  formState: StudioSettingsFormState,
): EditableStudioSettingsPatch {
  return {
    language: formState.language,
    defaultProviderId: formState.defaultProviderId,
    preferredWorkflow: formState.preferredWorkflow,
    outputDirectory: formState.outputDirectory.trim() || null,
    outputOrganization: {
      subfolderTokens: formState.outputSubfolderPreset
        .split('/')
        .filter((value): value is StudioOutputSubfolderToken =>
          (OUTPUT_FOLDER_TOKENS as readonly string[]).includes(value),
        ),
      fileNameTemplate: formState.outputFileNameTemplate,
    },
    autoDetectOutputSources: formState.autoDetectOutputSources,
    notifyOnUpdates: formState.notifyOnUpdates,
    giftPacks: formState.giftPacks,
    storeLinks: formState.storeLinks,
    updateChannel: formState.updateChannel,
    clearReviewJobsOnStartup: formState.clearReviewJobsOnStartup,
    toolsPanelSide: formState.toolsPanelSide,
    jobsPanelSide: formState.jobsPanelSide,
    createThumbnailPosition: formState.createThumbnailPosition,
    defaultStyleIntensity: formState.defaultStyleIntensity,
    defaultStyleReferenceMode: formState.defaultStyleReferenceMode,
    mcpAccess: formState.mcpAccess,
    chatgptCreditSpend: formState.chatgptCreditSpend,
    mcpAllowedImportRoots: formState.mcpAllowedImportRoots
      .split(/\r?\n/)
      .map((root) => root.trim())
      .filter(Boolean),
    commandCenterCompactMode: formState.commandCenterCompactMode,
    intentionalStylesV1: formState.intentionalStylesV1,
    autoTagGenerated: formState.autoTagGenerated,
    libraryDetailsPanel: formState.libraryDetailsPanel,
    showWorkspaceHistoryInCarousel: formState.showWorkspaceHistoryInCarousel,
    duplicateImports: formState.duplicateImports,
    providerDefaults: formState.providerDefaults,
  };
}

/** Only what changed, so a save never touches what an agent or another window changed meanwhile. */
export function changedStudioSettingsPatch(
  before: StudioSettingsFormState,
  next: StudioSettingsFormState,
): EditableStudioSettingsPatch {
  const from = buildStudioSettingsPatch(before);
  const to = buildStudioSettingsPatch(next);
  return Object.fromEntries(
    Object.entries(to).filter(
      ([key, value]) => JSON.stringify(value) !== JSON.stringify(from[key as keyof typeof from]),
    ),
  );
}
