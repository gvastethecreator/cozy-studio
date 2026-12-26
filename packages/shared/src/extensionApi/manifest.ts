import {
  isGenerationTaskKind,
  type GenerationOutputFidelity,
  type GenerationTaskKind,
} from '../generationContracts';
import { PROVIDER_FEATURES, type WorkflowProviderRequirements } from '../providers/manifest';
import { HELPER_ID_PATTERN, HELPER_MAX_IDS } from '../helpers/limits';
import { validInstructionFields } from '../wildcards/fields';
import { isRecord } from '../types';
import { parseProviderContributions, type CodeExtensionProvider } from './providers';
import { RUNTIME_KINDS, type RuntimeKind } from './runtime';

// Code extensions (ADR 0016): the `code` block of an `extension.json` with kind `code`, and its
// parser. The manifest is read without starting a process, so tools, permissions and the rail
// item are all declared here.

/** Studio's Extension API version. A minor version only adds; a major version may remove. */
export const STUDIO_EXTENSION_API_VERSION = '1.44.0' as const;

/** The closed permission list of Extension API v1. The host refuses every call it does not grant. */
export const CODE_EXTENSION_PERMISSIONS = [
  'storage',
  'catalog.read',
  'catalog.organize',
  'jobs.read',
  'jobs.submit',
  'analysis.run',
  'generation.submit',
  'runtime',
  'workflows.contribute',
  'workflows.pixels',
  'workflows.runs',
  'outputs.capture',
  'providers.presets',
  'providers.contribute',
  'credentials.broker',
  'wildcards.read',
  'helpers.read',
  'comfy.launch',
  'images.process',
  'library.save',
] as const;
export type CodeExtensionPermission = (typeof CODE_EXTENSION_PERMISSIONS)[number];

/** Agent access a tool needs, matching Studio's `mcpAccess` levels. */
export const CODE_EXTENSION_TOOL_ACCESS = ['read', 'organize', 'write'] as const;
export type CodeExtensionToolAccess = (typeof CODE_EXTENSION_TOOL_ACCESS)[number];

/** Tool prefixes that belong to Studio and its built-in modules. */
export const RESERVED_MCP_TOOL_PREFIXES = ['studio_', 'page_'] as const;

/**
 * Generic rail icons Studio draws for extensions (`banner` to `volume` since 1.40.0). An unknown key
 * falls back to `puzzle`.
 */
export const CODE_EXTENSION_RAIL_ICONS = [
  'puzzle',
  'tags',
  'sparkles',
  'wand',
  'photo',
  'folders',
  'flask',
  'layout',
  'scissors',
  'banner',
  'box',
  'eye',
  'shapes',
  'message',
  'volume',
] as const;
export type CodeExtensionRailIcon = (typeof CODE_EXTENSION_RAIL_ICONS)[number];

/**
 * Generic workflow icons Studio draws (API 1.3.2; `table` since 1.22.0, `banner` to `volume` since
 * 1.40.0). An unknown key falls back to a neutral icon.
 */
export const CODE_EXTENSION_WORKFLOW_ICONS = [
  'image',
  'wand',
  'sphere',
  'layers',
  'bulb',
  'split',
  'camera-rotate',
  'user',
  'users',
  'run',
  'play',
  'buildings',
  'shirt',
  'crop',
  'camera',
  'movie',
  'clock',
  'grid',
  'database',
  'table',
  'banner',
  'box',
  'eye',
  'shapes',
  'message',
  'volume',
] as const;
export type CodeExtensionWorkflowIcon = (typeof CODE_EXTENSION_WORKFLOW_ICONS)[number];

export interface CodeExtensionTool {
  /** API 1.26.0. Offer a read or organize tool on the open page as well. */
  webMcp?: true;
  name: string;
  /** API 1.13.0. One specific run action, authorized separately for each MCP invocation. */
  runAction?: 'outputs.capture' | 'jobs.submit';
  /** API 1.42.0. One text turn per Full control invocation. */
  textRequest?: true;
  access: CodeExtensionToolAccess;
  description: string;
  /** Relative path of the tool's JSON Schema for its arguments. */
  input: string;
}

export interface CodeExtensionRail {
  icon: string;
  /** Key of the label under `ext.<id>.*`; the shell shows `labels` or the title before code loads. */
  labelKey?: string;
  labels?: Partial<Record<'en' | 'es', string>>;
}

const VIEW_PLACEMENTS = [
  'header',
  'create',
  'reference',
  'image',
  'viewer',
  'selection',
  'drop',
  'page',
] as const;
export interface ExtensionViewAction {
  id: string;
  labels: { en: string; es: string };
  placements: (typeof VIEW_PLACEMENTS)[number][];
  target: 'main' | 'dock';
  /** Allowed intent values for the page tool. */
  intents?: string[];
}

export interface CodeExtensionContributions {
  viewActions?: ExtensionViewAction[];
  keepMounted?: boolean;
  /** A relative GET route returning {imageIds:string[]}. */
  imageBadge?: { path: string; labels: ExtensionViewAction['labels'] };
  rail?: CodeExtensionRail;
  settingsPanel?: boolean;
  /** API 1.42.0. An inline Create prompt action. */
  promptAction?: boolean;
  libraryActions?: string[];
  /** API 1.39.0. The server answers Library ranking and status requests. */
  librarySearch?: boolean;
  /**
   * API 1.2.0: one of the extension's own tools with `read` access that proposes image names.
   * Studio's rename dialog calls it with `{imageIds}` (at most 4) and reads
   * `{names: [{imageId, name}]}`.
   */
  imageNames?: string;
  /** API 1.3.0: Create workflows, declared statically (ADR 0019). Needs `workflows.contribute`. */
  workflows?: CodeExtensionWorkflow[];
  /**
   * API 1.4.0: ComfyUI provider presets, read statically (ADR 0017). Each file is a
   * `.cozy-provider.json` with a `preset` block. Needs `providers.presets`.
   */
  providerPresets?: CodeExtensionProviderPreset[];
  /** API 1.17.0 added review. Execution requires a minimum API of 1.18.0. */
  providers?: CodeExtensionProvider[];
  /** API 1.4.0: the path of the model catalog the presets resolve their files from. */
  modelSets?: string;
  /** API 1.5.0: wildcard lists in the compiled format of ADR 0021, read without a process. */
  wildcards?: string;
  /**
   * API 1.5.0: helpers (ADR 0021), each the path of a `<name>/SKILL.md` whose `name` matches its
   * folder. Read without a process; `scripts/` and `allowed-tools` are ignored.
   */
  helpers?: string[];
  /**
   * API 1.6.0: Create's "ComfyUI is not running" notice offers Start ComfyUI and calls the
   * server's `comfyLauncher.start`. Needs a `server` and `comfy.launch`.
   */
  comfyLauncher?: boolean;
}

/** One provider preset of a code extension; Studio reads the file without starting a process. */
export interface CodeExtensionProviderPreset {
  id: string;
  /** Relative path of the preset file, such as `presets/quick.cozy-provider.json`. */
  file: string;
  labels: { en: CodeExtensionWorkflowLabel; es?: CodeExtensionWorkflowLabel };
}

export type ExtensionDockOwner = 'studio' | 'workflow';

/** The texts the shell shows before any extension code loads. */
export interface CodeExtensionWorkflowLabel {
  title: string;
  description: string;
}

/** API 1.33.0. One mode of a reviewed workflow. The first mode opens by default. */
export interface WorkflowMode {
  mode: string;
  /** Opens both #recipe-<alias> and #recipe-<recipeId>/<mode>. */
  alias?: string;
  labels?: { en: CodeExtensionWorkflowLabel; es?: CodeExtensionWorkflowLabel };
  card?: string;
  defaults?: Record<string, string | number | boolean>;
  /** Only these actions can be reviewed in this mode. Omit for a preview-only mode. */
  actions?: string[];
  requiresSource?: boolean;
  /** Nonempty color control that supplies an opaque sheet fill in this mode. */
  sheetFillParam?: string;
  /** Control that follows the Studio canvas ratio. */
  aspectParam?: string;
}

export interface WorkflowActionLabels {
  title: string;
  single: string;
  many: string;
  edit: string;
}

/**
 * One Create workflow of a code extension (ADR 0019). Studio lists it, checks its specs and
 * labels its images from these fields alone, without starting a process.
 */
export interface CodeExtensionWorkflow {
  /** API 1.43.0. Active instruction paths in params. Intake resolves them before buildSpec. */
  instructionFields?: string[];
  /** When true the workflow proposal narrows the list for the selected action. */
  conditionalInstructions?: boolean;
  /**
   * The stored recipe id. A bare id (`character`) is reserved for first-party extensions; any
   * other extension uses `<extensionId>/<name>`. One enabled extension owns each id.
   */
  recipeId: string;
  /** API 1.16.0. Open existing navigation aliases of this recipe in the same workflow. */
  aliases?: string[];
  /** API 1.33.0. Each declared alias opens exactly one mode. */
  views?: WorkflowMode[];
  labels: { en: CodeExtensionWorkflowLabel; es?: CodeExtensionWorkflowLabel };
  /** Version of the `recipeParams` shape, for load recipe. */
  paramsVersion: number;
  /** Generation task kinds from Studio's closed list; `default` is one of `supported`. */
  tasks: { default: GenerationTaskKind; supported: GenerationTaskKind[] };
  /** Relative path of the JSON Schema (an object schema) for `recipeParams`. */
  parameters: string;
  /** API 1.12.0. Every dispatch belongs to an extension-owned run. */
  runs?: {
    paramsKey: 'runId';
    /** API 1.25.0. One job per dispatch, with the dispatch id as the batch request id. */
    singleDispatch?: true;
    /** Own batch status and request ordered, reviewed dispatch. */
    queue?: true;
    /** API 1.41.0. Agent operations with a declared output capture tool. */
    agent?: { captureTool: string };
  };
  /** At most this many catalog references per job. Default 0. */
  references?: { max: number };
  /** API 1.34.0. Read the selected input and optionally its restored guide. Needs workflows.pixels. */
  sourcePixels?: 'input' | 'input-and-guide';
  /** API 1.35.0. Review a source edit in Create. Each additional input needs its own opt-in. */
  reviewedEdit?: {
    guide?: true;
    mask?: true;
    /** API 1.36.0. Review up to four single-image edits and read their results in this view. */
    steps?: true;
  };
  /** API 1.8.0: label the first image as the source and follow a new source's aspect ratio. */
  composer?: {
    sourceFirst?: boolean;
    /** API 1.38.0. Block the Studio composer until the first picture is present. */
    sourceRequired?: { en: string; es?: string };
    aspectFromSource?: boolean;
    /** API 1.9.0: a frame strip for this workflow. Requires catalog.read and two reference slots. */
    sequence?: boolean;
    /** API 1.24.0. Who supplies the prompt, primary action and results above the dock. */
    dock?: ExtensionDockOwner;
    /** API 1.33.0. Studio owns the batch, progress, stop and retry. */
    trackedAction?: { en: WorkflowActionLabels; es?: WorkflowActionLabels };
  };
  /** API 1.8.0: how far a batch can vary, and the prompt for a reference-only draft. */
  variation?: 'open' | 'details' | 'none';
  referencePromptFallback?: string;
  output?: {
    /** API 1.33.0. Names shown beside the output count. */
    names?: { en: { one: string; many: string }; es?: { one: string; many: string } };
    fidelity?: GenerationOutputFidelity;
    /** API 1.8.0: use the sheet's own fill, even with references, unless transparent. */
    sheetFill?: boolean;
    /** API 1.35.0. First matching rule wins. ifUnset is for older drafts without a user choice. */
    backgroundRules?: {
      when: Record<string, string | boolean>;
      background: 'auto' | 'transparent' | 'opaque';
      ifUnset?: true;
    }[];
  };
  /** `generate`: studio_generate builds its spec through the server. `ui-only`: Create only. */
  mcp: 'generate' | 'ui-only';
  /**
   * API 1.3.2: the picker group, from Studio's closed list (`WORKFLOW_CATEGORIES`). An unknown
   * or missing one shows under `create`.
   */
  category?: string;
  /** API 1.3.2: one of `CODE_EXTENSION_WORKFLOW_ICONS`. */
  icon?: string;
  /** API 1.3.2: a 4:3 card image under `assets/` (.webp, .png or .jpg), served without a process. */
  card?: string;
  /**
   * API 1.3.2: what the workflow needs from a provider, from `PROVIDER_FEATURES`. Omitted, every
   * tested provider runs it.
   */
  requires?: WorkflowProviderRequirements;
  /**
   * API 1.5.0: helper ids (`<source>:<name>`) Studio loads first whenever this workflow is open in
   * Create or named in a request.
   */
  helpers?: string[];
}

export interface CodeExtensionUi {
  entry: string;
  /** `module` in API v1; `iframe` is reserved for a sandboxed mode. */
  mode: 'module';
}

export interface CodeExtensionRuntime {
  /** `files` (API 1.19.0): verified model files for the extension's own UI, no engine. */
  kind: RuntimeKind;
  catalog: string;
  downloadsOnInstall: false;
}

export interface CodeExtensionBlock {
  /** Semver range against `STUDIO_EXTENSION_API_VERSION`. */
  studioApi: string;
  /** Server entry. Optional: an extension may contribute UI only and run no process. */
  server?: string;
  ui?: CodeExtensionUi;
  /** Process model. Only `own` (one child per extension) in API v1. */
  host?: 'own';
  permissions: CodeExtensionPermission[];
  mcpToolPrefix?: string;
  tools?: CodeExtensionTool[];
  contributes?: CodeExtensionContributions;
  runtime?: CodeExtensionRuntime;
}

/** A downloadable part of a data or code extension, verified by sha256. */
export interface ExtensionAsset {
  name: string;
  optional: boolean;
  sha256: string;
  bytes: number;
}

/**
 * API 1.23.0: the extension's name and summary in other languages than English. The base `title`
 * and `description` stay the English ones and are what a reader without this field shows.
 */
export interface ExtensionTranslations {
  es?: { title: string; description?: string };
}

export interface CodeExtensionManifest {
  schemaVersion: 1;
  /** `publisher.name`, lowercase. */
  id: string;
  kind: 'code';
  version: string;
  /** Compatible Studio app versions, as a semver range. */
  studio: string;
  title: string;
  description?: string;
  /** API 1.23.0. Optional; an older Studio ignores it. */
  labels?: ExtensionTranslations;
  code: CodeExtensionBlock;
  assets?: ExtensionAsset[];
}

export type CodeExtensionManifestParseResult =
  | { ok: true; manifest: CodeExtensionManifest }
  | { ok: false; issues: string[] };

const ID_PATTERN = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]*[a-z0-9]$/;
const TOOL_PREFIX_PATTERN = /^[a-z][a-z0-9]*_$/;
const LIBRARY_ACTION_PATTERN = /^[a-z][a-z0-9-]*$/;
const WORKFLOW_NAME_PATTERN = /^[a-z][a-z0-9-]{0,62}$/;
const WORKFLOW_FIDELITIES: readonly GenerationOutputFidelity[] = [
  'standard',
  'source',
  'registered',
];
const PRESENTATION_KEY = /^[a-z][a-z0-9-]{0,39}$/;
const CARD_IMAGE = /\.(webp|png|jpg)$/;
const MAX_WORKFLOWS = 32;
const MAX_PROVIDER_PRESETS = 32;
const MAX_HELPER_FILES = 32;
const HELPER_FILE = /(?:^|\/)[a-z0-9]+(?:-[a-z0-9]+)*\/SKILL\.md$/;
const PROVIDER_PRESET_ID = /^[a-z][a-z0-9-]{0,62}$/;
const MAX_WORKFLOW_REFERENCES = 16;

/** A workflow's manifest label in a language, English when it has none. */
export function extensionWorkflowLabel(
  workflow: Pick<CodeExtensionWorkflow, 'labels'>,
  language: string,
): CodeExtensionWorkflowLabel {
  return (language === 'es' ? workflow.labels.es : undefined) ?? workflow.labels.en;
}

/** A bare recipe id, reserved for first-party workflow extensions (ADR 0019). */
export function isBareWorkflowRecipeId(recipeId: string) {
  return WORKFLOW_NAME_PATTERN.test(recipeId);
}

/** Any id a workflow extension may declare: bare, or `<extensionId>/<name>`. */
export function isWorkflowRecipeId(recipeId: string) {
  if (isBareWorkflowRecipeId(recipeId)) return true;
  const slash = recipeId.indexOf('/');
  return (
    slash > 0 &&
    ID_PATTERN.test(recipeId.slice(0, slash)) &&
    WORKFLOW_NAME_PATTERN.test(recipeId.slice(slash + 1))
  );
}

function isWorkflowRecipeIdOf(extensionId: string, recipeId: string) {
  if (isBareWorkflowRecipeId(recipeId)) return true;
  const prefix = `${extensionId}/`;
  return recipeId.startsWith(prefix) && WORKFLOW_NAME_PATTERN.test(recipeId.slice(prefix.length));
}

const isWorkflowLabel = (value: unknown) =>
  isRecord(value) &&
  typeof value.title === 'string' &&
  value.title.trim() !== '' &&
  value.title.length <= 80 &&
  typeof value.description === 'string' &&
  value.description.length <= 400;

const isWorkflowCard = (value: unknown) =>
  isSafeExtensionPath(value) && value.startsWith('assets/') && CARD_IMAGE.test(value);

function isActionLabels(value: unknown) {
  return (
    isRecord(value) &&
    ['title', 'single', 'many', 'edit'].every((key) => {
      const label = value[key];
      return typeof label === 'string' && label.trim() && label.length <= 80;
    })
  );
}

function validWorkflowViews(views: unknown, aliases: string[]) {
  if (!Array.isArray(views) || !views.length || views.length > MAX_WORKFLOWS) return false;
  const remaining = new Set(aliases);
  const modes = new Set<string>();
  for (const view of views) {
    if (!isRecord(view)) return false;
    const { mode, alias, labels, card, defaults, actions, requiresSource, sheetFillParam } = view;
    if (typeof mode !== 'string' || !WORKFLOW_NAME_PATTERN.test(mode) || modes.has(mode))
      return false;
    modes.add(mode);
    if (alias !== undefined && (typeof alias !== 'string' || !remaining.delete(alias) || !labels))
      return false;
    if (
      labels !== undefined &&
      (!isRecord(labels) ||
        !isWorkflowLabel(labels.en) ||
        (labels.es !== undefined && !isWorkflowLabel(labels.es)))
    )
      return false;
    if (card !== undefined && !isWorkflowCard(card)) return false;
    if (requiresSource !== undefined && typeof requiresSource !== 'boolean') return false;
    for (const key of [sheetFillParam, view.aspectParam]) {
      if (
        key !== undefined &&
        (typeof key !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key))
      )
        return false;
    }
    if (
      defaults !== undefined &&
      (!isRecord(defaults) ||
        Object.keys(defaults).length > 64 ||
        Object.entries(defaults).some(
          ([key, value]) =>
            !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key) ||
            !(
              (typeof value === 'string' && value.length <= 2000) ||
              typeof value === 'boolean' ||
              Number.isFinite(value)
            ),
        ))
    )
      return false;
    if (
      actions !== undefined &&
      (!Array.isArray(actions) ||
        !actions.length ||
        actions.length > 512 ||
        new Set(actions).size !== actions.length ||
        actions.some((id) => typeof id !== 'string' || !id.trim() || id.length > 160))
    )
      return false;
    if (
      isRecord(defaults) &&
      defaults.actionId !== undefined &&
      (!Array.isArray(actions) || !actions.includes(defaults.actionId))
    )
      return false;
  }
  return remaining.size === 0;
}

/** All navigation names reserved by one workflow, including the original nested links. */
export function workflowRouteIds(workflow: CodeExtensionWorkflow) {
  return [
    workflow.recipeId,
    ...(workflow.aliases ?? []),
    ...(workflow.views ?? []).flatMap((view) =>
      view.alias ? [workflow.recipeId + '/' + view.mode] : [],
    ),
  ];
}

function validBackgroundRules(rules: unknown) {
  return (
    Array.isArray(rules) &&
    rules.length > 0 &&
    rules.length <= 16 &&
    rules.every(
      (rule) =>
        isRecord(rule) &&
        Object.keys(rule).every((key) => ['when', 'background', 'ifUnset'].includes(key)) &&
        (rule.ifUnset === undefined || rule.ifUnset === true) &&
        (rule.background === 'auto' ||
          rule.background === 'opaque' ||
          rule.background === 'transparent') &&
        isRecord(rule.when) &&
        !Array.isArray(rule.when) &&
        Object.keys(rule.when).length > 0 &&
        Object.keys(rule.when).length <= 8 &&
        Object.entries(rule.when).every(
          ([key, value]) =>
            /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key) &&
            (typeof value === 'boolean' || (typeof value === 'string' && value.length <= 128)),
        ),
    )
  );
}

function parseWorkflows(extensionId: string, code: Record<string, unknown>, issues: string[]) {
  const workflows = isRecord(code.contributes) ? code.contributes.workflows : undefined;
  const pixels = Array.isArray(code.permissions) && code.permissions.includes('workflows.pixels');
  if (
    pixels &&
    (!code.ui ||
      !Array.isArray(workflows) ||
      !workflows.some((item) => isRecord(item) && item.sourcePixels !== undefined))
  )
    issues.push('workflows.pixels needs a ui entry and a workflow declaring sourcePixels');
  if (workflows === undefined) return;
  if (!Array.isArray(workflows) || workflows.length === 0 || workflows.length > MAX_WORKFLOWS) {
    issues.push(`code.contributes.workflows must list 1 to ${MAX_WORKFLOWS} workflows`);
    return;
  }
  if (!Array.isArray(code.permissions) || !code.permissions.includes('workflows.contribute'))
    issues.push('code.contributes.workflows needs the workflows.contribute permission');
  const ids = new Set<string>();
  workflows.forEach((workflow, index) => {
    const at = `code.contributes.workflows[${index}]`;
    if (!isRecord(workflow)) {
      issues.push(`${at} must be an object`);
      return;
    }
    const { recipeId, labels, paramsVersion, tasks, parameters, references, output, mcp } =
      workflow;
    const { category, icon, card, requires, helpers, composer } = workflow;
    const { aliases, views } = workflow;
    if (aliases !== undefined) {
      if (
        workflow.runs ||
        !Array.isArray(aliases) ||
        !aliases.length ||
        aliases.length > MAX_WORKFLOWS ||
        new Set(aliases).size !== aliases.length ||
        aliases.some(
          (id) =>
            typeof id !== 'string' ||
            !isWorkflowRecipeIdOf(extensionId, id) ||
            id.startsWith('recipe-') ||
            ['default', 'styles', 'studio'].includes(id) ||
            ids.has(id),
        )
      ) {
        issues.push(`${at}.aliases must list distinct navigation ids`);
      } else {
        for (const id of aliases) ids.add(id);
      }
    }
    if (
      views !== undefined &&
      (workflow.runs || !validWorkflowViews(views, Array.isArray(aliases) ? aliases : []))
    )
      issues.push(`${at}.views needs distinct modes and a labeled view for each alias`);
    if (isRecord(composer) && composer.trackedAction !== undefined) {
      const labels = composer.trackedAction;
      if (
        workflow.runs ||
        aliases ||
        views ||
        composer.dock !== 'studio' ||
        !isRecord(labels) ||
        !isActionLabels(labels.en) ||
        (labels.es !== undefined && !isActionLabels(labels.es))
      )
        issues.push(
          `${at}.composer.trackedAction needs a Studio dock and localized title, single, many and edit labels`,
        );
    }
    if (typeof recipeId !== 'string' || !isWorkflowRecipeIdOf(extensionId, recipeId))
      issues.push(`${at}.recipeId must be a lowercase name or ${extensionId}/<name>`);
    else if (ids.has(recipeId)) issues.push(`${at}.recipeId is a duplicate`);
    else ids.add(recipeId);
    if (workflow.runs !== undefined) {
      if (
        !isRecord(workflow.runs) ||
        workflow.runs.paramsKey !== 'runId' ||
        (workflow.runs.agent !== undefined &&
          (!isRecord(workflow.runs.agent) ||
            Object.keys(workflow.runs.agent).length !== 1 ||
            !Array.isArray(code.tools) ||
            !code.tools.some(
              (tool) =>
                isRecord(tool) &&
                tool.name ===
                  (workflow.runs as CodeExtensionWorkflow['runs'])?.agent?.captureTool &&
                tool.runAction === 'outputs.capture' &&
                tool.access === 'write',
            ))) ||
        (workflow.runs.singleDispatch !== undefined && workflow.runs.singleDispatch !== true) ||
        (workflow.runs.queue !== undefined &&
          (workflow.runs.queue !== true ||
            !isRecord(workflow.composer) ||
            workflow.composer.dock !== 'workflow')) ||
        Object.keys(workflow.runs).some(
          (k) => k !== 'paramsKey' && k !== 'singleDispatch' && k !== 'queue' && k !== 'agent',
        )
      )
        issues.push(
          `${at}.runs must declare paramsKey "runId" and optionally singleDispatch: true or queue: true with a workflow dock and a valid optional agent captureTool`,
        );
      if (
        !code.server ||
        !Array.isArray(code.permissions) ||
        !code.permissions.includes('workflows.runs') ||
        !code.permissions.includes('storage')
      )
        issues.push(`${at}.runs needs a server, storage and workflows.runs`);
    }
    if (
      !isRecord(labels) ||
      !isWorkflowLabel(labels.en) ||
      (labels.es !== undefined && !isWorkflowLabel(labels.es))
    )
      issues.push(`${at}.labels needs en (and optional es) with a title and a description`);
    if (typeof paramsVersion !== 'number' || !Number.isInteger(paramsVersion) || paramsVersion < 1)
      issues.push(`${at}.paramsVersion must be a positive integer`);
    if (
      !isRecord(tasks) ||
      !Array.isArray(tasks.supported) ||
      tasks.supported.length === 0 ||
      !tasks.supported.every((task) => typeof task === 'string' && isGenerationTaskKind(task)) ||
      typeof tasks.default !== 'string' ||
      !(tasks.supported as unknown[]).includes(tasks.default)
    )
      issues.push(`${at}.tasks needs supported task kinds and a default among them`);
    else if (
      tasks.supported.includes('model_generate') &&
      !(
        isRecord(requires) &&
        Array.isArray(requires.features) &&
        requires.features.includes('model_output')
      )
    )
      issues.push(`${at}.requires.features must include model_output for model_generate`);
    if (!isSafeExtensionPath(parameters) || !parameters.endsWith('.json'))
      issues.push(`${at}.parameters must be a relative .json schema path`);
    if (
      references !== undefined &&
      !(
        isRecord(references) &&
        Number.isInteger(references.max) &&
        (references.max as number) >= 0 &&
        (references.max as number) <= MAX_WORKFLOW_REFERENCES
      )
    )
      issues.push(`${at}.references.max must be 0 to ${MAX_WORKFLOW_REFERENCES}`);
    if (
      composer !== undefined &&
      (!isRecord(composer) ||
        (composer.sourceFirst !== undefined && typeof composer.sourceFirst !== 'boolean') ||
        (composer.aspectFromSource !== undefined &&
          typeof composer.aspectFromSource !== 'boolean') ||
        (composer.sequence !== undefined && typeof composer.sequence !== 'boolean'))
    )
      issues.push(
        `${at}.composer needs boolean sourceFirst, aspectFromSource and sequence when present`,
      );
    if (
      isRecord(composer) &&
      composer.dock !== undefined &&
      composer.dock !== 'studio' &&
      composer.dock !== 'workflow'
    )
      issues.push(`${at}.composer.dock must be studio or workflow`);
    if (isRecord(composer) && composer.sourceRequired !== undefined) {
      const message = composer.sourceRequired;
      const valid = (text: unknown) =>
        typeof text === 'string' && text.trim() !== '' && text.length <= 200;
      if (
        composer.dock !== 'studio' ||
        composer.sourceFirst !== true ||
        !isRecord(references) ||
        typeof references.max !== 'number' ||
        references.max < 1 ||
        !isRecord(message) ||
        !valid(message.en) ||
        (message.es !== undefined && !valid(message.es))
      )
        issues.push(
          `${at}.composer.sourceRequired needs a source-first Studio dock, a reference slot and localized text`,
        );
    }
    if (workflow.sourcePixels !== undefined) {
      if (!pixels) issues.push(`${at}.sourcePixels needs the workflows.pixels permission`);
      if (
        (workflow.sourcePixels !== 'input' && workflow.sourcePixels !== 'input-and-guide') ||
        !isRecord(composer) ||
        composer.sourceFirst !== true ||
        composer.sequence ||
        workflow.runs ||
        !isRecord(references) ||
        typeof references.max !== 'number' ||
        references.max < (workflow.sourcePixels === 'input-and-guide' ? 2 : 1)
      )
        issues.push(
          `${at}.sourcePixels needs input or input-and-guide, a source-first editor and enough reference slots`,
        );
    }
    const edit = workflow.reviewedEdit;
    if (
      edit !== undefined &&
      (!isRecord(edit) ||
        Array.isArray(edit) ||
        !workflow.sourcePixels ||
        aliases ||
        views ||
        (isRecord(composer) && composer.trackedAction) ||
        !isRecord(tasks) ||
        !Array.isArray(tasks.supported) ||
        !tasks.supported.includes('image_edit') ||
        Object.entries(edit).some(
          ([key, value]) => !['guide', 'mask', 'steps'].includes(key) || value !== true,
        ) ||
        ((edit.guide || edit.mask) &&
          (!isRecord(references) || typeof references.max !== 'number' || references.max < 2)))
    )
      issues.push(
        `${at}.reviewedEdit needs a source pixel editor, image_edit and slots for any guide or mask`,
      );
    if (
      isRecord(output) &&
      output.backgroundRules !== undefined &&
      !validBackgroundRules(output.backgroundRules)
    )
      issues.push(`${at}.output.backgroundRules must list 1 to 16 checked control matches`);
    if (isRecord(composer) && composer.sequence === true) {
      if (!Array.isArray(code.permissions) || !code.permissions.includes('catalog.read'))
        issues.push(`${at}.composer.sequence needs the catalog.read permission`);
      if (!isRecord(references) || typeof references.max !== 'number' || references.max < 2)
        issues.push(`${at}.composer.sequence needs references.max of at least 2`);
    }
    if (
      output !== undefined &&
      !(
        isRecord(output) &&
        (output.fidelity === undefined ||
          WORKFLOW_FIDELITIES.includes(output.fidelity as GenerationOutputFidelity))
      )
    )
      issues.push(`${at}.output.fidelity must be ${WORKFLOW_FIDELITIES.join(', ')}`);
    if (isRecord(output) && output.sheetFill !== undefined && typeof output.sheetFill !== 'boolean')
      issues.push(`${at}.output.sheetFill must be a boolean`);
    if (isRecord(output) && output.names !== undefined) {
      const valid = (names: unknown) =>
        isRecord(names) &&
        [names.one, names.many].every(
          (name) => typeof name === 'string' && name.trim() && name.length <= 80,
        );
      if (
        !isRecord(output.names) ||
        !valid(output.names.en) ||
        (output.names.es !== undefined && !valid(output.names.es))
      )
        issues.push(`${at}.output.names needs singular and plural names`);
    }
    if (
      workflow.instructionFields !== undefined &&
      !validInstructionFields(workflow.instructionFields)
    )
      issues.push(at + '.instructionFields must list 1 to 32 unique instruction paths');
    if (
      workflow.conditionalInstructions !== undefined &&
      (workflow.conditionalInstructions !== true || !workflow.instructionFields)
    )
      issues.push(at + '.conditionalInstructions needs instructionFields');
    const { variation, referencePromptFallback } = workflow;
    if (
      variation !== undefined &&
      variation !== 'open' &&
      variation !== 'details' &&
      variation !== 'none'
    )
      issues.push(`${at}.variation must be open, details or none`);
    if (
      referencePromptFallback !== undefined &&
      (typeof referencePromptFallback !== 'string' ||
        !referencePromptFallback.trim() ||
        referencePromptFallback.length > 2000)
    )
      issues.push(`${at}.referencePromptFallback must be text of 1 to 2000 characters`);
    if (mcp !== 'generate' && mcp !== 'ui-only')
      issues.push(`${at}.mcp must be generate or ui-only`);
    // MCP builds a spec through the server; without one the workflow runs only in Create.
    else if (mcp === 'generate' && code.server === undefined)
      issues.push(`${at}.mcp must be ui-only for an extension without a server`);
    if (
      category !== undefined &&
      !(typeof category === 'string' && PRESENTATION_KEY.test(category))
    )
      issues.push(`${at}.category must be a lowercase key`);
    if (icon !== undefined && !(typeof icon === 'string' && PRESENTATION_KEY.test(icon)))
      issues.push(`${at}.icon must be a lowercase key`);
    if (card !== undefined && !isWorkflowCard(card))
      issues.push(`${at}.card must be a .webp, .png or .jpg path under assets/`);
    if (
      requires !== undefined &&
      !(
        isRecord(requires) &&
        (requires.features === undefined ||
          (Array.isArray(requires.features) &&
            requires.features.every((feature) =>
              (PROVIDER_FEATURES as readonly unknown[]).includes(feature),
            ))) &&
        (requires.minInputImages === undefined ||
          (Number.isInteger(requires.minInputImages) &&
            (requires.minInputImages as number) >= 0 &&
            (requires.minInputImages as number) <= MAX_WORKFLOW_REFERENCES))
      )
    )
      issues.push(
        `${at}.requires needs features from ${PROVIDER_FEATURES.join(', ')} and minInputImages 0 to ${MAX_WORKFLOW_REFERENCES}`,
      );
    if (
      helpers !== undefined &&
      !(
        Array.isArray(helpers) &&
        helpers.length <= HELPER_MAX_IDS &&
        helpers.every((id) => typeof id === 'string' && HELPER_ID_PATTERN.test(id))
      )
    )
      issues.push(`${at}.helpers must list at most ${HELPER_MAX_IDS} ids like <source>:<name>`);
  });
}

function parseProviderPresets(code: Record<string, unknown>, issues: string[]) {
  const contributes = isRecord(code.contributes) ? code.contributes : {};
  const { providerPresets, modelSets } = contributes;
  if (providerPresets === undefined) {
    if (modelSets !== undefined) issues.push('code.contributes.modelSets needs providerPresets');
    return;
  }
  if (
    !Array.isArray(providerPresets) ||
    providerPresets.length === 0 ||
    providerPresets.length > MAX_PROVIDER_PRESETS
  ) {
    issues.push(`code.contributes.providerPresets must list 1 to ${MAX_PROVIDER_PRESETS} presets`);
    return;
  }
  if (!Array.isArray(code.permissions) || !code.permissions.includes('providers.presets'))
    issues.push('code.contributes.providerPresets needs the providers.presets permission');
  if (modelSets !== undefined && !(isSafeExtensionPath(modelSets) && modelSets.endsWith('.json')))
    issues.push('code.contributes.modelSets must be a relative .json path');
  const ids = new Set<string>();
  providerPresets.forEach((preset, index) => {
    const at = `code.contributes.providerPresets[${index}]`;
    if (!isRecord(preset)) {
      issues.push(`${at} must be an object`);
      return;
    }
    if (typeof preset.id !== 'string' || !PROVIDER_PRESET_ID.test(preset.id))
      issues.push(`${at}.id must be a lowercase name`);
    else if (ids.has(preset.id)) issues.push(`${at}.id is a duplicate`);
    else ids.add(preset.id);
    if (!isSafeExtensionPath(preset.file) || !preset.file.endsWith('.json'))
      issues.push(`${at}.file must be a relative .json path`);
    const labels = preset.labels;
    if (
      !isRecord(labels) ||
      !isWorkflowLabel(labels.en) ||
      (labels.es !== undefined && !isWorkflowLabel(labels.es))
    )
      issues.push(`${at}.labels needs en (and optional es) with a title and a description`);
  });
}

export function isSafeExtensionPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.startsWith('/') &&
    !/[\\:\0]/.test(value) &&
    !value.split('/').some((part) => part === '..' || part === '.' || part === '')
  );
}

/** The publisher part of an extension id (`publisher.name`). */
export function extensionPublisher(id: string) {
  return id.split('.')[0] ?? id;
}

function parseTools(code: Record<string, unknown>, issues: string[]) {
  const { mcpToolPrefix, tools } = code;
  if (mcpToolPrefix !== undefined) {
    if (typeof mcpToolPrefix !== 'string' || !TOOL_PREFIX_PATTERN.test(mcpToolPrefix))
      issues.push('code.mcpToolPrefix must look like name_');
    else if (RESERVED_MCP_TOOL_PREFIXES.some((prefix) => prefix === mcpToolPrefix))
      issues.push(`code.mcpToolPrefix ${mcpToolPrefix} is reserved by Studio`);
  }
  if (tools === undefined) return;
  if (!Array.isArray(tools)) {
    issues.push('code.tools must be an array');
    return;
  }
  if (tools.length > 0 && typeof mcpToolPrefix !== 'string')
    issues.push('code.tools needs code.mcpToolPrefix');
  const names = new Set<string>();
  tools.forEach((tool, index) => {
    if (
      !isRecord(tool) ||
      typeof tool.name !== 'string' ||
      !TOOL_NAME_PATTERN.test(tool.name) ||
      !CODE_EXTENSION_TOOL_ACCESS.includes(tool.access as CodeExtensionToolAccess) ||
      typeof tool.description !== 'string' ||
      tool.description.trim() === '' ||
      !isSafeExtensionPath(tool.input) ||
      !tool.input.endsWith('.json')
    ) {
      issues.push(`code.tools[${index}] needs name, access, description and a .json input path`);
      return;
    }
    if (typeof mcpToolPrefix === 'string' && !tool.name.startsWith(mcpToolPrefix))
      issues.push(`code.tools[${index}].name must start with ${mcpToolPrefix}`);
    if (names.has(tool.name)) issues.push(`code.tools[${index}].name is a duplicate`);
    if (
      tool.webMcp !== undefined &&
      (tool.webMcp !== true || tool.access === 'write' || tool.runAction !== undefined)
    )
      issues.push(`code.tools[${index}].webMcp is only available to read and organize tools`);
    if (
      tool.textRequest !== undefined &&
      (tool.textRequest !== true ||
        tool.access !== 'write' ||
        tool.runAction !== undefined ||
        !Array.isArray(code.permissions) ||
        !code.permissions.includes('analysis.run'))
    )
      issues.push(
        `code.tools[${index}].textRequest needs write access and analysis.run without a run action`,
      );
    if (tool.runAction !== undefined) {
      const workflows = isRecord(code.contributes) ? code.contributes.workflows : undefined;
      if (
        (tool.runAction !== 'outputs.capture' && tool.runAction !== 'jobs.submit') ||
        tool.access !== 'write' ||
        !Array.isArray(code.permissions) ||
        !code.permissions.includes(tool.runAction) ||
        (tool.runAction === 'outputs.capture' && !code.permissions.includes('images.process')) ||
        !Array.isArray(workflows) ||
        !workflows.some((w) => isRecord(w) && w.runs)
      )
        issues.push(
          `code.tools[${index}].runAction needs a run workflow, write access and the matching permissions`,
        );
    }
    names.add(tool.name);
  });
}

function validLabels(value: unknown) {
  return (
    isRecord(value) &&
    [value.en, value.es].every(
      (label) => typeof label === 'string' && label.trim() && label.length <= 80,
    )
  );
}

function parseViewContributions(
  value: Record<string, unknown>,
  code: Record<string, unknown>,
  issues: string[],
) {
  const { viewActions, keepMounted, imageBadge } = value;
  if (viewActions === undefined && keepMounted === undefined && imageBadge === undefined) return;
  if (!code.ui) issues.push('View contributions need a UI entry');
  if (keepMounted !== undefined && typeof keepMounted !== 'boolean')
    issues.push('keepMounted must be a boolean');
  const catalog = Array.isArray(code.permissions) && code.permissions.includes('catalog.read');
  if (
    imageBadge !== undefined &&
    !(
      catalog &&
      code.server &&
      isRecord(imageBadge) &&
      validLabels(imageBadge.labels) &&
      typeof imageBadge.path === 'string' &&
      /^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)*$/.test(imageBadge.path)
    )
  )
    issues.push('imageBadge needs catalog.read, a server, a relative route and en/es labels');
  if (viewActions === undefined) return;
  if (!Array.isArray(viewActions) || viewActions.length > 16) {
    issues.push('viewActions must list at most 16 actions');
    return;
  }
  let drop = false;
  const ids = new Set<string>();
  const validId = (id: unknown): id is string =>
    typeof id === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(id);
  for (const action of viewActions) {
    if (
      !isRecord(action) ||
      !validId(action.id) ||
      ids.has(action.id) ||
      !validLabels(action.labels) ||
      (action.target !== 'main' && action.target !== 'dock') ||
      !Array.isArray(action.placements) ||
      !action.placements.length ||
      !action.placements.every((p) => VIEW_PLACEMENTS.includes(p)) ||
      (action.intents !== undefined &&
        !(
          Array.isArray(action.intents) &&
          action.intents.length > 0 &&
          action.intents.length <= 16 &&
          action.intents.every(validId)
        ))
    ) {
      issues.push('Invalid view action id, labels, target, placements or intents');
      continue;
    }
    ids.add(action.id);
    if (action.placements.includes('drop')) {
      if (drop) issues.push('Only one action can receive rail drops');
      drop = true;
    }
    if (
      !catalog &&
      (action.target === 'dock' || action.placements.some((p) => p !== 'header' && p !== 'create'))
    )
      issues.push('Dock, page and image actions need catalog.read');
    if (action.placements.includes('page') && !code.mcpToolPrefix)
      issues.push('Page actions need mcpToolPrefix');
  }
}

function parseContributes(value: unknown, issues: string[]) {
  if (value === undefined) return;
  if (!isRecord(value)) {
    issues.push('code.contributes must be an object');
    return;
  }
  // Unknown contribution keys belong to a newer API; the studioApi range blocks such extensions.
  const { rail, settingsPanel, libraryActions, wildcards, helpers, comfyLauncher } = value;
  if (comfyLauncher !== undefined && typeof comfyLauncher !== 'boolean')
    issues.push('code.contributes.comfyLauncher must be a boolean');
  if (wildcards !== undefined && !(isSafeExtensionPath(wildcards) && wildcards.endsWith('.json')))
    issues.push('code.contributes.wildcards must be a relative .json path');
  if (
    helpers !== undefined &&
    !(
      Array.isArray(helpers) &&
      helpers.length >= 1 &&
      helpers.length <= MAX_HELPER_FILES &&
      new Set(helpers).size === helpers.length &&
      helpers.every((file) => isSafeExtensionPath(file) && HELPER_FILE.test(file))
    )
  )
    issues.push(
      `code.contributes.helpers must list 1 to ${MAX_HELPER_FILES} relative <name>/SKILL.md paths`,
    );
  if (rail !== undefined) {
    if (!isRecord(rail) || typeof rail.icon !== 'string' || !/^[a-z][a-z0-9-]*$/.test(rail.icon))
      issues.push('code.contributes.rail needs an icon key');
    else if (rail.labelKey !== undefined && typeof rail.labelKey !== 'string')
      issues.push('code.contributes.rail.labelKey must be a string');
    else if (
      rail.labels !== undefined &&
      !(
        isRecord(rail.labels) &&
        Object.entries(rail.labels).every(
          ([language, label]) => ['en', 'es'].includes(language) && typeof label === 'string',
        )
      )
    )
      issues.push('code.contributes.rail.labels maps en and es to strings');
  }
  if (value.promptAction !== undefined && typeof value.promptAction !== 'boolean')
    issues.push('code.contributes.promptAction must be a boolean');
  if (settingsPanel !== undefined && typeof settingsPanel !== 'boolean')
    issues.push('code.contributes.settingsPanel must be a boolean');
  if (
    libraryActions !== undefined &&
    !(
      Array.isArray(libraryActions) &&
      libraryActions.every(
        (action) => typeof action === 'string' && LIBRARY_ACTION_PATTERN.test(action),
      )
    )
  )
    issues.push('code.contributes.libraryActions must be a list of action ids');
}

function parseCodeBlock(extensionId: string, code: unknown, issues: string[]) {
  if (!isRecord(code)) {
    issues.push('code must be an object');
    return;
  }
  const { studioApi, server, ui, host, permissions, runtime } = code;
  if (typeof studioApi !== 'string' || studioApi.trim() === '')
    issues.push('code.studioApi range is required');
  if (server !== undefined && !(isSafeExtensionPath(server) && server.endsWith('.js')))
    issues.push('code.server must be a relative .js path');
  if (ui !== undefined) {
    if (!isRecord(ui) || !isSafeExtensionPath(ui.entry) || !ui.entry.endsWith('.js'))
      issues.push('code.ui needs a relative .js entry');
    else if (ui.mode === 'iframe') issues.push('code.ui.mode iframe is reserved for a later API');
    else if (ui.mode !== 'module') issues.push('code.ui.mode must be module');
  }
  // API 1.4.0: an extension that only contributes provider presets runs no code at all.
  const presetsOnly = isRecord(code.contributes) && code.contributes.providerPresets !== undefined;
  if (server === undefined && ui === undefined && !presetsOnly)
    issues.push('code needs a server, a ui entry or provider presets');
  if (host !== undefined && host !== 'own') issues.push('code.host must be own in API v1');
  if (
    !Array.isArray(permissions) ||
    !permissions.every((permission) =>
      CODE_EXTENSION_PERMISSIONS.includes(permission as CodeExtensionPermission),
    )
  )
    issues.push(`code.permissions must be a subset of ${CODE_EXTENSION_PERMISSIONS.join(', ')}`);
  else if (new Set(permissions).size !== permissions.length)
    issues.push('code.permissions has duplicates');
  if (Array.isArray(permissions) && permissions.includes('analysis.run') && (!server || !ui))
    issues.push('analysis.run needs a server and a ui entry');
  if (
    Array.isArray(permissions) &&
    permissions.includes('generation.submit') &&
    (!ui || !permissions.includes('catalog.read'))
  )
    issues.push('generation.submit needs a ui entry and the catalog.read permission');
  // API 1.20.0: Studio keeps the bytes and shows the dialog, so the extension needs a UI and a source.
  if (Array.isArray(permissions) && permissions.includes('library.save')) {
    if (ui === undefined || !permissions.includes('catalog.read'))
      issues.push('library.save needs a ui entry and the catalog.read permission');
  }
  if (Array.isArray(permissions) && permissions.includes('images.process')) {
    if (!server || !permissions.includes('storage'))
      issues.push('images.process needs a server and the storage permission');
  }
  if (runtime !== undefined) {
    if (
      !isRecord(runtime) ||
      !(RUNTIME_KINDS as readonly unknown[]).includes(runtime.kind) ||
      !isSafeExtensionPath(runtime.catalog) ||
      runtime.downloadsOnInstall !== false
    )
      issues.push(
        'code.runtime needs kind llama-server or files, a catalog path and downloadsOnInstall false',
      );
    else if (!Array.isArray(permissions) || !permissions.includes('runtime'))
      issues.push('code.runtime needs the runtime permission');
    else if (
      runtime.kind === 'files' &&
      ui === undefined &&
      !(server && isRecord(code.contributes) && code.contributes.librarySearch === true)
    )
      issues.push('a files runtime needs a ui entry or Library search server to read its files');
  }
  parseTools(code, issues);
  parseContributes(code.contributes, issues);
  if (isRecord(code.contributes)) parseViewContributions(code.contributes, code, issues);
  if (isRecord(code.contributes) && code.contributes.promptAction === true && !ui)
    issues.push('code.contributes.promptAction needs a UI entry');
  if (isRecord(code.contributes) && code.contributes.settingsPanel === true && !ui)
    issues.push('code.contributes.settingsPanel needs a UI entry');
  if (
    isRecord(code.contributes) &&
    code.contributes.librarySearch !== undefined &&
    (code.contributes.librarySearch !== true ||
      !server ||
      !Array.isArray(permissions) ||
      !permissions.includes('catalog.read'))
  )
    issues.push('librarySearch needs a server and catalog.read');
  const imageNames = isRecord(code.contributes) ? code.contributes.imageNames : undefined;
  if (imageNames !== undefined) {
    const tool = Array.isArray(code.tools)
      ? (code.tools as unknown[]).find((item) => isRecord(item) && item.name === imageNames)
      : undefined;
    if (!isRecord(tool) || tool.access !== 'read')
      issues.push('code.contributes.imageNames must name one of its tools with read access');
  }
  parseWorkflows(extensionId, code, issues);
  parseProviderPresets(code, issues);
  const providers = isRecord(code.contributes) ? code.contributes.providers : undefined;
  const contributes = Array.isArray(permissions) && permissions.includes('providers.contribute');
  const broker = Array.isArray(permissions) && permissions.includes('credentials.broker');
  if (providers !== undefined || contributes || broker) {
    if (!contributes || !broker || !server)
      issues.push(
        'code.contributes.providers needs a server, providers.contribute and credentials.broker',
      );
    if (
      (Array.isArray(permissions) && permissions.length !== 2) ||
      ui !== undefined ||
      runtime !== undefined ||
      code.tools !== undefined ||
      (isRecord(code.contributes) &&
        Object.keys(code.contributes).some((key) => key !== 'providers'))
    )
      issues.push('code.contributes.providers needs a dedicated server extension');
    if (!parseProviderContributions(extensionId, providers))
      issues.push(
        'code.contributes.providers needs scoped providers and valid credential destinations',
      );
  }
  if (isRecord(code.contributes) && code.contributes.comfyLauncher === true) {
    if (server === undefined) issues.push('code.contributes.comfyLauncher needs a server');
    if (!Array.isArray(permissions) || !permissions.includes('comfy.launch'))
      issues.push('code.contributes.comfyLauncher needs the comfy.launch permission');
  }
}

/** True for a missing `labels`, or one whose Spanish entry has a title. Other languages are ignored. */
export function areExtensionTranslations(
  value: unknown,
): value is ExtensionTranslations | undefined {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  const { es } = value;
  if (es === undefined) return true;
  return (
    isRecord(es) &&
    typeof es.title === 'string' &&
    es.title.trim() !== '' &&
    (es.description === undefined || typeof es.description === 'string')
  );
}

/** The same extension with its title and description in a language, English when it has none. */
export function localizeExtension<
  T extends { title: string; description?: string | null; labels?: ExtensionTranslations },
>(extension: T, language: string): T {
  const own = language === 'es' ? extension.labels?.es : undefined;
  if (!own) return extension;
  return {
    ...extension,
    title: own.title,
    ...(own.description ? { description: own.description } : {}),
  };
}

/** Validates an `extension.json` of kind `code` (ADR 0016 → Manifest). */
export function parseCodeExtensionManifest(value: unknown): CodeExtensionManifestParseResult {
  if (!isRecord(value)) return { ok: false, issues: ['extension.json must be an object'] };
  const issues: string[] = [];
  const { schemaVersion, id, kind, version, studio, title, description, labels, code, assets } =
    value;
  if (schemaVersion !== 1) issues.push('unsupported schemaVersion');
  if (typeof id !== 'string' || !ID_PATTERN.test(id))
    issues.push('id must be a lowercase publisher.name');
  if (kind !== 'code') issues.push('kind must be code');
  if (typeof version !== 'string' || !SEMVER_PATTERN.test(version))
    issues.push('version must be semver');
  if (typeof studio !== 'string' || studio.trim() === '') issues.push('studio range is required');
  if (typeof title !== 'string' || title.trim() === '') issues.push('title is required');
  if (description !== undefined && typeof description !== 'string')
    issues.push('description must be a string');
  if (!areExtensionTranslations(labels))
    issues.push('labels.es needs a title and an optional description');
  if (assets !== undefined && !Array.isArray(assets)) issues.push('assets must be an array');
  parseCodeBlock(typeof id === 'string' ? id : '', code, issues);
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, manifest: value as unknown as CodeExtensionManifest };
}
