import type { CodeExtensionPermission } from './manifest';
import type { GenerationTaskKind } from '../generationContracts';
import type { ExtensionProviderInput, ExtensionProviderResult } from './providers';

export interface ExtensionRunScope {
  recipeId: string;
  workspaceId: string;
  runId: string;
}
export interface ExtensionRunJob extends ExtensionRunScope {
  id: string;
  attempt: number;
  error?: string | null;
  status: import('../types').JobStatus;
  providerId: string | null;
  catalogId: string | null;
  /** API 1.14.0. Optional item and handoff ids from the validated run parameters. */
  runItemId?: string;
  dispatchId?: string;
  correctionMode?: boolean;
}
export interface ExtensionRunDispatch extends ExtensionRunScope {
  task: GenerationTaskKind;
  params: Record<string, unknown>;
  providerId: string | null;
}

// The control channel between Studio and an extension's child process (ADR 0016 → Isolation).
// HTTP routes travel over the child's loopback server; lifecycle, tools, events and `ctx` calls
// travel over Bun IPC with `serialization: "advanced"`, so `Uint8Array` values need no base64.

/** `ctx` methods the child may ask Studio to run, each with the permission it needs. */
export const EXTENSION_CTX_METHODS = {
  'credentials.status': 'credentials.broker',
  'credentials.fetch': 'credentials.broker',
  'settings.get': null,
  'settings.set': null,
  'images.process': 'images.process',
  'jobs.list': 'workflows.runs',
  'jobs.submit': 'jobs.submit',
  'analysis.requestText': 'analysis.run',
  'analysis.list': 'analysis.run',
  'analysis.run': 'analysis.run',
  'analysis.cancel': 'analysis.run',
  'outputs.capture': 'outputs.capture',
  'catalog.workspaces': 'catalog.read',
  'storage.searchStore': 'storage',
  'runtime.file': 'runtime',
  'catalog.indexPage': 'catalog.read',
  'catalog.rgb': 'catalog.read',
  'catalog.page': 'catalog.read',
  'catalog.source': 'catalog.read',
  'catalog.image': 'catalog.read',
  'catalog.imageBytes': 'catalog.read',
  'catalog.tags': 'catalog.read',
  'catalog.collections': 'catalog.read',
  'catalog.contactSheet': 'catalog.read',
  'catalog.organize': 'catalog.organize',
  'catalog.undo': 'catalog.organize',
  'catalog.checkUndo': 'catalog.organize',
  'events.emit': null,
  'runtime.status': 'runtime',
  'runtime.start': 'runtime',
  'runtime.stop': 'runtime',
  'wildcards.search': 'wildcards.read',
  'wildcards.get': 'wildcards.read',
  'wildcards.resolve': 'wildcards.read',
  'helpers.match': 'helpers.read',
  'helpers.get': 'helpers.read',
  'helpers.context': 'helpers.read',
  'comfy.installs': 'comfy.launch',
  'comfy.start': 'comfy.launch',
  'comfy.openDesktop': 'comfy.launch',
  'comfy.status': 'comfy.launch',
  'comfy.stop': 'comfy.launch',
} as const satisfies Record<string, CodeExtensionPermission | null>;
export type ExtensionCtxMethod = keyof typeof EXTENSION_CTX_METHODS;

export const EXTENSION_PROVIDER_IMAGE_BYTES = 16 * 1024 * 1024;

/** Studio event families a child may subscribe to, with the permission each needs. */
export const EXTENSION_EVENT_SUBSCRIPTIONS = {
  'job.*': 'jobs.read',
  'catalog.*': 'catalog.read',
} as const satisfies Record<string, CodeExtensionPermission>;
export type ExtensionEventSubscription = keyof typeof EXTENSION_EVENT_SUBSCRIPTIONS;

/** Error codes the host and the proxy answer with. */
export type ExtensionErrorCode =
  | 'extension_not_found'
  | 'extension_disabled'
  | 'extension_blocked'
  | 'extension_unavailable'
  | 'extension_failed'
  | 'permission_denied'
  | 'invalid_arguments'
  /** Another enabled extension already declares the same `mcpToolPrefix`. */
  | 'tool_prefix_in_use'
  /** Another enabled extension already owns one of the same workflow recipe ids (API 1.3.0). */
  | 'workflow_in_use'
  /** The workflow's extension is not installed, turned off or blocked (API 1.3.0). */
  | 'workflow_unavailable'
  /** A workflow answered a spec that Studio refuses; no job was created (API 1.3.0). */
  | 'workflow_spec_invalid'
  | 'deadline_exceeded'
  | 'tool_failed'
  /** No wildcard list or helper has that id (API 1.5.0). */
  | 'not_found'
  /** The user turned that helper off in Settings → Wildcards & helpers (API 1.5.0). */
  | 'helper_disabled';

export interface ExtensionError {
  code: ExtensionErrorCode;
  message: string;
  /**
   * A failed tool's own error code (`plan_stale`) and HTTP status, when its handler threw an
   * error with a lowercase `code` and a `status` of 400, 404, 408, 409 or 413.
   */
  reason?: string;
  status?: 400 | 404 | 408 | 409 | 413;
  details?: Record<string, unknown>;
}

export interface StudioEventForExtension {
  type: string;
  payload: unknown;
  createdAt: string;
}

/** API 1.41.0. The extension owns the plan, saved state and dispatch dependencies. */
export interface RunSelection {
  providerId: string;
  model: string;
  referenceIds: string[];
  tags: string[];
  collection: string | null;
}
export interface RunOperation {
  workspaceId: string;
  action:
    | 'list'
    | 'plan'
    | 'start'
    | 'status'
    | 'attach'
    | 'cancel'
    | 'export'
    | 'continue'
    | 'retry';
  runId?: string;
  stepId?: string;
  imageId?: string;
  prompt?: string;
  settings?: Record<string, unknown>;
  selection?: RunSelection;
  allowReduced?: boolean;
  format?: string;
}
export interface RunStep {
  id: string;
  dependsOn: string[];
  images: number;
  state: 'pending' | 'running' | 'failed' | 'done' | 'review';
  catalogId?: string | null;
  error?: string;
  jobIds?: string[];
}
export interface RunSnapshot {
  runs?: { runId: string; updatedAt: string; status: string }[];
  runId?: string;
  selection?: RunSelection;
  steps: RunStep[];
  viewRequired?: string;
  paused?: boolean;
  resultId?: string;
  output?: { file: string; jobId: string };
  handoff?: {
    prompt: string;
    params: Record<string, unknown>;
    referenceImageIds: string[];
    aspectRatio: string;
    imageSize?: string;
    outputBackground?: string;
  };
}

export type ExtensionRunCall =
  | { method: 'operate'; input: RunOperation }
  | { method: 'validateDispatch'; input: ExtensionRunDispatch }
  | { method: 'onJobsAccepted'; input: ExtensionRunJob[] }
  | { method: 'onJobSettled'; input: ExtensionRunJob };

export type HostToChildMessage =
  | { type: 'provider.execute'; callId: string; providerId: string; input: ExtensionProviderInput }
  | { type: 'provider.cancel'; callId: string }
  | { type: 'run'; callId: string; recipeId: string; call: ExtensionRunCall }
  | { type: 'tool'; callId: string; name: string; args: unknown; action?: string }
  /** API 1.3.0: runs `workflows[recipeId].buildSpec(input)`; the child answers with `tool-result`. */
  | { type: 'workflow'; callId: string; recipeId: string; input: unknown }
  /** API 1.6.0: runs `comfyLauncher.start(input)`; the child answers with `tool-result`. */
  | { type: 'launcher'; callId: string; input: { installId?: string } }
  | { type: 'ctx-result'; callId: string; ok: true; value: unknown }
  | { type: 'ctx-result'; callId: string; ok: false; error: ExtensionError }
  | { type: 'event'; event: StudioEventForExtension }
  | { type: 'stop' };

export type ChildToHostMessage =
  | { type: 'provider.result'; callId: string; result: ExtensionProviderResult | null }
  /** The child's loopback HTTP server listens; Studio proxies `/api/ext/<id>/*` to this port. */
  | { type: 'ready'; port: number }
  | { type: 'tool-result'; callId: string; ok: true; value: unknown }
  | { type: 'tool-result'; callId: string; ok: false; error: ExtensionError }
  | { type: 'ctx'; callId: string; exportId?: string; method: ExtensionCtxMethod; args: unknown[] }
  | { type: 'subscribe'; pattern: ExtensionEventSubscription }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string }
  | { type: 'fatal'; message: string };

/**
 * Environment Studio gives the child. The child starts with only these and a few OS variables
 * (PATH, temp folders); no Provider Secret, sign-in token or `.env.local` value reaches it.
 */
export const EXTENSION_CHILD_ENV = {
  id: 'COZY_EXT_ID',
  root: 'COZY_EXT_ROOT',
  entry: 'COZY_EXT_ENTRY',
  token: 'COZY_EXT_TOKEN',
  dataDir: 'COZY_EXT_DATA_DIR',
  permissions: 'COZY_EXT_PERMISSIONS',
  apiVersion: 'COZY_EXT_API_VERSION',
  version: 'COZY_EXT_VERSION',
} as const;

/** Header that carries the per-start bearer token on proxied requests. */
export const EXTENSION_TOKEN_HEADER = 'authorization' as const;
/** Header that tells the child the public path its routes are served under. */
export const EXTENSION_BASE_HEADER = 'x-cozy-extension-base' as const;
