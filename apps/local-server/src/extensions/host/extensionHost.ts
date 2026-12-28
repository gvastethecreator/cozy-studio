import { ANALYSIS_AGENT_TIMEOUT_MS } from '../../../../../packages/analysis/limits';
import type { Database } from 'bun:sqlite';
import {
  errorServerText,
  serverText,
  withServerText,
  type ServerText,
} from '../../../../../packages/shared/src/serverMessages';
import {
  removeInstalledExtension,
  type ExtensionCompatibilityIssue,
} from '../../extensionInstaller';
import {
  findWorkflowLabel,
  type WorkflowLabel,
} from '../../../../../packages/shared/src/extensionApi/workflowLabels';
import type { WorkflowLabelStore } from '../../workflowLabelStore';
import { existsSync, statSync } from 'node:fs';
import { migrateWizardOrganizerPlans } from './organizerPlanMigration';
import { createHash, randomBytes } from 'node:crypto';
import { createExtensionRuns, validRunId, type RunJobList } from './workflowRuns';
import { migrateWorkflowRuns, type MigratedWorkflowId } from './workflowRunMigration';
import {
  createRunActions,
  runActionSchema,
  type RunAction,
  type RunActionServices,
} from './workflowActions';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type {
  CodeExtensionListItem,
  CodeExtensionState,
} from '../../../../../packages/shared/src/extensionApi/api';
import {
  extensionPublisher,
  isBareWorkflowRecipeId,
  workflowRouteIds,
  STUDIO_EXTENSION_API_VERSION,
  type CodeExtensionManifest,
  type CodeExtensionPermission,
  type CodeExtensionToolAccess,
  type CodeExtensionWorkflow,
} from '../../../../../packages/shared/src/extensionApi/manifest';
import { compileWorkflowParamsSchema } from '../../../../../packages/shared/src/extensionApi/workflows';
import {
  parseComfyModelCatalog,
  parseProviderPresetFile,
  type ProviderPresetListing,
} from '../../../../../packages/shared/src/extensionApi/providerPresets';
import type { ComfyModelCatalog } from '../../../../../packages/shared/src/comfyModels';
import {
  EXTENSION_BASE_HEADER,
  EXTENSION_CTX_METHODS,
  EXTENSION_EVENT_SUBSCRIPTIONS,
  type ExtensionCtxMethod,
  type StudioEventForExtension,
} from '../../../../../packages/shared/src/extensionApi/protocol';
import type { ExtensionStore, InstalledCodeExtension } from '../../extensionStore';
import type { ExtensionCatalogBackend } from './catalogBackend';
import { createExtensionImageProcessor } from './imageProcessor';
import { readProviderPolicy } from './providerPolicy';
import type { ExtensionProviderReview } from '../../../../../packages/shared/src/extensionApi/providers';
import type { ProviderExecution } from './credentialBroker';
import type { ProviderInvocation, ProviderResult } from './providerExecution';
import {
  COMFY_START_TIMEOUT_SECONDS,
  type ComfyLauncherSummary,
} from '../../../../../packages/shared/src/extensionApi/comfyLauncher';
import { ComfyLaunchError, type ComfyLauncher } from './comfyLauncher';
import {
  folderBytes,
  hashExtensionFiles,
  insideRoot,
  listFiles,
  readGuide,
  readUsage,
} from './files';
import type {
  StudioExtensionList,
  StudioExtensionListItem,
} from '../../../../../packages/shared/src/extensionUsage';
import { RuntimeError } from './runtime/errors';
import type { AnalysisJobIntake } from '../../analysisJobIntake';
import type { LibrarySave, LibrarySaveInput } from './librarySave';
import type { ExtensionRuntimeManager, RuntimeExtension } from './runtime/manager';
import {
  createExtensionSupervisor,
  ExtensionHostError,
  type ExtensionSupervisor,
  type SupervisorOptions,
} from './supervisor';
import type { ExtensionInstallRecord, ExtensionTrustStore } from './trustStore';
import type { CodeExtensionWildcardFile } from '../../wildcards/extensionLists';
import type { CodeExtensionHelperFiles } from '../../helpers/sources';
import type {
  HelperContextRequest,
  HelperDepth,
  HelperMatchContext,
} from '../../../../../packages/shared/src/helpers/types';
import { HELPER_MAX_FILE_BYTES } from '../../../../../packages/shared/src/helpers/limits';
import { advertisedMcpSchema } from '../../../../../packages/shared/src/mcpSchemaPatterns';

const semver = createRequire(import.meta.url)('semver') as {
  satisfies: (version: string, range: string, options?: { includePrerelease?: boolean }) => boolean;
  minVersion: (range: string) => { version: string } | null;
  gt: (a: string, b: string) => boolean;
  validRange: (range: string) => string | null;
};

const MAX_SETTINGS_BYTES = 256 * 1024;
const MAX_PROMPT_CHARS = 65_536;

/**
 * Studio's wildcard and helper indexes as `ctx.wildcards` and `ctx.helpers` see them (API 1.5.0).
 * Inputs arrive checked; an unknown list or helper throws `not_found`, a disabled helper
 * `helper_disabled`.
 */
export interface ExtensionPromptBackends {
  wildcards: {
    search(query: {
      q?: string;
      limit?: number;
      presetIds?: string[];
      packIds?: string[];
      categories?: string[];
    }): Promise<unknown>;
    get(listId: string, page: { offset?: number; limit?: number }): Promise<unknown>;
    resolve(
      prompt: string,
      options: {
        seed?: number;
        count?: number;
        presetIds?: string[];
        packIds?: string[];
        categories?: string[];
      },
    ): Promise<unknown>;
  };
  helpers: {
    match(context: HelperMatchContext): Promise<unknown>;
    get(id: string, depth: HelperDepth): Promise<unknown>;
    context(request: HelperContextRequest): Promise<unknown>;
  };
}
const MAX_ORGANIZE_IMAGES = 100;
const EVENT_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const BACKUPS_FOLDER = '.backups';

export interface ExtensionHostOptions {
  store: ExtensionStore;
  /** Folder that receives downloaded extensions; any other source is a dev source. */
  installDir: string;
  /** `ExtensionData/` root: one folder per extension id. */
  dataDir: string;
  /** Studio-owned settings of each extension, outside Studio Settings. */
  settingsDir: string;
  trust: ExtensionTrustStore;
  /**
   * Remote sources (`owner/repo`) whose releases count as official, and the publisher id their
   * extensions use. An official copy enables with an inline switch instead of the trust dialog.
   */
  official: { sources: readonly string[]; publisher: string };
  catalog: ExtensionCatalogBackend;
  listRunJobs?: RunJobList;
  /** The last workflow labels Studio saw (ADR 0019 → D-e); Studio keeps it across uninstalls. */
  workflowLabels?: WorkflowLabelStore;
  runActions?: () => RunActionServices;
  /** `host.library.saveResult` (API 1.20.0): the review and the write behind Studio's dialog. */
  librarySave?: LibrarySave;
  analysis?: AnalysisJobIntake;
  runMigration?: {
    outputRoots?: () => string[];
    library: () => { id: string; path: string };
    busy: (recipeId: MigratedWorkflowId) => boolean;
    drain: () => Promise<void>;
    getDb: () => Database;
    language: () => 'en' | 'es';
  };
  studioVersion: string;
  publishEvent(type: string, payload: unknown): void;
  subscribeEvents(listener: (event: StudioEventForExtension) => void): () => void;
  log(level: 'info' | 'warn' | 'error', message: string): void;
  /** Model runtimes (`ctx.runtime`); an extension without one gets `runtime_unavailable`. */
  runtime?: ExtensionRuntimeManager;
  /** The ComfyUI launcher (`ctx.comfy`, API 1.6.0); without it every call is `launcher_unavailable`. */
  comfy?: ComfyLauncher;
  /**
   * `ctx.wildcards` and `ctx.helpers` (API 1.5.0). A function, since the indexes read this host's
   * contributions and are built after it; called only after startup.
   */
  prompts?: () => ExtensionPromptBackends;
  supervisor?: Partial<
    Pick<
      SupervisorOptions,
      'idleMs' | 'readyTimeoutMs' | 'stopTimeoutMs' | 'restartWindowMs' | 'maxRestarts'
    >
  >;
}

export interface ExtensionToolListing {
  webMcp?: true;
  extensionId: string;
  comfyStart?: boolean;
  name: string;
  access: CodeExtensionToolAccess;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** A workflow from an installed extension's manifest (ADR 0019), whatever the extension's state. */
export interface ExtensionWorkflowListing {
  extensionId: string;
  extensionTitle: string;
  version: string;
  enabled: boolean;
  /** Why an extension that is not enabled cannot run, such as a blocked version range. */
  reason: string | null;
  workflow: CodeExtensionWorkflow;
}

/** A workflow's `parameters` schema: the JSON for agents, compiled for checks. */
export interface ExtensionWorkflowSchema {
  json: Record<string, unknown>;
  schema: NonNullable<ReturnType<typeof compileWorkflowParamsSchema>>;
}

interface Evaluated {
  providerReview?: ExtensionProviderReview;
  installed: InstalledCodeExtension;
  origin: 'installed' | 'dev';
  official: boolean;
  state: CodeExtensionState;
  reason: string | null;
  reasonText?: ServerText;
  newPermissions: CodeExtensionPermission[];
  granted: CodeExtensionPermission[];
}
type ApprovedProviders = Extract<ExtensionProviderReview, { status: 'review' }>;

function canLaunchComfy(item: Evaluated) {
  return (
    item.state === 'enabled' &&
    item.installed.manifest.code.contributes?.comfyLauncher === true &&
    item.granted.includes('comfy.launch')
  );
}

function isComfyStart(item: Evaluated, name: string, access: CodeExtensionToolAccess) {
  return (
    access === 'write' &&
    canLaunchComfy(item) &&
    name === `${item.installed.manifest.code.mcpToolPrefix}start`
  );
}

export interface ExtensionHost {
  reviewOutput(id: string, input: unknown): Promise<unknown>;
  authorizeAnalysis(id: string, input: unknown): Promise<{ id: string }>;
  /** API 1.20.0. Studio's own dialog calls these two; an extension never receives a review id. */
  reviewLibrarySave(id: string, input: LibrarySaveInput): Promise<unknown>;
  answerLibrarySave(
    id: string,
    reviewId: string,
    accept: boolean,
  ): Promise<{ catalogId: string } | null>;
  librarySearch(): Promise<string | undefined>;
  list(): Promise<StudioExtensionList>;
  /** Verified, enabled first-party providers. No extension process starts here. */
  listApprovedProviders(): Promise<ApprovedProviders[]>;
  executeProvider(
    request: Pick<ProviderInvocation, 'input' | 'broker'> &
      Pick<ProviderExecution, 'job' | 'signal' | 'isCurrent' | 'beforeRequest'> & {
        approvalId: string;
      },
  ): Promise<ProviderResult>;
  enable(
    id: string,
    approval: {
      version: string;
      permissions: string[];
      workflowSha256?: string;
      providerApprovalId?: string;
    },
  ): Promise<CodeExtensionListItem>;
  disable(id: string): Promise<void>;
  stopServer(id: string): Promise<void>;
  reload(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  eraseData(id: string): Promise<{ backup: string; files: number }>;
  /** Proxies `/api/ext/<id>/<rest>` to the child, starting it when needed. */
  proxy(
    id: string,
    request: Request,
    rest: string,
    waitForComfyStart?: () => void,
  ): Promise<Response>;
  /** Serves a static file of an enabled extension (`ui/*`, `assets/*`) without a process. */
  staticFile(id: string, rest: string): Promise<{ body: Uint8Array; contentType: string } | null>;
  /** Tools of enabled extensions, from their manifests: listing never starts a process. */
  listTools(): Promise<ExtensionToolListing[]>;
  /** The tool's owner and access, whatever the extension's state; null for an unknown tool. */
  findTool(name: string): Promise<{
    extensionId: string;
    title: string;
    access: CodeExtensionToolAccess;
    enabled: boolean;
    comfyStart?: boolean;
    textRequest?: true;
    runAction?: RunAction;
  } | null>;
  callTool(
    name: string,
    args: Record<string, unknown>,
    grant?: {
      extensionId: string;
      action: RunAction | 'analysis.requestText';
      canWrite: () => boolean;
    },
  ): Promise<unknown>;
  /** Workflows of every installed code extension, from manifests: never starts a process. */
  listWorkflows(): Promise<ExtensionWorkflowListing[]>;
  /** The last label seen for a workflow id, also after its extension was removed. */
  workflowLabel(recipeId: string): WorkflowLabel | null;
  /** The enabled owner of a recipe id, else its first claimant; null when no extension claims it. */
  findWorkflow(recipeId: string): Promise<ExtensionWorkflowListing | null>;
  runs: ReturnType<typeof createExtensionRuns>;
  /** The workflow's params schema; null when it is missing or not an object schema. */
  workflowSchema(listing: ExtensionWorkflowListing): Promise<ExtensionWorkflowSchema | null>;
  /**
   * Provider presets of enabled extensions that hold `providers.presets`, read and checked from
   * their files: never starts a process (API 1.4.0).
   */
  listProviderPresets(): Promise<ProviderPresetListing[]>;
  /** One preset with its workflow, for Add from preset; null when it is not listed or not valid. */
  readProviderPreset(
    extensionId: string,
    presetId: string,
  ): Promise<{
    listing: ProviderPresetListing;
    descriptor: NonNullable<ProviderPresetListing['descriptor']>;
    workflow: unknown;
  } | null>;
  /**
   * The wildcard list file of each enabled extension that declares `contributes.wildcards`, read
   * as text: never starts a process (API 1.5.0).
   */
  wildcardFiles(): Promise<CodeExtensionWildcardFile[]>;
  /**
   * The helper files of each enabled extension that declares `contributes.helpers`, read as text:
   * never starts a process (API 1.5.0).
   */
  helperFiles(): Promise<CodeExtensionHelperFiles[]>;
  /** Runs the owner's `buildSpec` over IPC with a deadline; Studio checks the answer. */
  buildWorkflowSpec(recipeId: string, input: unknown): Promise<unknown>;
  /** Null when the manifest fits this Studio's app and API versions, else the reason. */
  compatibility(manifest: CodeExtensionManifest): ExtensionCompatibilityIssue | null;
  /**
   * After a verified install, preserve approval only for updates from the same source
   * that ask for no additional permissions.
   */
  repinAfterInstall(
    id: string,
    provenance: { source: string; archiveSha256: string; verifiedWorkflowOffer?: boolean },
    newWorkflow?: boolean,
  ): Promise<void>;
  isCodeExtension(id: string): Promise<boolean>;
  /** Local agent discovery. No extension process or network request. */
  agentExtensions(): Promise<
    { id: string; title: string; description?: string; version: string; state: string }[]
  >;
  agentSkill(id: string): Promise<string | null>;
  /**
   * An enabled extension with a `runtime` block, for Settings and agent tools. Throws
   * `extension_disabled`, or `runtime_unavailable` when it declares no runtime or no permission.
   */
  runtimeTarget(id: string): Promise<RuntimeExtension>;
  /** The enabled extension with `contributes.comfyLauncher` and `comfy.launch`, or null. */
  comfyLauncher(): Promise<ComfyLauncherSummary | null>;
  /** Create's Start ComfyUI: runs that extension's `comfyLauncher.start` (API 1.6.0). */
  startComfyLauncher(input: { installId?: string }): Promise<unknown>;
  /** The user's Stop of a start that is still waiting. */
  stopComfyStart(): Promise<void>;
  /** The user's Stop of a server Studio started, and the hold its open interface puts on it. */
  stopComfyServer(handle: string, force: boolean): Promise<'stopped' | 'busy'>;
  holdComfyServer(handle: string): void;
  /** The log file of the launcher's failed start, for the server to open; null without one. */
  comfyStartLog(): string | null | Promise<string | null>;
  /** Titles of enabled extensions that hold `comfy.launch`, for the grant cards. */
  comfyLaunchTitles(): Promise<Map<string, string>>;
  processPid(id: string): number | null;
  shutdown(): Promise<void>;
}

const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

/** Bare React specifiers in an extension UI bundle point at Studio's shim modules (one React). */
const SHIMMED =
  /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(react(?:\/jsx-runtime|\/jsx-dev-runtime)?|react-dom(?:\/client)?)\2/g;
export const EXTENSION_SHIM_NAMES: Record<string, string> = {
  react: 'react',
  'react/jsx-runtime': 'react-jsx-runtime',
  'react/jsx-dev-runtime': 'react-jsx-dev-runtime',
  'react-dom': 'react-dom',
  'react-dom/client': 'react-dom-client',
};
export function rewriteExtensionUiImports(source: string) {
  return source.replace(
    SHIMMED,
    (_match, lead: string, quote: string, specifier: string) =>
      `${lead}${quote}/api/ext-host/shims/${EXTENSION_SHIM_NAMES[specifier]}.js${quote}`,
  );
}

export function createExtensionHost(options: ExtensionHostOptions): ExtensionHost {
  const processImage = createExtensionImageProcessor(options.catalog);
  const runActions = createRunActions();
  const textTurns = new Map<string, { owner: string; allowed: () => boolean }>();
  // Each official run workflow transfers independently. Its trust record remains tied to the
  // Library whose original runs were verified, even after disabling and re-enabling it.
  const transfers = (
    [
      {
        recipeId: 'animation-sequence',
        label: 'Animation Sequence',
        libraryKey: 'animationLibraryId',
      },
      { recipeId: 'sprite-atlas', label: 'Sprite Atlas', libraryKey: 'spriteAtlasLibraryId' },
    ] as const
  ).map((item) => ({
    ...item,
    id: options.official.publisher + '.' + item.recipeId,
    revision: 0,
    transferring: false,
  }));
  const transferFor = (id: string) => transfers.find((item) => item.id === id);
  function invalidateTransfer(id: string) {
    const transfer = transferFor(id);
    if (transfer) transfer.revision++;
  }
  let closed = false;
  // An enable in progress keeps its starting revision. A later attempt, even a rejected
  // one, must never clear a revocation for an earlier approval.
  const revocations = new Map<string, symbol>();
  function revoke(id: string) {
    options.trust.disable(id);
    revocations.set(id, Symbol());
  }
  const supervisors = new Map<string, { key: string; supervisor: ExtensionSupervisor }>();
  const hashCache = new Map<string, string>();
  const schemaCache = new Map<string, Record<string, unknown>>();
  // One warning per extension version and tool whose advertised schema lost a pattern.
  const patternWarnings = new Set<string>();

  const originOf = (root: string): 'installed' | 'dev' =>
    path.resolve(path.dirname(root)) === path.resolve(options.installDir) ? 'installed' : 'dev';
  const dataDirOf = (id: string) => path.join(options.dataDir, id);
  const settingsFileOf = (id: string) => path.join(options.settingsDir, `${id}.json`);

  const filesHash = async (installed: InstalledCodeExtension, refresh = false) => {
    const key = `${installed.root}@${installed.manifest.version}`;
    let hash = refresh ? undefined : hashCache.get(key);
    if (!hash) {
      hash = await hashExtensionFiles(installed.root);
      hashCache.set(key, hash);
    }
    return hash;
  };

  function compatibility(manifest: CodeExtensionManifest): ExtensionCompatibilityIssue | null {
    const workflows = manifest.code.contributes?.workflows ?? [];
    for (const transfer of transfers) {
      const workflow = workflows.find(({ recipeId }) => recipeId === transfer.recipeId);
      if (!workflow && manifest.id !== transfer.id) continue;
      if (
        manifest.id !== transfer.id ||
        !workflow?.runs ||
        !options.runMigration ||
        !manifest.code.permissions.includes('catalog.read') ||
        !manifest.code.permissions.includes('images.process') ||
        !manifest.code.permissions.includes('outputs.capture')
      )
        return {
          reason: 'requires the official ' + transfer.label + ' run workflow and its permissions',
          reasonText: serverText('extension.needsWorkflow', { label: transfer.label }),
        };
    }
    const checks: [string, string][] = [
      [STUDIO_EXTENSION_API_VERSION, manifest.code.studioApi],
      [options.studioVersion, manifest.studio],
    ];
    for (const [version, range] of checks) {
      if (!semver.validRange(range))
        return {
          reason: `has an invalid version range ${range}`,
          reasonText: serverText('extension.versionRange'),
        };
      if (semver.satisfies(version, range, { includePrerelease: true })) continue;
      const min = semver.minVersion(range);
      return min && semver.gt(min.version, version)
        ? { reason: 'needs a newer Studio', reasonText: serverText('extension.newerStudio') }
        : { reason: 'needs a newer extension', reasonText: serverText('extension.newerExtension') };
    }
    return null;
  }

  // API 1.17 providers may be reviewed, but they never defined an execution contract.
  function activationBlock(manifest: CodeExtensionManifest) {
    const issue = compatibility(manifest);
    if (issue || !manifest.code.contributes?.providers) return issue;
    const min = semver.minVersion(manifest.code.studioApi);
    if (!min || semver.gt('1.18.0', min.version))
      return {
        reason: 'requires a provider built for API 1.18.0 or newer',
        reasonText: serverText('extension.providerVersion'),
      };
    return null;
  }

  function officialProviderSource(id: string, record: { source: string; archiveSha256: string }) {
    return (
      record.source !== 'local' &&
      options.official.sources.includes(record.source) &&
      extensionPublisher(id) === options.official.publisher &&
      /^[a-f0-9]{64}$/.test(record.archiveSha256)
    );
  }

  async function reviewProviders(
    installed: InstalledCodeExtension,
  ): Promise<ExtensionProviderReview> {
    const { manifest, root } = installed;
    const record = options.trust.install(manifest.id);
    if (
      originOf(root) !== 'installed' ||
      !record?.runOwnerKey ||
      record.version !== manifest.version ||
      !officialProviderSource(manifest.id, record)
    )
      return { status: 'unverified' };
    const policy = await readProviderPolicy(installed);
    if (!policy) return { status: 'invalid' };
    if (
      policy.sha256 !== record.providerPolicySha256 ||
      record.filesHash !== (await hashExtensionFiles(root).catch(() => null))
    )
      return { status: 'unverified' };
    const live = options.trust.install(manifest.id);
    if (
      live?.runOwnerKey !== record.runOwnerKey ||
      live.source !== record.source ||
      live.filesHash !== record.filesHash ||
      live.providerPolicySha256 !== policy.sha256
    )
      return { status: 'unverified' };
    const approvalId = createHash('sha256')
      .update(
        JSON.stringify([
          record.source,
          extensionPublisher(manifest.id),
          record.runOwnerKey,
          policy.sha256,
        ]),
      )
      .digest('hex');
    return { status: 'review', approvalId, providers: policy.providers };
  }

  /**
   * Official: installed from an official source after Studio checked the archive's sha256 against
   * that source's release index, under the official publisher, with the files unchanged since.
   * Until release signing lands, the source and the pinned files are the whole proof.
   */
  async function isOfficial(
    installed: InstalledCodeExtension,
    origin: 'installed' | 'dev',
    receipt?: ExtensionInstallRecord,
  ) {
    if (origin !== 'installed') return false;
    const { manifest } = installed;
    const record = receipt ?? options.trust.install(manifest.id);
    return (
      record !== null &&
      options.official.sources.includes(record.source) &&
      extensionPublisher(manifest.id) === options.official.publisher &&
      record.version === manifest.version &&
      record.filesHash === (await filesHash(installed))
    );
  }

  /** An extension that is no longer `enabled` must not keep a running child. */
  async function evaluate(installed: InstalledCodeExtension): Promise<Evaluated> {
    const running = supervisors.get(installed.manifest.id);
    const evaluated = await evaluateTrust(installed);
    // Only the child that existed before the evaluation: a newer one belongs to a newer approval.
    if (
      evaluated.state !== 'enabled' &&
      running &&
      supervisors.get(installed.manifest.id) === running
    )
      void stopSupervisor(installed.manifest.id);
    return evaluated;
  }

  async function evaluateTrust(installed: InstalledCodeExtension): Promise<Evaluated> {
    const { manifest } = installed;
    const origin = originOf(installed.root);
    const providerReview = manifest.code.contributes?.providers
      ? await reviewProviders(installed)
      : undefined;
    const base = {
      installed,
      origin,
      providerReview,
      official: providerReview
        ? providerReview.status === 'review'
        : await isOfficial(installed, origin),
      newPermissions: [] as CodeExtensionPermission[],
      granted: [] as CodeExtensionPermission[],
    };
    const blocked = activationBlock(manifest);
    if (blocked) return { ...base, state: 'blocked', ...blocked };
    if (providerReview && providerReview.status !== 'review')
      return {
        ...base,
        state: 'blocked',
        reason: 'requires a verified first-party provider',
        reasonText: serverText('extension.verifiedProvider'),
      };
    const transfer = transferFor(manifest.id);
    if (transfer && !base.official)
      return {
        ...base,
        state: 'blocked',
        reason: 'requires a verified ' + transfer.label + ' installation',
        reasonText: serverText('extension.verifiedInstall', { label: transfer.label }),
      };
    // Bare workflow ids belong to first-party extensions: official copies and dev sources.
    if (
      manifest.code.contributes?.workflows?.some((workflow) =>
        workflowRouteIds(workflow).some(isBareWorkflowRecipeId),
      ) &&
      !(
        extensionPublisher(manifest.id) === options.official.publisher &&
        (origin === 'dev' || base.official)
      )
    )
      return {
        ...base,
        state: 'blocked',
        reason: 'uses a workflow id reserved for first-party extensions',
        reasonText: serverText('extension.reserved'),
      };
    const decision = options.trust.get(manifest.id);
    if (!decision?.enabled) return { ...base, state: 'disabled', reason: null };
    if (
      providerReview &&
      (decision.providerApprovalId !== providerReview.approvalId ||
        providerReview.providers.some(
          ({ descriptor }) => !decision.providerExecutionIds?.[descriptor.id],
        ))
    )
      return {
        ...base,
        state: 'needs_approval',
        reason: 'review the current provider destinations',
        reasonText: serverText('extension.destinations'),
      };
    if (transfer && decision[transfer.libraryKey] !== options.runMigration?.library().id)
      return {
        ...base,
        state: 'needs_approval',
        reason: 'the run Library has changed',
        reasonText: serverText('extension.libraryChanged'),
      };
    if (decision.origin !== origin)
      return {
        ...base,
        state: 'needs_approval',
        reason: 'its source changed since you enabled it',
        reasonText: serverText('extension.sourceChanged'),
      };
    const newPermissions = manifest.code.permissions.filter(
      (permission) => !decision.permissions.includes(permission),
    );
    if (newPermissions.length > 0)
      return {
        ...base,
        newPermissions,
        state: 'needs_approval',
        reason: `asks for new permissions: ${newPermissions.join(', ')}`,
        reasonText: serverText('extension.permissions', { permissions: newPermissions.join(', ') }),
      };
    // A dev source skips file pinning, so a rebuild reloads without asking again.
    if (origin === 'installed') {
      if (decision.filesHash !== (await filesHash(installed)))
        return {
          ...base,
          state: 'needs_approval',
          reason: 'its files changed since you enabled it',
          reasonText: serverText('extension.filesChanged'),
        };
    }
    return {
      ...base,
      state: 'enabled',
      reason: null,
      granted: manifest.code.permissions.filter((permission) =>
        decision.permissions.includes(permission),
      ),
    };
  }

  async function findInstalled(id: string, refresh = false) {
    return (await options.store.list({ refresh })).codeExtensions.find(
      (item) => item.manifest.id === id,
    );
  }

  async function resolveActive(id: string) {
    const installed = await findInstalled(id);
    if (!installed)
      throw new ExtensionHostError('extension_not_found', `${id} is not installed.`, 404);
    return requireActive(installed);
  }

  async function requireActive(installed: InstalledCodeExtension) {
    const evaluated = await evaluate(installed);
    if (evaluated.state === 'blocked') {
      const error = new ExtensionHostError(
        'extension_blocked',
        `${installed.manifest.title} ${evaluated.reason}.`,
        409,
      );
      throw evaluated.reasonText ? withServerText(error, evaluated.reasonText) : error;
    }
    if (evaluated.state !== 'enabled')
      throw new ExtensionHostError(
        'extension_disabled',
        `${installed.manifest.title} is turned off. The user enables it in Settings → Extensions.`,
        404,
      );
    return evaluated;
  }

  async function readSettings(id: string): Promise<Record<string, unknown>> {
    try {
      const value: unknown = JSON.parse(await readFile(settingsFileOf(id), 'utf8'));
      return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  const invalidArgs = (message: string) =>
    new ExtensionHostError('invalid_arguments', message, 400);

  function runOwnerKey(item: Evaluated, recipeId: string, action?: RunAction) {
    const { root, manifest } = item.installed;
    if (
      !item.granted.includes('workflows.runs') ||
      !manifest.code.contributes?.workflows?.some((w) => w.recipeId === recipeId && w.runs)
    )
      return null;
    const trust = options.trust.read();
    const decision = trust.extensions[manifest.id];
    const transfer = transferFor(manifest.id);
    if (
      !decision?.enabled ||
      decision.origin !== item.origin ||
      (transfer && decision[transfer.libraryKey] !== options.runMigration?.library().id) ||
      (action && !decision.permissions.includes(action)) ||
      !decision.permissions.includes('workflows.runs')
    )
      return null;
    if (item.origin === 'dev') {
      // A dev rebuild preserves the folder. A different checkout must not inherit its jobs.
      const folder = statSync(root, { bigint: true, throwIfNoEntry: false });
      if (!folder?.isDirectory()) return null;
      return createHash('sha256')
        .update(`dev:${root}:${folder.dev}:${folder.ino}:${folder.birthtimeNs}`)
        .digest('hex');
    }
    const record = trust.installs[manifest.id];
    return record?.filesHash === decision.filesHash && record?.version === manifest.version
      ? (record.runOwnerKey ?? null)
      : null;
  }

  const runs = createExtensionRuns(async (id, recipeId) => {
    const installed = await findInstalled(id);
    if (!installed) return null;
    const item = await evaluate(installed);
    if (closed || item.state !== 'enabled') return null;
    const ownerKey = runOwnerKey(item, recipeId);
    if (!ownerKey) return null;
    const supervisor = supervisorFor(item);
    return {
      ownerKey,
      supervisor,
      isCurrent: () =>
        supervisors.get(id)?.supervisor === supervisor && runOwnerKey(item, recipeId) === ownerKey,
    };
  });
  const asString = (value: unknown, label: string) => {
    if (typeof value !== 'string' || value === '') throw invalidArgs(`${label} must be a string`);
    return value;
  };
  const asStringList = (value: unknown, label: string, max: number) => {
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string'))
      throw invalidArgs(`${label} must be a list of strings`);
    if (value.length > max) throw invalidArgs(`${label} takes at most ${max} items`);
    return value as string[];
  };
  const asObject = (value: unknown, label: string): Record<string, unknown> => {
    if (value === undefined || value === null) return {};
    if (typeof value !== 'object' || Array.isArray(value))
      throw invalidArgs(`${label} must be an object`);
    return value as Record<string, unknown>;
  };
  const optionalNumber = (value: unknown, label: string) => {
    if (value === undefined) return undefined;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0)
      throw invalidArgs(`${label} must be a non-negative integer`);
    return value;
  };
  /** The applied styles of a wildcard call: `presetIds`, `packIds` and `categories`. */
  const styleContext = (input: Record<string, unknown>) => {
    const context: { presetIds?: string[]; packIds?: string[]; categories?: string[] } = {};
    for (const key of ['presetIds', 'packIds', 'categories'] as const)
      if (input[key] !== undefined) context[key] = asStringList(input[key], key, 50);
    return context;
  };
  const helperContext = (value: unknown): HelperMatchContext => {
    const input = asObject(value, 'context');
    const context: HelperMatchContext = styleContext(input);
    if (input.lists !== undefined)
      Object.assign(context, { lists: asStringList(input.lists, 'lists', 50) });
    if (input.recipeId !== undefined)
      Object.assign(context, { recipeId: asString(input.recipeId, 'recipeId') });
    return context;
  };
  function prompts() {
    if (!options.prompts)
      throw new ExtensionHostError(
        'extension_unavailable',
        'Wildcards and helpers are not available.',
        503,
      );
    return options.prompts();
  }

  /** Runs one `ctx` call for an enabled extension, after the permission check. */
  async function handleCtx(
    evaluated: Evaluated,
    method: ExtensionCtxMethod,
    args: unknown[],
    isCurrent: () => boolean,
  ) {
    const id = evaluated.installed.manifest.id;
    if (!Object.hasOwn(EXTENSION_CTX_METHODS, method))
      throw invalidArgs(`Unknown ctx method ${String(method)}`);
    const required = EXTENSION_CTX_METHODS[method];
    // A child can still send IPC while it stops. Turned off means no access at once; after an idle
    // stop or a reload the extension is still enabled, so its own `stop()` can finish its work.
    if (!options.trust.get(id)?.enabled)
      throw new ExtensionHostError('extension_disabled', 'This extension is turned off.', 409);
    if (required && !evaluated.granted.includes(required))
      throw new ExtensionHostError(
        'permission_denied',
        `${method} needs the ${required} permission.`,
        403,
      );
    const { catalog } = options;
    switch (method) {
      case 'analysis.requestText': {
        const key = asString(args[0], 'action');
        const turn = textTurns.get(key);
        if (!turn || turn.owner !== id || !turn.allowed() || !options.analysis || !isCurrent())
          throw new ExtensionHostError(
            'permission_denied',
            'This tool needs a fresh text request.',
            403,
          );
        textTurns.delete(key);
        return options.analysis.requestText(id, () => isCurrent() && turn.allowed(), args[1]);
      }
      case 'analysis.list':
      case 'analysis.run':
      case 'analysis.cancel': {
        if (!options.analysis || !isCurrent())
          throw new ExtensionHostError('extension_unavailable', 'Analysis unavailable.', 503);
        if (method === 'analysis.list') return options.analysis.list();
        const jobId = asString(args[0], 'jobId');
        if (method === 'analysis.cancel') return options.analysis.cancel(id, jobId);
        return options.analysis.run(id, jobId, (phase) =>
          options.publishEvent(`ext.${id}.analysis_progress`, { jobId, phase }),
        );
      }
      case 'jobs.submit':
      case 'outputs.capture':
        if (!isCurrent())
          throw new ExtensionHostError('extension_disabled', 'This extension has stopped.', 409);
        return runActions.consume(id, method, args);
      case 'jobs.list': {
        const query = asObject(args[0], 'query');
        const recipeId = asString(query.recipeId, 'recipeId');
        const workspaceId = asString(query.workspaceId, 'workspaceId');
        const { runId } = query;
        const after = query.after === undefined ? undefined : asString(query.after, 'after');
        if (!validRunId(runId) || workspaceId.length > 200 || (after && after.length > 200))
          throw invalidArgs('Invalid run query.');
        const ownerKey = isCurrent() && runOwnerKey(evaluated, recipeId);
        if (!ownerKey || !options.listRunJobs)
          throw new ExtensionHostError(
            'permission_denied',
            'This workflow has no active run access.',
            403,
          );
        return options.listRunJobs(
          { extensionId: id, ownerKey, workspaceId, recipeId, runId },
          after,
        );
      }
      case 'images.process': {
        const isEnabled = () => isCurrent() && options.trust.get(id)?.enabled === true;
        if (!isEnabled())
          throw new ExtensionHostError(
            'extension_disabled',
            'Image processing is no longer active.',
            409,
          );
        const dataDir = dataDirOf(id);
        const capture = evaluated.granted.includes('outputs.capture')
          ? options.runActions?.().capture
          : undefined;
        return processImage(
          {
            dataDir,
            permissions: evaluated.granted,
            isEnabled,
            outputScope: capture
              ? (file, digest) => capture.outputScope(dataDir, file, digest)
              : undefined,
            onOutput: capture
              ? (image, sha256, workspaceId) =>
                  capture.record(dataDir, isEnabled, image, sha256, workspaceId)
              : undefined,
          },
          args[0],
        );
      }
      case 'settings.get':
        return readSettings(id);
      case 'settings.set': {
        const [value] = args;
        if (!value || typeof value !== 'object' || Array.isArray(value))
          throw invalidArgs('settings must be an object');
        const text = JSON.stringify(value);
        if (text.length > MAX_SETTINGS_BYTES) throw invalidArgs('settings are larger than 256 KB');
        await mkdir(options.settingsDir, { recursive: true });
        await writeFile(settingsFileOf(id), text, 'utf8');
        return null;
      }
      case 'storage.searchStore':
        if (
          !evaluated.installed.manifest.code.contributes?.librarySearch ||
          !evaluated.granted.includes('catalog.read')
        )
          throw invalidArgs('Library search only');
        return (await import('../../catalogIndex')).searchStore(id, dataDirOf(id));
      case 'runtime.file':
        return (
          (await runtimeManager().verifiedFile(runtimeOf(evaluated), asString(args[0], 'fileName')))
            ?.path ?? null
        );
      case 'catalog.indexPage':
        return (await import('../../catalogIndex')).indexPage(
          asString(args[0], 'workspace'),
          args[1],
        );
      case 'catalog.rgb':
        return (await import('../../catalogIndex')).rgb(
          asString(args[0], 'workspace'),
          asString(args[1], 'imageId'),
          args[2],
        );
      case 'catalog.workspaces':
        return catalog.workspaces();
      case 'catalog.page': {
        const [query] = args as [Record<string, unknown> | undefined];
        return catalog.page({
          workspaceId: asString(query?.workspaceId, 'workspaceId'),
          unorganized: query?.unorganized === true,
          ...(typeof query?.cursor === 'string' ? { cursor: query.cursor } : {}),
          ...(typeof query?.limit === 'number' ? { limit: query.limit } : {}),
        });
      }
      case 'catalog.source':
        return catalog.source(asString(args[0], 'imageId'));
      case 'catalog.image':
        return catalog.image(asString(args[0], 'imageId'));
      case 'catalog.imageBytes': {
        const options = args[1] as { maxEdge?: unknown } | undefined;
        if (options?.maxEdge === undefined) return catalog.imageBytes(asString(args[0], 'imageId'));
        const maxEdge = Number(options.maxEdge);
        if (!Number.isInteger(maxEdge) || maxEdge < 64 || maxEdge > 2048)
          throw invalidArgs('maxEdge must be 64 to 2048');
        return catalog.imageBytes(asString(args[0], 'imageId'), { maxEdge });
      }
      case 'catalog.tags':
        return catalog.tags(asString(args[0], 'workspaceId'));
      case 'catalog.collections':
        return catalog.collections(asString(args[0], 'workspaceId'));
      case 'catalog.contactSheet': {
        const layout = args[1] as { columns?: unknown; cell?: unknown } | undefined;
        const columns = Number(layout?.columns);
        const cell = Number(layout?.cell);
        if (!Number.isInteger(columns) || columns < 1 || columns > 12)
          throw invalidArgs('columns must be 1 to 12');
        if (!Number.isInteger(cell) || cell < 32 || cell > 1024)
          throw invalidArgs('cell must be 32 to 1024');
        return catalog.contactSheet(asStringList(args[0], 'imageIds', 100), { columns, cell });
      }
      case 'catalog.organize': {
        const input = args[0] as Record<string, unknown> | undefined;
        const optionalList = (key: string) =>
          input?.[key] === undefined ? undefined : asStringList(input[key], key, 50);
        const optionalName = (key: string) =>
          input?.[key] === undefined ? undefined : asString(input[key], key);
        return catalog.organize({
          source: input?.source === 'agent' ? 'agent' : 'ui',
          workspaceId: asString(input?.workspaceId, 'workspaceId'),
          imageIds: asStringList(input?.imageIds, 'imageIds', MAX_ORGANIZE_IMAGES),
          addTags: optionalList('addTags'),
          removeTags: optionalList('removeTags'),
          addToCollection: optionalName('addToCollection'),
          removeFromCollection: optionalName('removeFromCollection'),
        });
      }
      case 'catalog.undo':
        return catalog.undo(asString(args[0], 'operationId'));
      case 'catalog.checkUndo':
        return catalog.checkUndo(asStringList(args[0], 'operationIds', 500));
      case 'events.emit': {
        const name = asString(args[0], 'name');
        if (!EVENT_NAME.test(name)) throw invalidArgs('event names are lowercase words');
        if (
          name === 'index_changed' &&
          evaluated.installed.manifest.code.contributes?.librarySearch
        ) {
          const payload = asObject(args[1], 'index');
          options.publishEvent('catalog.batch_changed', {
            action: 'ranked',
            scope: { kind: 'workspace', workspaceId: asString(payload.workspaceId, 'workspaceId') },
            changedCount: Number(payload.changedCount) || 0,
          });
        }
        options.publishEvent(`ext.${id}.${name}`, args[1] ?? null);
        return null;
      }
      case 'runtime.status':
        return runtimeManager().summary(runtimeOf(evaluated));
      case 'runtime.start':
        if (args[1] !== undefined && typeof args[1] !== 'boolean')
          throw invalidArgs('cpuExperts must be a boolean');
        return runtimeManager().start(
          runtimeOf(evaluated),
          args[0] === undefined || args[0] === null ? undefined : asString(args[0], 'modelId'),
          args[1] === true,
        );
      case 'runtime.stop':
        await runtimeManager().stop(id);
        return null;
      case 'wildcards.search': {
        const query = asObject(args[0], 'query');
        if (query.q !== undefined && typeof query.q !== 'string')
          throw invalidArgs('q must be a string');
        return prompts().wildcards.search({
          ...styleContext(query),
          ...(typeof query.q === 'string' && { q: query.q.slice(0, 200) }),
          ...(query.limit !== undefined && { limit: optionalNumber(query.limit, 'limit') }),
        });
      }
      case 'wildcards.get': {
        const page = asObject(args[1], 'page');
        return prompts().wildcards.get(asString(args[0], 'listId'), {
          offset: optionalNumber(page.offset, 'offset'),
          limit: optionalNumber(page.limit, 'limit'),
        });
      }
      case 'wildcards.resolve': {
        const prompt = asString(args[0], 'prompt');
        if (prompt.length > MAX_PROMPT_CHARS)
          throw invalidArgs('prompt is longer than 65,536 characters');
        const input = asObject(args[1], 'options');
        return prompts().wildcards.resolve(prompt, {
          ...styleContext(input),
          seed: optionalNumber(input.seed, 'seed'),
          count: optionalNumber(input.count, 'count'),
        });
      }
      case 'helpers.match':
        return prompts().helpers.match(helperContext(args[0]));
      case 'helpers.get': {
        const depth = asObject(args[1], 'options').depth;
        if (depth !== undefined && depth !== 'brief' && depth !== 'full')
          throw invalidArgs('depth must be brief or full');
        return prompts().helpers.get(asString(args[0], 'id'), depth ?? 'brief');
      }
      case 'helpers.context': {
        const input = asObject(args[0], 'request');
        return prompts().helpers.context({
          ...(input.context !== undefined && { context: helperContext(input.context) }),
          ...(input.ids !== undefined && { ids: asStringList(input.ids, 'ids', 10) }),
          ...(input.budget !== undefined && { budget: optionalNumber(input.budget, 'budget') }),
        });
      }
      // The launcher checks every argument itself: ids, the profile allowlist and ownership.
      case 'comfy.installs':
        return launcher().installs(launchExtension(evaluated));
      case 'comfy.start':
        return launcher().start(launchExtension(evaluated), args[0], args[1]);
      case 'comfy.openDesktop':
        return launcher().openDesktop(launchExtension(evaluated), args[0]);
      case 'comfy.status':
        return launcher().status(launchExtension(evaluated), args[0]);
      case 'comfy.stop':
        await launcher().stop(launchExtension(evaluated), args[0]);
        return null;
    }
  }

  function launcher() {
    if (!options.comfy) throw new ComfyLaunchError('launcher_unavailable');
    return options.comfy;
  }

  const launchExtension = (evaluated: Evaluated) => ({
    id: evaluated.installed.manifest.id,
    title: evaluated.installed.manifest.title,
  });

  /** Turned off, removed or failed: Studio stops the ComfyUI servers it started for it. */
  async function stopComfyFor(id: string, revoke: boolean) {
    if (revoke) options.trust.revokeComfy(id);
    await options.comfy?.stopAll(id);
  }

  async function findComfyLauncher() {
    const { evaluated } = await listEvaluated();
    return evaluated.find(canLaunchComfy) ?? null;
  }

  /** The extension is on and holds `library.save`; anything else reads as no permission. */
  async function libraryAccess(id: string) {
    const item = await resolveActive(id);
    if (!options.librarySave || !item.granted.includes('library.save'))
      throw new ExtensionHostError(
        'permission_denied',
        'This extension cannot save to the Library.',
        403,
      );
  }

  function runtimeManager() {
    if (!options.runtime) throw new RuntimeError('runtime_unavailable');
    return options.runtime;
  }

  function runtimeOf(evaluated: Evaluated): RuntimeExtension {
    const { manifest, root } = evaluated.installed;
    if (!manifest.code.runtime || !evaluated.granted.includes('runtime'))
      throw new RuntimeError('runtime_unavailable');
    return {
      id: manifest.id,
      version: manifest.version,
      root,
      catalog: manifest.code.runtime.catalog,
      kind: manifest.code.runtime.kind,
    };
  }

  function supervisorFor(evaluated: Evaluated) {
    if (closed)
      throw new ExtensionHostError('extension_unavailable', 'The extension host has stopped.', 503);
    const { manifest, root } = evaluated.installed;
    const key = `${root}@${manifest.version}@${evaluated.granted.join(',')}`;
    const existing = supervisors.get(manifest.id);
    if (existing?.key === key) return existing.supervisor;
    if (existing) void existing.supervisor.stop();
    const serverEntry = insideRoot(root, manifest.code.server ?? '');
    if (!manifest.code.server || !serverEntry)
      throw new ExtensionHostError('extension_not_found', `${manifest.title} has no server.`, 404);
    const dataDir = evaluated.granted.includes('storage') ? dataDirOf(manifest.id) : null;
    const supervisor: ExtensionSupervisor = createExtensionSupervisor({
      ...options.supervisor,
      isEnabled: () =>
        supervisors.get(manifest.id)?.supervisor === supervisor &&
        options.trust.get(manifest.id)?.enabled === true,
      async beforeStart() {
        // The approval covers the files on disk now, also when a child starts again later.
        if (evaluated.origin === 'installed') await filesHash(evaluated.installed, true);
        const active = await requireActive(evaluated.installed);
        if (
          dataDir &&
          manifest.id === 'cozy.organizer' &&
          (active.official || active.origin === 'dev')
        ) {
          try {
            migrateWizardOrganizerPlans(dataDir);
          } catch (error) {
            options.log(
              'error',
              '[cozy.organizer] Could not move Wizard plans. Will retry next start. ' +
                String(error),
            );
          }
        }
      },
      onExit: () => {
        if (supervisors.get(manifest.id)?.supervisor === supervisor)
          void options.analysis?.cancel(manifest.id);
      },
      // The engine never outlives the extension's process: idle, disable, remove and exit.
      ...(options.runtime && manifest.code.runtime
        ? { afterStop: () => options.runtime!.stop(manifest.id) }
        : {}),
      // The ComfyUI it started belongs to the host and outlives an idle stop, not a crash loop.
      ...(evaluated.granted.includes('comfy.launch')
        ? { onFailed: () => void stopComfyFor(manifest.id, false) }
        : {}),
      id: manifest.id,
      version: manifest.version,
      root,
      serverEntry,
      dataDir,
      permissions: evaluated.granted,
      handleCtx: (method, args, isCurrent) =>
        handleCtx(
          evaluated,
          method,
          args,
          () => supervisors.get(manifest.id)?.supervisor === supervisor && isCurrent(),
        ),
      subscribe(pattern, forward) {
        const required = EXTENSION_EVENT_SUBSCRIPTIONS[pattern];
        if (!required || !evaluated.granted.includes(required))
          throw new Error(`${pattern} events need the ${required ?? 'matching'} permission`);
        const prefix = pattern.slice(0, -1);
        return options.subscribeEvents((event) => {
          if (event.type.startsWith(prefix))
            forward({ type: event.type, payload: event.payload, createdAt: event.createdAt });
        });
      },
      log: (level, message) => options.log(level, `[${manifest.id}] ${message}`),
    });
    supervisors.set(manifest.id, { key, supervisor });
    return supervisor;
  }

  async function stopSupervisor(id: string) {
    const entry = supervisors.get(id);
    supervisors.delete(id);
    await Promise.all([entry?.supervisor.stop(), options.analysis?.cancel(id)]);
  }

  async function toListItem(evaluated: Evaluated): Promise<StudioExtensionListItem> {
    const { manifest, source } = evaluated.installed;
    const entry = supervisors.get(manifest.id)?.supervisor;
    const rail = manifest.code.contributes?.rail;
    const record = evaluated.origin === 'installed' ? options.trust.install(manifest.id) : null;
    const { providerReview } = evaluated;
    const usage = await readUsage(evaluated.installed.root);
    return {
      id: manifest.id,
      ...(usage && { usage }),
      title: manifest.title,
      description: manifest.description ?? null,
      ...(manifest.labels && { labels: manifest.labels }),
      publisher: extensionPublisher(manifest.id),
      version: manifest.version,
      origin: evaluated.origin,
      official: providerReview ? providerReview.status === 'review' : evaluated.official,
      ...(providerReview && { providerReview }),
      ...(evaluated.official &&
        record?.verifiedWorkflowOffer && {
          workflowOffer: { source: record.source, sha256: record.archiveSha256 },
        }),
      sourceLabel: path.basename(source),
      state: evaluated.state,
      reason: evaluated.reason,
      reasonText: evaluated.reasonText,
      process: !manifest.code.server ? 'none' : (entry?.state() ?? 'stopped'),
      lastError: entry?.lastError() ?? null,
      permissions: manifest.code.permissions,
      newPermissions: evaluated.newPermissions,
      hasServer: Boolean(manifest.code.server),
      hasRuntime: Boolean(manifest.code.runtime),
      comfyLauncher: manifest.code.contributes?.comfyLauncher === true,
      ...(manifest.code.contributes?.promptAction ? { promptAction: true } : {}),
      ...(manifest.code.contributes?.settingsPanel ? { settingsPanel: true } : {}),
      ui: manifest.code.ui ? { entry: manifest.code.ui.entry } : null,
      rail: rail ? { icon: rail.icon, labels: rail.labels ?? {} } : null,
      librarySearch: manifest.code.contributes?.librarySearch,
      libraryActions: manifest.code.contributes?.libraryActions ?? [],
      viewActions: manifest.code.contributes?.viewActions,
      keepMounted: manifest.code.contributes?.keepMounted,
      imageBadge: manifest.code.contributes?.imageBadge,
      mcpToolPrefix: manifest.code.mcpToolPrefix,
      imageNames: manifest.code.contributes?.imageNames ?? null,
      tools: (manifest.code.tools ?? []).map(({ name, access, runAction }) => ({
        name,
        access,
        ...(runAction && { runAction }),
      })),
      workflows: await Promise.all(
        (manifest.code.contributes?.workflows ?? []).map(async (workflow) => ({
          ...workflow,
          schema:
            (await readWorkflowSchema(evaluated.installed, workflow.parameters))?.json ?? null,
        })),
      ),
      dataBytes: await folderBytes(dataDirOf(manifest.id)),
    };
  }

  async function listEvaluated(refresh = false) {
    const listing = await options.store.list({ refresh });
    return {
      listing,
      evaluated: await Promise.all(listing.codeExtensions.map((item) => evaluate(item))),
    };
  }

  async function findTool(name: string) {
    const { evaluated } = await listEvaluated();
    for (const item of evaluated) {
      const tool = item.installed.manifest.code.tools?.find((entry) => entry.name === name);
      if (tool)
        return {
          extensionId: item.installed.manifest.id,
          title: item.installed.manifest.title,
          access: tool.access,
          enabled: item.state === 'enabled',
          ...(tool.textRequest && { textRequest: true as const }),
          ...(tool.runAction && { runAction: tool.runAction }),
          ...(isComfyStart(item, name, tool.access) ? { comfyStart: true } : {}),
        };
    }
    return null;
  }

  async function readSchema(installed: InstalledCodeExtension, input: string) {
    const key = `${installed.root}@${installed.manifest.version}/${input}`;
    const cached = schemaCache.get(key);
    if (cached) return cached;
    const file = insideRoot(installed.root, input);
    let schema: Record<string, unknown> = { type: 'object' };
    try {
      const value: unknown = file ? JSON.parse(await readFile(file, 'utf8')) : null;
      if (value && typeof value === 'object' && (value as { type?: unknown }).type === 'object')
        schema = value as Record<string, unknown>;
    } catch {
      /* A missing or broken schema lists the tool with an open object schema. */
    }
    schemaCache.set(key, schema);
    return schema;
  }

  async function listWorkflows(): Promise<ExtensionWorkflowListing[]> {
    const { evaluated } = await listEvaluated();
    const listings = evaluated.flatMap((item) =>
      (item.installed.manifest.code.contributes?.workflows ?? []).map((workflow) => ({
        extensionId: item.installed.manifest.id,
        extensionTitle: item.installed.manifest.title,
        version: item.installed.manifest.version,
        enabled: item.state === 'enabled',
        reason: item.reason,
        workflow,
      })),
    );
    options.workflowLabels?.record(listings);
    return listings;
  }

  async function findWorkflow(recipeId: string) {
    const claimants = (await listWorkflows()).filter(
      (listing) => listing.workflow.recipeId === recipeId,
    );
    return claimants.find((listing) => listing.enabled) ?? claimants[0] ?? null;
  }

  const workflowSchemaCache = new Map<string, ExtensionWorkflowSchema | null>();
  async function workflowSchema(listing: ExtensionWorkflowListing) {
    const installed = await findInstalled(listing.extensionId);
    return installed ? readWorkflowSchema(installed, listing.workflow.parameters) : null;
  }
  async function readWorkflowSchema(installed: InstalledCodeExtension, parameters: string) {
    const key = `${installed.root}@${installed.manifest.version}/${parameters}`;
    if (workflowSchemaCache.has(key)) return workflowSchemaCache.get(key)!;
    const file = insideRoot(installed.root, parameters);
    let result: ExtensionWorkflowSchema | null = null;
    try {
      const json: unknown = file ? JSON.parse(await readFile(file, 'utf8')) : null;
      const schema = compileWorkflowParamsSchema(json);
      if (schema) result = { json: json as Record<string, unknown>, schema };
    } catch {
      /* A missing or broken schema leaves the workflow unusable; callers report it. */
    }
    workflowSchemaCache.set(key, result);
    return result;
  }

  async function readJsonInside(installed: InstalledCodeExtension, relative: string) {
    const file = insideRoot(installed.root, relative);
    if (!file) throw new Error(`${relative} is outside the extension`);
    return JSON.parse(await readFile(file, 'utf8')) as unknown;
  }

  async function presetEntries() {
    const { evaluated } = await listEvaluated();
    const entries: {
      listing: ProviderPresetListing;
      descriptor: ProviderPresetListing['descriptor'];
      workflow: unknown;
    }[] = [];
    for (const item of evaluated) {
      const { manifest } = item.installed;
      const presets = manifest.code.contributes?.providerPresets ?? [];
      if (
        item.state !== 'enabled' ||
        presets.length === 0 ||
        !item.granted.includes('providers.presets')
      )
        continue;
      let catalog: ComfyModelCatalog | null = null;
      let catalogIssue: string | null = null;
      const modelSets = manifest.code.contributes?.modelSets;
      if (modelSets) {
        try {
          const parsed = parseComfyModelCatalog(await readJsonInside(item.installed, modelSets));
          if (parsed.ok) catalog = parsed.catalog;
          else catalogIssue = `${modelSets}: ${parsed.issues.join('; ')}`;
        } catch {
          catalogIssue = `${modelSets} is missing or not JSON`;
        }
      }
      for (const preset of presets) {
        const base = {
          extensionId: manifest.id,
          extensionTitle: manifest.title,
          presetId: preset.id,
          labels: preset.labels,
        };
        let raw: unknown;
        try {
          raw = await readJsonInside(item.installed, preset.file);
        } catch {
          entries.push({
            listing: {
              ...base,
              meta: null,
              descriptor: null,
              issues: [`${preset.file} is missing or not JSON`],
            },
            descriptor: null,
            workflow: null,
          });
          continue;
        }
        const parsed = parseProviderPresetFile(raw, preset.id, catalog);
        const issues = parsed.ok ? [] : parsed.issues;
        if (catalogIssue) issues.unshift(catalogIssue);
        entries.push(
          parsed.ok && !catalogIssue
            ? {
                listing: {
                  ...base,
                  meta: parsed.meta,
                  descriptor: parsed.descriptor,
                  issues,
                },
                descriptor: parsed.descriptor,
                workflow: parsed.workflow,
              }
            : {
                listing: {
                  ...base,
                  meta: parsed.ok ? parsed.meta : null,
                  descriptor: null,
                  issues,
                },
                descriptor: null,
                workflow: null,
              },
        );
      }
    }
    return entries;
  }

  async function wildcardFiles(): Promise<CodeExtensionWildcardFile[]> {
    const { evaluated } = await listEvaluated();
    const files: CodeExtensionWildcardFile[] = [];
    for (const item of evaluated) {
      const { manifest } = item.installed;
      const relative = manifest.code.contributes?.wildcards;
      if (item.state !== 'enabled' || !relative) continue;
      const base = {
        extensionId: manifest.id,
        title: manifest.title,
        description: manifest.description || null,
        version: manifest.version,
      };
      const file = insideRoot(item.installed.root, relative);
      try {
        if (!file) throw new Error('outside');
        files.push({ ...base, text: await readFile(file, 'utf8'), issue: null });
      } catch {
        files.push({ ...base, text: null, issue: `${relative} is missing.` });
      }
    }
    return files;
  }

  async function helperFiles(): Promise<CodeExtensionHelperFiles[]> {
    const { evaluated } = await listEvaluated();
    const result: CodeExtensionHelperFiles[] = [];
    for (const item of evaluated) {
      const { manifest } = item.installed;
      const paths = manifest.code.contributes?.helpers;
      if (item.state !== 'enabled' || !paths?.length) continue;
      const files: CodeExtensionHelperFiles['files'] = [];
      for (const relative of paths) {
        const file = insideRoot(item.installed.root, relative);
        try {
          if (!file) throw new Error('outside');
          const text = await readFile(file, 'utf8');
          files.push(
            Buffer.byteLength(text) > HELPER_MAX_FILE_BYTES
              ? { path: relative, text: null, issue: `${relative} is larger than 256 KiB.` }
              : { path: relative, text, issue: null },
          );
        } catch {
          files.push({ path: relative, text: null, issue: `${relative} is missing.` });
        }
      }
      result.push({
        extensionId: manifest.id,
        title: manifest.title,
        version: manifest.version,
        files,
      });
    }
    return result;
  }

  return {
    runs,
    async authorizeAnalysis(id, input) {
      const item = await resolveActive(id);
      if (!options.analysis || !item.granted.includes('analysis.run'))
        throw new ExtensionHostError('permission_denied', 'Needs analysis.run.', 403);
      const supervisor = supervisorFor(item);
      await supervisor.ensureReady();
      const current = supervisor.currentProcess();
      return options.analysis.authorize(
        id,
        () =>
          supervisors.get(id)?.supervisor === supervisor &&
          current() &&
          options.trust.get(id)?.enabled === true,
        input,
      );
    },
    async reviewLibrarySave(id, input) {
      await libraryAccess(id);
      return options.librarySave!.review(id, input);
    },
    async answerLibrarySave(id, reviewId, accept) {
      await libraryAccess(id);
      return options.librarySave!.answer(id, reviewId, accept);
    },
    async reviewOutput(id, input) {
      const item = await resolveActive(id);
      const tool = item.installed.manifest.code.tools?.find(
        (t) => t.runAction === 'outputs.capture' && t.access === 'write',
      );
      if (!tool || !options.runActions || !item.granted.includes('outputs.capture'))
        throw new ExtensionHostError(
          'permission_denied',
          'This workflow cannot save an output.',
          403,
        );
      const supervisor = supervisorFor(item);
      try {
        return await runActions.review(
          {
            extensionId: id,
            dataDir: dataDirOf(id),
            name: tool.name,
            supervisor,
            services: options.runActions(),
            isAuthorized: (owner) =>
              !closed &&
              supervisors.get(id)?.supervisor === supervisor &&
              runOwnerKey(item, owner.recipeId, 'outputs.capture') === owner.ownerKey,
          },
          input,
        );
      } catch (error) {
        if (
          error instanceof ExtensionHostError &&
          (error.code === 'permission_denied' || error.code === 'invalid_arguments')
        )
          throw error;
        throw new ExtensionHostError(
          'extension_failed',
          'Unable to review or save the workflow output.',
          409,
        );
      }
    },
    wildcardFiles,
    helperFiles,
    async listProviderPresets() {
      return (await presetEntries()).map((entry) => entry.listing);
    },
    async readProviderPreset(extensionId, presetId) {
      const entry = (await presetEntries()).find(
        (item) => item.listing.extensionId === extensionId && item.listing.presetId === presetId,
      );
      return entry?.descriptor
        ? { listing: entry.listing, descriptor: entry.descriptor, workflow: entry.workflow }
        : null;
    },
    async librarySearch() {
      const { evaluated } = await listEvaluated();
      return evaluated.find(
        (item) =>
          item.state === 'enabled' && item.installed.manifest.code.contributes?.librarySearch,
      )?.installed.manifest.id;
    },
    async list() {
      const { listing, evaluated } = await listEvaluated(true);
      const installedIds = new Set(listing.codeExtensions.map((item) => item.manifest.id));
      options.workflowLabels?.record(
        evaluated.flatMap((item) =>
          (item.installed.manifest.code.contributes?.workflows ?? []).map((workflow) => ({
            extensionId: item.installed.manifest.id,
            extensionTitle: item.installed.manifest.title,
            workflow,
          })),
        ),
      );
      const keptIds = existsSync(options.dataDir)
        ? (await readdir(options.dataDir, { withFileTypes: true }))
            .filter((entry) => entry.isDirectory() && entry.name !== BACKUPS_FOLDER)
            .map((entry) => entry.name)
            .filter((id) => !installedIds.has(id))
        : [];
      return {
        apiVersion: STUDIO_EXTENSION_API_VERSION,
        previousSearchIndex: existsSync((await import('../../catalogIndex')).previousIndex()),
        extensions: await Promise.all(evaluated.map(toListItem)),
        keptData: await Promise.all(
          keptIds.map(async (id) => ({ id, bytes: await folderBytes(dataDirOf(id)) })),
        ),
        workflowLabels: options.workflowLabels?.read() ?? {},
        invalid: listing.invalid.map(({ folder, issues }) => ({
          folder: path.basename(folder),
          issues,
        })),
      };
    },
    async listApprovedProviders() {
      if (
        closed ||
        !Object.values(options.trust.read().extensions).some(
          (decision) => decision.enabled && decision.providerApprovalId,
        )
      )
        return [];
      const { codeExtensions } = await options.store.list();
      const approvals: ApprovedProviders[] = [];
      for (const installed of codeExtensions) {
        if (!installed.manifest.code.contributes?.providers) continue;
        const item = await evaluate(installed);
        if (item.state !== 'enabled') continue;
        const review = item.providerReview;
        if (review?.status === 'review') approvals.push(review);
      }
      const trust = options.trust.read();
      return closed
        ? []
        : approvals.filter((review) => {
            const id = review.providers[0].descriptor.id.split('/')[0];
            const decision = trust.extensions[id],
              install = trust.installs[id];
            return (
              decision?.enabled &&
              decision.providerApprovalId === review.approvalId &&
              !!install &&
              decision.filesHash === install.filesHash &&
              decision.providerPolicySha256 === install.providerPolicySha256
            );
          });
    },
    async executeProvider({ approvalId, input, broker, job, signal, isCurrent, beforeRequest }) {
      const extensionId = job.providerId.split('/')[0];
      const installed = await findInstalled(extensionId, true);
      const evaluated = installed && (await evaluate(installed));
      const review = evaluated?.providerReview;
      const declared = installed?.manifest.code.contributes?.providers?.find(
        (provider) => provider.id === job.providerId,
      );
      const policy =
        review?.status === 'review' &&
        review.approvalId === approvalId &&
        review.providers.find((p) => p.descriptor.id === job.providerId);
      if (
        !declared ||
        !policy ||
        !evaluated ||
        evaluated.state !== 'enabled' ||
        signal.aborted ||
        !isCurrent(job)
      )
        throw new ExtensionHostError(
          'extension_blocked',
          'The provider approval is no longer current.',
          409,
        );
      const supervisor = supervisorFor(evaluated);
      return supervisor.executeProvider({
        input,
        broker,
        descriptor: policy.descriptor,
        scope: {
          job,
          extensionId,
          approvalId,
          signal,
          beforeRequest,
          permissions: evaluated.granted,
          provider: { ...declared, credentials: policy.credentials },
          isCurrent: () => {
            const decision = options.trust.get(extensionId);
            return (
              !closed &&
              !!decision?.enabled &&
              decision.providerApprovalId === approvalId &&
              supervisors.get(extensionId)?.supervisor === supervisor &&
              isCurrent(job)
            );
          },
        },
      });
    },
    async enable(id, approval) {
      const revocation = revocations.get(id);
      const transfer = transferFor(id);
      const revision = transfer?.revision;
      const installed = await findInstalled(id, true);
      if (!installed)
        throw new ExtensionHostError('extension_not_found', `${id} is not installed.`, 404);
      const { manifest } = installed;
      const blocked = activationBlock(manifest);
      if (blocked)
        throw withServerText(
          new ExtensionHostError('extension_blocked', `${manifest.title} ${blocked.reason}.`, 409),
          blocked.reasonText,
        );
      // The dialog must show what is on disk now; a stale dialog approves nothing.
      if (
        approval.version !== manifest.version ||
        approval.permissions.length !== manifest.code.permissions.length ||
        !manifest.code.permissions.every((permission) => approval.permissions.includes(permission))
      )
        throw withServerText(
          new ExtensionHostError(
            'invalid_arguments',
            `${manifest.title} changed while the dialog was open. Review it again.`,
            409,
          ),
          serverText('extension.changedApproval'),
        );
      // Agents find a tool by name: two enabled extensions may not share a tool prefix.
      const prefix = manifest.code.mcpToolPrefix;
      if (prefix) {
        const { evaluated } = await listEvaluated();
        const holder = evaluated.find(
          (item) =>
            item.state === 'enabled' &&
            item.installed.manifest.id !== id &&
            item.installed.manifest.code.mcpToolPrefix === prefix,
        );
        if (holder)
          throw withServerText(
            new ExtensionHostError(
              'tool_prefix_in_use',
              `${holder.installed.manifest.title} already uses the agent tool prefix ${prefix}. Turn it off first.`,
              409,
            ),
            serverText('extension.toolConflict', { prefix }),
          );
      }
      // One enabled extension owns each workflow recipe id.
      const recipeIds = new Set(
        (manifest.code.contributes?.workflows ?? []).flatMap(workflowRouteIds),
      );
      if (recipeIds.size > 0) {
        const owner = (await listWorkflows()).find(
          (listing) =>
            listing.enabled &&
            listing.extensionId !== id &&
            workflowRouteIds(listing.workflow).some((route) => recipeIds.has(route)),
        );
        if (owner)
          throw withServerText(
            new ExtensionHostError(
              'workflow_in_use',
              `${manifest.title} conflicts with ${owner.extensionId}, which already provides the workflow ${owner.workflow.recipeId}. Turn it off first.`,
              409,
            ),
            serverText('extension.workflowConflict', { id: owner.extensionId }),
          );
      }
      const origin = originOf(installed.root);
      hashCache.clear();
      if (approval.workflowSha256 !== undefined) {
        const record = options.trust.install(id);
        if (
          !record?.verifiedWorkflowOffer ||
          record.archiveSha256 !== approval.workflowSha256 ||
          !(await isOfficial(installed, origin, record)) ||
          (await evaluate(installed)).state !== 'disabled'
        )
          throw new ExtensionHostError(
            'invalid_arguments',
            'This workflow changed. Review it again.',
            409,
          );
      }
      const files = origin === 'installed' ? await filesHash(installed) : null;
      let runLibraryId: string | undefined;
      let missingRuns: string[] = [];
      if (transfer) {
        const { recipeId, label } = transfer;
        const migration = options.runMigration;
        const record = options.trust.install(id);
        if (!migration || !record?.runOwnerKey || !(await isOfficial(installed, origin, record)))
          throw new ExtensionHostError(
            'extension_blocked',
            label + ' requires a verified installation.',
            409,
          );
        const inUse = () =>
          withServerText(
            new ExtensionHostError(
              'workflow_in_use',
              label +
                ' still has work in progress. Wait for it to finish, then try enabling again.',
              409,
            ),
            serverText('extension.runCopyBusy', { label }),
          );
        if (transfer.transferring || revision !== transfer.revision || migration.busy(recipeId))
          throw inUse();
        const { id: libraryId, path: libraryPath } = migration.library();
        const isAuthorized = () => {
          if (closed || revision !== transfer.revision) return false;
          const current = migration.library();
          return current.id === libraryId && current.path === libraryPath;
        };
        transfer.transferring = true;
        try {
          await migration.drain();
          if (!isAuthorized()) throw new Error();
          if (migration.busy(recipeId)) throw inUse();
          const result = await migrateWorkflowRuns({
            recipeId,
            sourceDir: path.join(libraryPath, '.studio', 'state', recipeId),
            dataDir: dataDirOf(id),
            libraryId,
            backupDir: path.resolve(options.dataDir, '..', 'ExtensionBackups'),
            db: migration.getDb(),
            outputRoots: migration.outputRoots?.(),
            language: migration.language(),
            isAuthorized,
          });
          if (result?.status === 'copied') missingRuns = result.missingRuns;
          if (result?.status === 'active')
            throw withServerText(
              new ExtensionHostError(
                'workflow_in_use',
                label +
                  ' (' +
                  result.runId +
                  ') has an unfinished run. Follow the upgrade guide to recover the previous installation and finish the run before retrying.',
                409,
              ),
              serverText('extension.runCopyActive', { label, run: result.runId }),
            );
          if (result?.status === 'pending') {
            const names = (ids: string[]) => [...new Set(ids)].join(', ');
            const older = names(result.blockedRuns.older);
            const external = names(result.blockedRuns.external);
            const missing = names(result.blockedRuns.missing);
            const invalid = names(result.blockedRuns.invalid);
            throw withServerText(
              new ExtensionHostError(
                'workflow_in_use',
                [
                  label + ' could not copy all runs. Studio kept the originals.',
                  older && 'Compare older runs in outputs (' + older + ') with your backup.',
                  external &&
                    'These runs reference unsupported files outside their folders (' +
                      external +
                      '). Keep the files in place. See the upgrade guide to restore the previous version.',
                  missing && 'Restore missing run files from backup (' + missing + ').',
                  invalid && 'Restore invalid Library links from backup (' + invalid + ').',
                  !external && 'Then try enabling again.',
                ]
                  .filter(Boolean)
                  .join(' '),
                409,
              ),
              serverText('extension.runCopyPending', { label, older, external, missing, invalid }),
            );
          }
          if (result?.status === 'conflict')
            throw withServerText(
              new ExtensionHostError(
                'workflow_in_use',
                'The original runs changed after the first copy. Studio kept both versions. Compare them with the backup and resolve the differences before enabling again.',
                409,
              ),
              serverText('extension.runCopyConflict', { label }),
            );
          if (
            !isAuthorized() ||
            files !== (await hashExtensionFiles(installed.root)) ||
            !isAuthorized() ||
            record.runOwnerKey !== options.trust.install(id)?.runOwnerKey
          )
            throw new Error();
          if (migration.busy(recipeId)) throw inUse();
          runLibraryId = libraryId;
          transfer.revision++;
        } catch (error) {
          if (error instanceof ExtensionHostError) throw error;
          throw withServerText(
            new ExtensionHostError(
              'extension_blocked',
              'Studio could not verify the ' +
                label +
                ' run copy. Check the selected Library, original runs and backup, then try enabling again.',
              409,
            ),
            serverText('extension.runCopyUnverified', { label }),
          );
        } finally {
          transfer.transferring = false;
        }
      }
      let providerApproval;
      if (manifest.code.contributes?.providers) {
        const reviewed = await reviewProviders(installed);
        const pin = options.trust.install(id);
        if (
          reviewed.status !== 'review' ||
          reviewed.approvalId !== approval.providerApprovalId ||
          !pin?.providerPolicySha256 ||
          files !== pin.filesHash
        )
          throw new ExtensionHostError(
            'extension_blocked',
            'Review the current provider destinations before enabling.',
            409,
          );
        providerApproval = {
          providerApprovalId: reviewed.approvalId,
          providerExecutionIds: Object.fromEntries(
            reviewed.providers.map(({ descriptor }) => [
              descriptor.id,
              randomBytes(32).toString('hex'),
            ]),
          ),
          providerPolicySha256: pin.providerPolicySha256,
        };
      }
      if (revocations.get(id) !== revocation)
        throw new ExtensionHostError(
          'extension_disabled',
          `${manifest.title} was turned off while Studio checked it.`,
          409,
        );
      options.trust.set(id, {
        ...providerApproval,
        enabled: true,
        version: manifest.version,
        permissions: [...manifest.code.permissions],
        filesHash: files,
        ...(transfer && runLibraryId && { [transfer.libraryKey]: runLibraryId }),
        origin,
        approvedAt: new Date().toISOString(),
      });
      supervisors.get(id)?.supervisor.resetFailures();
      options.log('info', `[${id}] enabled ${manifest.version} (${origin})`);
      const item = await toListItem(await evaluate(installed));
      return missingRuns.length ? { ...item, missingRuns } : item;
    },
    async disable(id) {
      revoke(id);
      invalidateTransfer(id);
      await Promise.all([stopSupervisor(id), stopComfyFor(id, false)]);
      options.log('info', `[${id}] disabled`);
    },
    stopServer: stopSupervisor,
    async reload(id) {
      invalidateTransfer(id);
      hashCache.clear();
      schemaCache.clear();
      workflowSchemaCache.clear();
      await stopSupervisor(id);
      await options.store.list({ refresh: true });
    },
    async remove(id) {
      invalidateTransfer(id);
      const installed = await findInstalled(id, true);
      if (!installed)
        throw new ExtensionHostError('extension_not_found', `${id} is not installed.`, 404);
      if (originOf(installed.root) !== 'installed')
        throw new ExtensionHostError(
          'invalid_arguments',
          'A dev-source extension is read in place; remove it from its folder.',
          409,
        );
      revoke(id);
      await Promise.all([stopSupervisor(id), stopComfyFor(id, false)]);
      await removeInstalledExtension(installed.root, id).catch((error) => {
        const text = errorServerText(error);
        if (!text) throw error;
        throw withServerText(
          new ExtensionHostError('extension_unavailable', (error as Error).message, 409),
          text,
        );
      });
      options.trust.forgetInstall(id);
      await options.store.list({ refresh: true });
      options.log('info', `[${id}] removed; its data folder stays`);
    },
    async eraseData(id) {
      const dir = dataDirOf(id);
      if (!/^[a-z0-9][a-z0-9.-]*$/.test(id) || !existsSync(dir))
        throw new ExtensionHostError('extension_not_found', `${id} has no kept data.`, 404);
      await stopSupervisor(id);
      const backup = path.join(
        options.dataDir,
        BACKUPS_FOLDER,
        `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}`,
      );
      await mkdir(path.dirname(backup), { recursive: true });
      await cp(dir, backup, { recursive: true, errorOnExist: true, force: false });
      // A checked backup: same files and bytes as the folder, before anything is removed.
      const [sourceFiles, backupFiles] = await Promise.all([listFiles(dir), listFiles(backup)]);
      const [sourceBytes, backupBytes] = await Promise.all([folderBytes(dir), folderBytes(backup)]);
      if (sourceFiles.join('\n') !== backupFiles.join('\n') || sourceBytes !== backupBytes)
        throw new ExtensionHostError(
          'tool_failed',
          'The backup did not match the data folder; nothing was erased.',
          409,
        );
      await rm(dir, { recursive: true, force: true });
      await rm(settingsFileOf(id), { force: true });
      options.log('info', `[${id}] data erased after a checked backup`);
      return {
        backup: path.relative(options.dataDir, backup).split(path.sep).join('/'),
        files: sourceFiles.length,
      };
    },
    async proxy(id, request, rest, waitForComfyStart) {
      const evaluated = await resolveActive(id);
      if (evaluated.providerReview)
        throw new ExtensionHostError(
          'extension_blocked',
          'A provider only serves worker jobs.',
          409,
        );
      const start = request.method === 'POST' && rest === 'start' && canLaunchComfy(evaluated);
      if (start) waitForComfyStart?.();
      const supervisor = supervisorFor(evaluated);
      const { port, token } = await supervisor.ensureReady();
      const target = new URL(request.url);
      const url = `http://127.0.0.1:${port}/${rest}${target.search}`;
      const headers = new Headers(request.headers);
      for (const name of ['host', 'cookie', 'authorization', 'origin', 'referer'])
        headers.delete(name);
      headers.set('authorization', `Bearer ${token}`);
      headers.set(EXTENSION_BASE_HEADER, `/api/ext/${id}`);
      const hasBody = !['GET', 'HEAD'].includes(request.method);
      let response: Response;
      try {
        response = await fetch(url, {
          method: request.method,
          headers,
          body: hasBody ? request.body : undefined,
          redirect: 'manual',
          signal: start
            ? AbortSignal.any([
                request.signal,
                AbortSignal.timeout(COMFY_START_TIMEOUT_SECONDS * 1000),
              ])
            : request.signal,
          // Half duplex streams the request body instead of buffering it.
          duplex: 'half',
        } as RequestInit);
      } catch (error) {
        if (request.signal.aborted) throw error;
        throw new ExtensionHostError(
          'extension_unavailable',
          `${evaluated.installed.manifest.title} did not answer. Studio restarts it on the next request.`,
          503,
        );
      } finally {
        supervisor.touch();
      }
      const responseHeaders = new Headers(response.headers);
      // fetch already decoded the body.
      responseHeaders.delete('content-encoding');
      responseHeaders.delete('content-length');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
      });
    },
    async staticFile(id, rest) {
      const evaluated = await resolveActive(id);
      const { manifest, root } = evaluated.installed;
      let relative: string | null = null;
      if (rest.startsWith('ui/') && manifest.code.ui) {
        const uiDir = path.posix.dirname(manifest.code.ui.entry);
        relative = `${uiDir === '.' ? '' : `${uiDir}/`}${rest.slice('ui/'.length)}`;
      } else if (rest.startsWith('assets/')) relative = rest;
      if (!relative) return null;
      const contentType = CONTENT_TYPES[path.extname(relative).toLowerCase()];
      const file = contentType ? insideRoot(root, relative) : null;
      if (!file || !existsSync(file)) return null;
      const bytes = await readFile(file);
      if (contentType.startsWith('text/javascript'))
        return {
          body: new TextEncoder().encode(rewriteExtensionUiImports(bytes.toString('utf8'))),
          contentType,
        };
      return { body: new Uint8Array(bytes), contentType };
    },
    async listTools() {
      const { evaluated } = await listEvaluated();
      const tools: ExtensionToolListing[] = [];
      for (const item of evaluated) {
        if (item.state !== 'enabled') continue;
        const { id, version } = item.installed.manifest;
        for (const tool of item.installed.manifest.code.tools ?? []) {
          // Advertise only patterns Go MCP clients (RE2) can compile; the call reaches the tool unchanged.
          const { schema: inputSchema, dropped } = advertisedMcpSchema(
            tool.runAction
              ? runActionSchema(tool.runAction)
              : // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Schemas are cached after the first read.
                await readSchema(item.installed, tool.input),
          );
          const warning = `${id}@${version}/${tool.name}`;
          if (dropped.length && !patternWarnings.has(warning)) {
            patternWarnings.add(warning);
            options.log(
              'warn',
              `[${id}] tool ${tool.name}: ${dropped.length} pattern(s) left out of the schema shown to agents, because Go MCP clients (RE2) cannot compile them: ${dropped.map((entry) => `${entry.path} ${JSON.stringify(entry.pattern)}`).join('; ')}. Rewrite them without lookaround, backreferences, atomic groups or possessive quantifiers.`,
            );
          }
          tools.push({
            extensionId: id,
            name: tool.name,
            ...(isComfyStart(item, tool.name, tool.access) ? { comfyStart: true } : {}),
            ...(tool.webMcp && { webMcp: true as const }),
            ...(tool.runAction && { runAction: tool.runAction }),
            access: tool.access,
            description: tool.description,
            inputSchema,
          });
        }
      }
      return tools;
    },
    findTool,
    async callTool(name, args, grant) {
      const found = await findTool(name);
      if (!found) throw new ExtensionHostError('extension_not_found', `Unknown tool ${name}.`, 404);
      const evaluated = await resolveActive(found.extensionId);
      const tool = evaluated.installed.manifest.code.tools?.find((item) => item.name === name);
      if (tool?.textRequest) {
        const owner = found.extensionId;
        if (
          !grant ||
          grant.action !== 'analysis.requestText' ||
          grant.extensionId !== owner ||
          !grant.canWrite() ||
          tool.access !== 'write' ||
          !evaluated.granted.includes('analysis.run')
        )
          throw new ExtensionHostError('permission_denied', 'Full control required.', 403);
        const key = crypto.randomUUID();
        const supervisor = supervisorFor(evaluated);
        let live = true;
        textTurns.set(key, {
          owner,
          allowed: () =>
            live &&
            grant.canWrite() &&
            supervisors.get(owner)?.supervisor === supervisor &&
            options.trust.get(owner)?.enabled === true,
        });
        try {
          return await supervisor.callTool(
            name,
            args,
            Math.max(...Object.values(ANALYSIS_AGENT_TIMEOUT_MS)) + 30_000,
            key,
          );
        } finally {
          live = false;
          textTurns.delete(key);
        }
      }
      if (grant || tool?.runAction) {
        const { extensionId: id } = found;
        const action = tool?.runAction;
        if (
          !grant ||
          !action ||
          tool.access !== 'write' ||
          !options.runActions ||
          grant.extensionId !== id ||
          grant.action !== action ||
          !grant.canWrite() ||
          !evaluated.granted.includes(action)
        )
          throw new ExtensionHostError(
            'permission_denied',
            'This tool requires an authorized run action.',
            403,
          );
        const supervisor = supervisorFor(evaluated);
        return runActions
          .invoke({
            extensionId: id,
            dataDir: dataDirOf(id),
            name,
            args,
            action,
            supervisor,
            services: options.runActions(),
            isAuthorized: (owner) =>
              grant.canWrite() &&
              supervisors.get(id)?.supervisor === supervisor &&
              runOwnerKey(evaluated, owner.recipeId, action) === owner.ownerKey,
          })
          .catch((error: unknown) => {
            if (
              error instanceof ExtensionHostError &&
              (error.code === 'invalid_arguments' || error.code === 'permission_denied')
            )
              throw error;
            // Do not let a tool's own errors, a foreign receipt or SQLite details replace the host's reply.
            throw new ExtensionHostError(
              'extension_failed',
              'The requested workflow action could not be completed.',
              409,
            );
          });
      }
      return supervisorFor(evaluated).callTool(
        name,
        args,
        found.comfyStart && canLaunchComfy(evaluated)
          ? COMFY_START_TIMEOUT_SECONDS * 1000
          : undefined,
      );
    },
    listWorkflows,
    workflowLabel: (recipeId) => findWorkflowLabel(options.workflowLabels?.read() ?? {}, recipeId),
    findWorkflow,
    workflowSchema,
    async buildWorkflowSpec(recipeId, input) {
      const listing = await findWorkflow(recipeId);
      if (!listing?.enabled)
        throw new ExtensionHostError(
          'workflow_unavailable',
          listing
            ? `${listing.extensionTitle} is turned off. The user enables it in Settings → Extensions.`
            : `Workflow ${recipeId} is not installed.`,
          400,
        );
      const evaluated = await resolveActive(listing.extensionId);
      return supervisorFor(evaluated).buildWorkflowSpec(recipeId, input);
    },
    compatibility,
    async repinAfterInstall(id, provenance, newWorkflow) {
      invalidateTransfer(id);
      if (newWorkflow) revoke(id);
      const installed = await findInstalled(id, true);
      hashCache.clear();
      schemaCache.clear();
      workflowSchemaCache.clear();
      await stopSupervisor(id);
      if (!installed || originOf(installed.root) !== 'installed') return;
      const policy =
        installed.manifest.code.contributes?.providers && officialProviderSource(id, provenance)
          ? await readProviderPolicy(installed)
          : null;
      options.trust.recordInstall(
        id,
        {
          ...provenance,
          ...(policy && { providerPolicySha256: policy.sha256 }),
          version: installed.manifest.version,
          filesHash: await filesHash(installed),
          installedAt: new Date().toISOString(),
        },
        installed.manifest.code.permissions,
      );
      // The new files need approval, so nothing the old ones started or asked for may stay.
      if (!options.trust.get(id)?.enabled) await stopComfyFor(id, true);
    },
    async agentExtensions() {
      const { evaluated } = await listEvaluated();
      return evaluated.map(({ installed, state }) => {
        const { id, title, description, version } = installed.manifest;
        return { id, title, description, version, state };
      });
    },
    async agentSkill(id) {
      const installed = await findInstalled(id);
      if (!installed || (await evaluate(installed)).state !== 'enabled') return null;
      return readGuide(installed.root, 'SKILL.md');
    },
    async isCodeExtension(id) {
      return Boolean(await findInstalled(id));
    },
    async runtimeTarget(id) {
      runtimeManager();
      return runtimeOf(await resolveActive(id));
    },
    async comfyLauncher() {
      const found = await findComfyLauncher();
      if (!found || !options.comfy) return null;
      const { id, title } = found.installed.manifest;
      const request = options.comfy.pendingRequest(id);
      return {
        extensionId: id,
        title,
        servers: options.comfy.servers(id),
        starting: options.comfy.isStarting(id),
        startingSince: options.comfy.startingSince(id),
        failure: options.comfy.failure(id),
        grantRequest: request
          ? {
              id: request.id,
              extensionId: request.extensionId,
              extensionTitle: request.extensionTitle,
              installId: request.installId,
              label: request.label,
              flavor: request.flavor,
              requestedAt: request.requestedAt,
            }
          : null,
      };
    },
    async startComfyLauncher(input) {
      const found = await findComfyLauncher();
      if (!found || !options.comfy) throw new ComfyLaunchError('launcher_unavailable');
      return supervisorFor(found).callLauncher(input);
    },
    async stopComfyStart() {
      const found = await findComfyLauncher();
      if (found) await options.comfy?.cancelStart(found.installed.manifest.id);
    },
    async stopComfyServer(handle, force) {
      if (!options.comfy) throw new ComfyLaunchError('launcher_unavailable');
      return options.comfy.userStop(handle, force);
    },
    holdComfyServer(handle) {
      if (!options.comfy) throw new ComfyLaunchError('launcher_unavailable');
      options.comfy.hold(handle);
    },
    async comfyStartLog() {
      const found = await findComfyLauncher();
      return (found && options.comfy?.failureLog(found.installed.manifest.id)) || null;
    },
    async comfyLaunchTitles() {
      const { evaluated } = await listEvaluated();
      return new Map(
        evaluated
          .filter((item) => item.state === 'enabled' && item.granted.includes('comfy.launch'))
          .map((item) => [item.installed.manifest.id, item.installed.manifest.title]),
      );
    },
    processPid: (id) => supervisors.get(id)?.supervisor.pid() ?? null,
    async shutdown() {
      closed = true;
      // Together, inside the exit time limit. Each child gets its stop message before its engine ends.
      const children = [...supervisors.keys()].map((id) => stopSupervisor(id));
      const services = Promise.all([options.runtime?.shutdown(), options.comfy?.shutdown()]);
      await Promise.allSettled([...children, services]);
      await services;
    },
  };
}
