import type { CodexServiceTier } from './types';
import { HELPER_ID_PATTERN } from './helpers/limits';
import type { GenerationProviderId } from './generationContracts';
import { isPreferredWorkflow, type PreferredWorkflow } from './workflowCatalog';
import { normalizeDisabledWorkflowModules, type WorkflowModuleId } from './workflowModules';
import { isRecord } from './types';
import type { WildcardDefaultMode } from './wildcards/types';
import type { RepositoryUpdateChannel } from './repositoryUpdates';
import { isCodexHttpImageModel, type CodexHttpImageModel } from './codexExecutionContract';
import { isChatgptCreditSpendPolicy, type ChatgptCreditSpendPolicy } from './chatgptUsage';
import {
  createDefaultOnboardingProgress,
  parseOnboardingProgress,
  type OnboardingProgress,
} from './onboardingContracts';

const EDITABLE_STUDIO_SETTINGS_VERSION = 'editable-studio-settings/v2' as const;

export type StudioMcpAccess = 'off' | 'read' | 'organize' | 'write';

/** UI language. English is the default and the source dictionary. */
export type StudioLanguage = 'en' | 'es';

export type StudioOutputMode = 'studio_library' | 'external_source';
export type StudioOutputSubfolderToken =
  | 'workspace'
  | 'date'
  | 'provider'
  | 'model'
  | 'recipe'
  | 'workflow';

export interface ProviderDefaultSettings {
  providerId: GenerationProviderId;
  model: string | null;
  imageModel?: CodexHttpImageModel | null;
  reasoningEffort: string | null;
  serviceTier: Exclude<CodexServiceTier, 'standard'> | null;
}

export interface StudioOutputOrganizationSettings {
  subfolderTokens: StudioOutputSubfolderToken[];
  fileNameTemplate: string;
}

export interface EditableStudioSettings {
  language: StudioLanguage;
  preferredWorkflow: PreferredWorkflow;
  outputDirectory: string | null;
  outputDirectoryId: string | null;
  schemaVersion: typeof EDITABLE_STUDIO_SETTINGS_VERSION;
  defaultProviderId: GenerationProviderId;
  defaultOutputMode: StudioOutputMode;
  autoDetectOutputSources: boolean;
  notifyOnUpdates: boolean;
  updateChannel: RepositoryUpdateChannel;
  clearReviewJobsOnStartup: boolean;
  toolsPanelSide: 'left' | 'right';
  jobsPanelSide: 'left' | 'right';
  /** Where Create shows the result thumbnails: a column right of the image or a row below it. */
  createThumbnailPosition: 'right' | 'below';
  defaultStyleIntensity: number;
  defaultStyleReferenceMode: 'preserve' | 'reinterpret';
  mcpAccess: StudioMcpAccess;
  mcpAllowedImportRoots: string[];
  /** What Studio does when the ChatGPT usage window is used up and jobs would spend credits. */
  chatgptCreditSpend: ChatgptCreditSpendPolicy;
  commandCenterCompactMode: boolean;
  intentionalStylesV1: boolean;
  /**
   * A new generated image without tags of its own gets the workspace's existing tags that its
   * prompt names. No model call; never invents a tag.
   */
  autoTagGenerated: boolean;
  /** Library: selecting images opens the details panel on the right. */
  libraryDetailsPanel: boolean;
  /** Optional workflow modules the user turned off (ADR 0011). */
  disabledWorkflowModules: WorkflowModuleId[];
  /**
   * Modules that are not published: always off and absent from every list. Set by the server from
   * the developer switch; never stored and not part of a patch.
   */
  hiddenWorkflowModules: WorkflowModuleId[];
  /** Wildcard lists (ADR 0021): the `@` menu, sources the user turned off, the batch mode. */
  wildcards: WildcardSettings;
  /** Helpers (ADR 0021): helpers the user turned off and the ones pinned in Create. */
  helpers: HelperSettings;
  /** What an import does with bytes the Library already holds (Content Identity). */
  duplicateImports: DuplicateImportPolicy;
  /** Where the user is in the guided setup. */
  onboardingProgress: OnboardingProgress;
  showWorkspaceHistoryInCarousel: boolean;
  preferredLibraryId: string | null;
  preferredOutputPath: string | null;
  outputOrganization: StudioOutputOrganizationSettings;
  providerDefaults: Record<string, ProviderDefaultSettings>;
  updatedAt: string | null;
}

export type EditableProviderDefaultsPatch = Record<
  string,
  Partial<ProviderDefaultSettings> | null | undefined
>;

export interface EditableStudioSettingsPatch {
  language?: StudioLanguage;
  preferredWorkflow?: PreferredWorkflow;
  outputDirectory?: string | null;
  defaultProviderId?: GenerationProviderId;
  defaultOutputMode?: StudioOutputMode;
  autoDetectOutputSources?: boolean;
  notifyOnUpdates?: boolean;
  updateChannel?: RepositoryUpdateChannel;
  clearReviewJobsOnStartup?: boolean;
  toolsPanelSide?: 'left' | 'right';
  jobsPanelSide?: 'left' | 'right';
  createThumbnailPosition?: 'right' | 'below';
  defaultStyleIntensity?: number;
  defaultStyleReferenceMode?: 'preserve' | 'reinterpret';
  mcpAccess?: StudioMcpAccess;
  mcpAllowedImportRoots?: string[];
  chatgptCreditSpend?: ChatgptCreditSpendPolicy;
  commandCenterCompactMode?: boolean;
  intentionalStylesV1?: boolean;
  autoTagGenerated?: boolean;
  libraryDetailsPanel?: boolean;
  disabledWorkflowModules?: WorkflowModuleId[];
  wildcards?: Partial<WildcardSettings>;
  helpers?: Partial<HelperSettings>;
  duplicateImports?: Partial<DuplicateImportPolicy>;
  onboardingProgress?: OnboardingProgress;
  showWorkspaceHistoryInCarousel?: boolean;
  preferredLibraryId?: string | null;
  preferredOutputPath?: string | null;
  outputOrganization?: Partial<StudioOutputOrganizationSettings> | null;
  providerDefaults?: EditableProviderDefaultsPatch;
}

export interface WildcardSettings {
  /** Create suggests lists when the user types `@`. Tokens still resolve when it is off. */
  enabled: boolean;
  /** Source ids (`user.<slug>` or an extension id) whose lists Studio leaves out. */
  disabledSources: string[];
  /** How a batch picks when the request names no mode. */
  batchMode: WildcardDefaultMode;
}

export const WILDCARD_SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,199}$/;

/** Keeps the known fields of a wildcard settings patch. */
export function sanitizeWildcardSettingsPatch(value: unknown): Partial<WildcardSettings> | null {
  if (!isRecord(value)) return null;
  const patch: Partial<WildcardSettings> = {};
  if (typeof value.enabled === 'boolean') patch.enabled = value.enabled;
  if (Array.isArray(value.disabledSources))
    patch.disabledSources = [
      ...new Set(
        value.disabledSources.filter(
          (id): id is string => typeof id === 'string' && WILDCARD_SOURCE_ID_PATTERN.test(id),
        ),
      ),
    ].slice(0, 500);
  if (value.batchMode === 'perImage' || value.batchMode === 'perBatch')
    patch.batchMode = value.batchMode;
  return patch;
}

export interface HelperSettings {
  /** Helper ids (`<source>:<name>`) the user turned off: never matched, refused when asked by id. */
  disabled: string[];
  /** Helper ids pinned in Create: they stay active whatever styles are applied. */
  pinned: string[];
}

export const HELPER_MAX_PINNED = 10;

/**
 * What an External Output Source import does when the exact bytes are already in the Library, and
 * whether a Trash restore goes ahead when the workspace already holds a live copy.
 */
export interface DuplicateImportPolicy {
  /** A live copy in the same workspace: link to it (`link`) or copy the file anyway (`import`). */
  sameWorkspace: 'link' | 'import';
  /** A copy in another workspace: import with a note (`import`) or leave the file out (`skip`). */
  otherWorkspace: 'import' | 'skip';
  /** A copy in the workspace Trash: bring it back (`restore`) or import a new copy (`import`). */
  trash: 'restore' | 'import';
}

export const DEFAULT_DUPLICATE_IMPORT_POLICY: DuplicateImportPolicy = {
  sameWorkspace: 'link',
  otherWorkspace: 'import',
  trash: 'restore',
};

/** Keeps the known fields of a duplicate import policy patch. */
export function sanitizeDuplicateImportPolicyPatch(
  value: unknown,
): Partial<DuplicateImportPolicy> | null {
  if (!isRecord(value)) return null;
  const patch: Partial<DuplicateImportPolicy> = {};
  if (value.sameWorkspace === 'link' || value.sameWorkspace === 'import')
    patch.sameWorkspace = value.sameWorkspace;
  if (value.otherWorkspace === 'import' || value.otherWorkspace === 'skip')
    patch.otherWorkspace = value.otherWorkspace;
  if (value.trash === 'restore' || value.trash === 'import') patch.trash = value.trash;
  return patch;
}

function helperIdList(value: unknown, max: number): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return [
    ...new Set(
      value.filter(
        (id): id is string =>
          typeof id === 'string' && id.length <= 270 && HELPER_ID_PATTERN.test(id),
      ),
    ),
  ].slice(0, max);
}

/** Keeps the known fields of a helper settings patch. */
export function sanitizeHelperSettingsPatch(value: unknown): Partial<HelperSettings> | null {
  if (!isRecord(value)) return null;
  const patch: Partial<HelperSettings> = {};
  const disabled = helperIdList(value.disabled, 500);
  if (disabled) patch.disabled = disabled;
  const pinned = helperIdList(value.pinned, HELPER_MAX_PINNED);
  if (pinned) patch.pinned = pinned;
  return patch;
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function cleanProviderId(value: unknown): GenerationProviderId | null {
  return cleanString(value) as GenerationProviderId | null;
}

function cleanOutputMode(value: unknown): StudioOutputMode | null {
  return value === 'studio_library' || value === 'external_source' ? value : null;
}

function cleanServiceTier(value: unknown): Exclude<CodexServiceTier, 'standard'> | null {
  return value === 'fast' || value === 'flex' ? value : null;
}

function cleanSubfolderTokens(value: unknown): StudioOutputSubfolderToken[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const allowed = new Set<StudioOutputSubfolderToken>([
    'workspace',
    'date',
    'provider',
    'model',
    'recipe',
    'workflow',
  ]);
  const tokens = value.filter((item): item is StudioOutputSubfolderToken => allowed.has(item));
  return tokens.filter((token, index) => tokens.indexOf(token) === index).slice(0, 6);
}

function cleanFileNameTemplate(value: unknown) {
  const template = cleanString(value);
  if (!template) return undefined;
  return template.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-').slice(0, 120);
}

function sanitizeOutputOrganizationPatch(
  value: unknown,
): Partial<StudioOutputOrganizationSettings> | undefined {
  if (!isRecord(value)) return undefined;

  const patch: Partial<StudioOutputOrganizationSettings> = {};
  const subfolderTokens = cleanSubfolderTokens(value.subfolderTokens);
  const fileNameTemplate = cleanFileNameTemplate(value.fileNameTemplate);

  if (subfolderTokens) patch.subfolderTokens = subfolderTokens;
  if (fileNameTemplate) patch.fileNameTemplate = fileNameTemplate;

  return Object.keys(patch).length > 0 ? patch : undefined;
}

function sanitizeProviderDefaultsPatch(value: unknown): EditableProviderDefaultsPatch | undefined {
  if (!isRecord(value)) return undefined;

  const providerDefaults: EditableProviderDefaultsPatch = {};

  for (const [key, rawDefault] of Object.entries(value)) {
    const providerKey = cleanString(key);
    if (!providerKey) continue;

    if (rawDefault === null) {
      providerDefaults[providerKey] = null;
      continue;
    }

    if (!isRecord(rawDefault)) continue;

    const providerPatch: Partial<ProviderDefaultSettings> = {};
    const providerId =
      cleanProviderId(rawDefault.providerId) ?? (providerKey as GenerationProviderId);
    providerPatch.providerId = providerId;

    if ('model' in rawDefault) {
      if (rawDefault.model === null || typeof rawDefault.model === 'string') {
        providerPatch.model = cleanString(rawDefault.model);
      }
    }
    if (providerKey === 'chatgpt' && 'imageModel' in rawDefault) {
      if (rawDefault.imageModel === null || isCodexHttpImageModel(rawDefault.imageModel)) {
        providerPatch.imageModel = rawDefault.imageModel;
      }
    }

    if ('reasoningEffort' in rawDefault) {
      if (rawDefault.reasoningEffort === null || typeof rawDefault.reasoningEffort === 'string') {
        providerPatch.reasoningEffort = cleanString(rawDefault.reasoningEffort);
      }
    }

    if ('serviceTier' in rawDefault) {
      providerPatch.serviceTier = cleanServiceTier(rawDefault.serviceTier);
    }

    providerDefaults[providerKey] = providerPatch;
  }

  return Object.keys(providerDefaults).length > 0 ? providerDefaults : undefined;
}

export function createDefaultEditableStudioSettings(): EditableStudioSettings {
  return {
    schemaVersion: EDITABLE_STUDIO_SETTINGS_VERSION,
    language: 'en',
    preferredWorkflow: 'default',
    outputDirectory: null,
    outputDirectoryId: null,
    defaultProviderId: 'chatgpt',
    defaultOutputMode: 'studio_library',
    autoDetectOutputSources: true,
    notifyOnUpdates: false,
    updateChannel: 'commits',
    clearReviewJobsOnStartup: false,
    toolsPanelSide: 'left',
    jobsPanelSide: 'right',
    createThumbnailPosition: 'right',
    defaultStyleIntensity: 0.75,
    defaultStyleReferenceMode: 'preserve',
    mcpAccess: 'read',
    mcpAllowedImportRoots: [],
    chatgptCreditSpend: 'ask',
    commandCenterCompactMode: false,
    intentionalStylesV1: false,
    autoTagGenerated: true,
    libraryDetailsPanel: true,
    disabledWorkflowModules: [],
    hiddenWorkflowModules: [],
    wildcards: { enabled: true, disabledSources: [], batchMode: 'perImage' },
    helpers: { disabled: [], pinned: [] },
    duplicateImports: { ...DEFAULT_DUPLICATE_IMPORT_POLICY },
    onboardingProgress: createDefaultOnboardingProgress(),
    showWorkspaceHistoryInCarousel: true,
    preferredLibraryId: null,
    preferredOutputPath: null,
    outputOrganization: {
      // Date, time and the queued generation sequence keep names in chronological order.
      subfolderTokens: [],
      fileNameTemplate: '{timestampUtc}_{generation}_{style}_{prompt}',
    },
    providerDefaults: {
      codex: {
        providerId: 'codex',
        model: null,
        reasoningEffort: null,
        serviceTier: null,
      },
    },
    updatedAt: null,
  };
}

export function sanitizeEditableStudioSettingsPatch(value: unknown): EditableStudioSettingsPatch {
  if (!isRecord(value)) return {};

  const patch: EditableStudioSettingsPatch = {};
  if (value.updateChannel === 'commits' || value.updateChannel === 'releases')
    patch.updateChannel = value.updateChannel;
  if (value.language === 'en' || value.language === 'es') patch.language = value.language;
  if (value.toolsPanelSide === 'left' || value.toolsPanelSide === 'right')
    patch.toolsPanelSide = value.toolsPanelSide;
  if (value.jobsPanelSide === 'left' || value.jobsPanelSide === 'right')
    patch.jobsPanelSide = value.jobsPanelSide;
  if (value.createThumbnailPosition === 'right' || value.createThumbnailPosition === 'below')
    patch.createThumbnailPosition = value.createThumbnailPosition;
  if (isPreferredWorkflow(value.preferredWorkflow))
    patch.preferredWorkflow = value.preferredWorkflow;
  if (
    'outputDirectory' in value &&
    (value.outputDirectory === null || typeof value.outputDirectory === 'string')
  )
    patch.outputDirectory = cleanString(value.outputDirectory);
  const defaultProviderId = cleanProviderId(value.defaultProviderId);
  const defaultOutputMode = cleanOutputMode(value.defaultOutputMode);
  const preferredLibraryId =
    'preferredLibraryId' in value
      ? value.preferredLibraryId === null
        ? null
        : cleanString(value.preferredLibraryId)
      : undefined;
  const preferredOutputPath =
    'preferredOutputPath' in value
      ? value.preferredOutputPath === null
        ? null
        : cleanString(value.preferredOutputPath)
      : undefined;
  const providerDefaults = sanitizeProviderDefaultsPatch(value.providerDefaults);
  const outputOrganization = sanitizeOutputOrganizationPatch(value.outputOrganization);

  if (defaultProviderId) patch.defaultProviderId = defaultProviderId;
  if (defaultOutputMode) patch.defaultOutputMode = defaultOutputMode;
  if (typeof value.autoDetectOutputSources === 'boolean') {
    patch.autoDetectOutputSources = value.autoDetectOutputSources;
  }
  if (
    value.mcpAccess === 'off' ||
    value.mcpAccess === 'read' ||
    value.mcpAccess === 'organize' ||
    value.mcpAccess === 'write'
  ) {
    patch.mcpAccess = value.mcpAccess;
  }
  if (isChatgptCreditSpendPolicy(value.chatgptCreditSpend))
    patch.chatgptCreditSpend = value.chatgptCreditSpend;
  if (Array.isArray(value.mcpAllowedImportRoots)) {
    patch.mcpAllowedImportRoots = [
      ...new Set(
        value.mcpAllowedImportRoots
          .filter((root): root is string => typeof root === 'string')
          .map((root) => root.trim())
          .filter((root) => root.length > 0 && root.length <= 4096 && !root.includes('\0')),
      ),
    ];
  }

  if (typeof value.notifyOnUpdates === 'boolean') {
    patch.notifyOnUpdates = value.notifyOnUpdates;
  }
  if (typeof value.clearReviewJobsOnStartup === 'boolean') {
    patch.clearReviewJobsOnStartup = value.clearReviewJobsOnStartup;
  }
  if (
    typeof value.defaultStyleIntensity === 'number' &&
    Number.isFinite(value.defaultStyleIntensity)
  ) {
    patch.defaultStyleIntensity = Math.max(
      0.1,
      Math.min(1, Number(value.defaultStyleIntensity.toFixed(2))),
    );
  }
  if (
    value.defaultStyleReferenceMode === 'preserve' ||
    value.defaultStyleReferenceMode === 'reinterpret'
  ) {
    patch.defaultStyleReferenceMode = value.defaultStyleReferenceMode;
  }
  if (typeof value.commandCenterCompactMode === 'boolean') {
    patch.commandCenterCompactMode = value.commandCenterCompactMode;
  }
  if (typeof value.showWorkspaceHistoryInCarousel === 'boolean') {
    patch.showWorkspaceHistoryInCarousel = value.showWorkspaceHistoryInCarousel;
  }
  if (typeof value.intentionalStylesV1 === 'boolean') {
    patch.intentionalStylesV1 = value.intentionalStylesV1;
  }
  if (typeof value.autoTagGenerated === 'boolean') {
    patch.autoTagGenerated = value.autoTagGenerated;
  }
  if (typeof value.libraryDetailsPanel === 'boolean') {
    patch.libraryDetailsPanel = value.libraryDetailsPanel;
  }
  const wildcards = sanitizeWildcardSettingsPatch(value.wildcards);
  if (wildcards) patch.wildcards = wildcards;
  const helpers = sanitizeHelperSettingsPatch(value.helpers);
  if (helpers) patch.helpers = helpers;
  const duplicateImports = sanitizeDuplicateImportPolicyPatch(value.duplicateImports);
  if (duplicateImports) patch.duplicateImports = duplicateImports;
  if (Array.isArray(value.disabledWorkflowModules)) {
    patch.disabledWorkflowModules = normalizeDisabledWorkflowModules(value.disabledWorkflowModules);
  }
  const onboardingProgress = parseOnboardingProgress(value.onboardingProgress);
  if (onboardingProgress) patch.onboardingProgress = onboardingProgress;
  if (preferredLibraryId !== undefined) patch.preferredLibraryId = preferredLibraryId;
  if (preferredOutputPath !== undefined) patch.preferredOutputPath = preferredOutputPath;
  if (outputOrganization) patch.outputOrganization = outputOrganization;
  if (providerDefaults) patch.providerDefaults = providerDefaults;

  return patch;
}

export function normalizeEditableStudioSettings(value: unknown): EditableStudioSettings {
  const defaults = createDefaultEditableStudioSettings();
  if (!isRecord(value)) return defaults;
  let stored = value;

  // Upgrade only the previous default. Custom templates and captured job layouts stay intact.
  const outputOrganization = value.outputOrganization;
  if (
    value.schemaVersion === 'editable-studio-settings/v1' &&
    isRecord(outputOrganization) &&
    outputOrganization.fileNameTemplate === '{date}_{style}_{prompt}'
  ) {
    stored = {
      ...value,
      outputOrganization: {
        ...outputOrganization,
        fileNameTemplate: defaults.outputOrganization.fileNameTemplate,
      },
    };
  }

  return {
    ...mergeEditableStudioSettingsPatch(
      {
        ...defaults,
        updatedAt: cleanString(stored.updatedAt),
      },
      stored,
      cleanString(stored.updatedAt),
    ),
    outputDirectoryId: cleanString(stored.outputDirectoryId),
  };
}

export function mergeEditableStudioSettingsPatch(
  current: EditableStudioSettings,
  value: unknown,
  updatedAt: string | null = new Date().toISOString(),
): EditableStudioSettings {
  const patch = sanitizeEditableStudioSettingsPatch(value);
  const providerDefaults = { ...current.providerDefaults };

  for (const [key, providerPatch] of Object.entries(patch.providerDefaults ?? {})) {
    if (providerPatch === null) {
      delete providerDefaults[key];
      continue;
    }
    if (!providerPatch) continue;

    const currentDefault = providerDefaults[key] ?? {
      providerId: key as GenerationProviderId,
      model: null,
      reasoningEffort: null,
      serviceTier: null,
    };

    providerDefaults[key] = {
      providerId: providerPatch.providerId ?? currentDefault.providerId,
      model: 'model' in providerPatch ? (providerPatch.model ?? null) : currentDefault.model,
      ...(key === 'chatgpt' && ('imageModel' in providerPatch || 'imageModel' in currentDefault)
        ? {
            imageModel:
              'imageModel' in providerPatch
                ? (providerPatch.imageModel ?? null)
                : currentDefault.imageModel,
          }
        : {}),
      reasoningEffort:
        'reasoningEffort' in providerPatch
          ? (providerPatch.reasoningEffort ?? null)
          : currentDefault.reasoningEffort,
      serviceTier:
        'serviceTier' in providerPatch
          ? (providerPatch.serviceTier ?? null)
          : currentDefault.serviceTier,
    };
  }

  return {
    schemaVersion: EDITABLE_STUDIO_SETTINGS_VERSION,
    language: patch.language ?? current.language ?? 'en',
    preferredWorkflow: patch.preferredWorkflow ?? current.preferredWorkflow ?? 'default',
    outputDirectory:
      patch.outputDirectory !== undefined
        ? patch.outputDirectory
        : (current.outputDirectory ?? null),
    outputDirectoryId: current.outputDirectoryId ?? null,
    defaultProviderId: patch.defaultProviderId ?? current.defaultProviderId,
    defaultOutputMode: patch.defaultOutputMode ?? current.defaultOutputMode,
    autoDetectOutputSources: patch.autoDetectOutputSources ?? current.autoDetectOutputSources,
    mcpAccess: patch.mcpAccess ?? current.mcpAccess ?? 'read',
    mcpAllowedImportRoots: patch.mcpAllowedImportRoots ?? current.mcpAllowedImportRoots ?? [],
    chatgptCreditSpend: patch.chatgptCreditSpend ?? current.chatgptCreditSpend ?? 'ask',
    notifyOnUpdates: patch.notifyOnUpdates ?? current.notifyOnUpdates ?? false,
    updateChannel: patch.updateChannel ?? current.updateChannel ?? 'commits',
    clearReviewJobsOnStartup:
      patch.clearReviewJobsOnStartup ?? current.clearReviewJobsOnStartup ?? false,
    toolsPanelSide: patch.toolsPanelSide ?? current.toolsPanelSide ?? 'left',
    jobsPanelSide: patch.jobsPanelSide ?? current.jobsPanelSide ?? 'right',
    createThumbnailPosition:
      patch.createThumbnailPosition ?? current.createThumbnailPosition ?? 'right',
    defaultStyleIntensity: patch.defaultStyleIntensity ?? current.defaultStyleIntensity ?? 0.75,
    defaultStyleReferenceMode:
      patch.defaultStyleReferenceMode ?? current.defaultStyleReferenceMode ?? 'preserve',
    commandCenterCompactMode: patch.commandCenterCompactMode ?? current.commandCenterCompactMode,
    intentionalStylesV1: patch.intentionalStylesV1 ?? current.intentionalStylesV1,
    autoTagGenerated: patch.autoTagGenerated ?? current.autoTagGenerated ?? true,
    libraryDetailsPanel: patch.libraryDetailsPanel ?? current.libraryDetailsPanel ?? true,
    disabledWorkflowModules: patch.disabledWorkflowModules ?? current.disabledWorkflowModules ?? [],
    hiddenWorkflowModules: normalizeDisabledWorkflowModules(current.hiddenWorkflowModules),
    wildcards: {
      enabled: patch.wildcards?.enabled ?? current.wildcards?.enabled ?? true,
      disabledSources: patch.wildcards?.disabledSources ?? current.wildcards?.disabledSources ?? [],
      batchMode: patch.wildcards?.batchMode ?? current.wildcards?.batchMode ?? 'perImage',
    },
    helpers: {
      disabled: patch.helpers?.disabled ?? current.helpers?.disabled ?? [],
      pinned: patch.helpers?.pinned ?? current.helpers?.pinned ?? [],
    },
    duplicateImports: {
      ...DEFAULT_DUPLICATE_IMPORT_POLICY,
      ...current.duplicateImports,
      ...patch.duplicateImports,
    },
    onboardingProgress:
      patch.onboardingProgress ?? current.onboardingProgress ?? createDefaultOnboardingProgress(),
    showWorkspaceHistoryInCarousel:
      patch.showWorkspaceHistoryInCarousel ?? current.showWorkspaceHistoryInCarousel ?? true,
    preferredLibraryId:
      patch.preferredLibraryId !== undefined
        ? patch.preferredLibraryId
        : current.preferredLibraryId,
    preferredOutputPath:
      patch.preferredOutputPath !== undefined
        ? patch.preferredOutputPath
        : current.preferredOutputPath,
    outputOrganization: {
      subfolderTokens:
        patch.outputOrganization?.subfolderTokens ?? current.outputOrganization.subfolderTokens,
      fileNameTemplate:
        patch.outputOrganization?.fileNameTemplate ?? current.outputOrganization.fileNameTemplate,
    },
    providerDefaults,
    updatedAt,
  };
}
