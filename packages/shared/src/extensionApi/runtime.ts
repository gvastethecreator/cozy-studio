import { isRecord } from '../types';

// The model runtime of a code extension (ADR 0016 → `ctx.runtime`, Extension API 1.1.0). The
// extension ships `runtime/catalog.json`: one pinned `llama-server` build per platform and the
// GGUF models it may load, each file with its URL, size and SHA-256. Studio downloads only these
// files, only after the user confirms, into the folder the user picked; Studio starts and stops
// the engine. The extension never sees the folder.

export const RUNTIME_PLATFORMS = [
  'win32-x64',
  'win32-arm64',
  'darwin-arm64',
  'darwin-x64',
  'linux-x64',
  'linux-arm64',
] as const;
export type RuntimePlatform = (typeof RUNTIME_PLATFORMS)[number];

export const RUNTIME_ACCELERATORS = ['vulkan', 'metal', 'cuda', 'cpu'] as const;
export type RuntimeAccelerator = (typeof RUNTIME_ACCELERATORS)[number];

export interface RuntimeCatalogFile {
  /** A pinned HTTPS URL: a Hugging Face `resolve/<commit>` path or a GitHub release asset. */
  url: string;
  /** Name on disk, a single path segment. */
  fileName: string;
  size: number;
  sha256: string;
}

export interface RuntimeEngine extends RuntimeCatalogFile {
  id: string;
  /** The llama.cpp release tag (`b13007`); `--version` must report it. */
  build: string;
  accelerator: RuntimeAccelerator;
  archive: 'zip' | 'tar.gz';
  /** Path of `llama-server` inside the archive, with forward slashes. */
  executable: string;
  license: string;
}

export interface RuntimeModel {
  id: string;
  label: string;
  license: string;
  model: RuntimeCatalogFile;
  /** The vision projector the model needs to read images. */
  mmproj: RuntimeCatalogFile;
  /** Measured or estimated memory while loaded, shown before the download. */
  vramMiB?: number;
  ramMiB?: number;
  /**
   * The model the extension suggests first. Once the engine is downloaded, Studio recommends a
   * lighter model instead when this one's `vramMiB` plus 2 GB does not fit the graphics memory.
   */
  recommended?: boolean;
  /** One sentence on what the model is good at, by language (`en` required, `es` optional). */
  summary?: RuntimeModelSummary;
}

export type RuntimeModelSummary = { en: string } & Partial<Record<'es', string>>;
const SUMMARY_LANGUAGES = ['en', 'es'];

export interface RuntimeCatalog {
  schemaVersion: 1;
  /** Builds in order of preference; Studio installs the first one of this platform. */
  engines: Partial<Record<RuntimePlatform, RuntimeEngine[]>>;
  models: RuntimeModel[];
}

/**
 * A catalog URL must name an immutable file on a catalog host: a commit on Hugging Face or a
 * release asset on GitHub. Studio checks every redirect of the download again.
 */
const PINNED_URLS = [
  /^https:\/\/huggingface\.co\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/resolve\/[0-9a-f]{40}\/[A-Za-z0-9_.\-/]+$/,
  /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/releases\/download\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/,
];
const isPinnedUrl = (value: string) =>
  PINNED_URLS.some((pattern) => pattern.test(value)) && !/\/\.\.?(\/|$)/.test(value);

const ID = /^[a-z0-9][a-z0-9.-]{0,63}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** 64 GB: larger than any model this API serves, small enough to catch a typo. */
const MAX_FILE_BYTES = 64 * 1024 ** 3;

function checkFile(value: unknown, label: string, issues: string[]): value is RuntimeCatalogFile {
  if (
    !isRecord(value) ||
    typeof value.url !== 'string' ||
    !isPinnedUrl(value.url) ||
    typeof value.fileName !== 'string' ||
    !FILE_NAME.test(value.fileName) ||
    !Number.isSafeInteger(value.size) ||
    (value.size as number) <= 0 ||
    (value.size as number) > MAX_FILE_BYTES ||
    typeof value.sha256 !== 'string' ||
    !SHA256.test(value.sha256)
  ) {
    issues.push(`${label} needs a pinned https url, a fileName, a size and a sha256`);
    return false;
  }
  return true;
}

export type RuntimeCatalogParseResult =
  | { ok: true; catalog: RuntimeCatalog }
  | { ok: false; issues: string[] };

/** Validates an extension's `runtime/catalog.json`. Studio refuses the runtime when it fails. */
export function parseRuntimeCatalog(value: unknown): RuntimeCatalogParseResult {
  const issues: string[] = [];
  if (!isRecord(value)) return { ok: false, issues: ['the runtime catalog must be an object'] };
  if (value.schemaVersion !== 1) issues.push('unsupported runtime catalog schemaVersion');
  if (!isRecord(value.engines)) issues.push('engines must map platforms to builds');
  else
    for (const [platform, builds] of Object.entries(value.engines)) {
      if (!(RUNTIME_PLATFORMS as readonly string[]).includes(platform)) {
        issues.push(`engines.${platform} is not a known platform`);
        continue;
      }
      if (!Array.isArray(builds) || builds.length === 0) {
        issues.push(`engines.${platform} must list at least one build`);
        continue;
      }
      builds.forEach((engine: unknown, index) => {
        const label = `engines.${platform}[${index}]`;
        if (!checkFile(engine, label, issues)) return;
        const entry = engine as unknown as Record<string, unknown>;
        if (typeof entry.id !== 'string' || !ID.test(entry.id))
          issues.push(`${label}.id is invalid`);
        if (typeof entry.build !== 'string' || !/^b\d+$/.test(entry.build))
          issues.push(`${label}.build must look like b13007`);
        if (!RUNTIME_ACCELERATORS.includes(entry.accelerator as RuntimeAccelerator))
          issues.push(`${label}.accelerator must be one of ${RUNTIME_ACCELERATORS.join(', ')}`);
        if (entry.archive !== 'zip' && entry.archive !== 'tar.gz')
          issues.push(`${label}.archive must be zip or tar.gz`);
        if (
          typeof entry.executable !== 'string' ||
          !/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(entry.executable) ||
          entry.executable.split('/').some((part) => part === '..' || part === '.')
        )
          issues.push(`${label}.executable must be a relative path inside the archive`);
        if (typeof entry.license !== 'string' || !entry.license)
          issues.push(`${label}.license is required`);
      });
    }
  const modelIds = new Set<string>();
  if (!Array.isArray(value.models) || value.models.length === 0)
    issues.push('models must list at least one model');
  else
    value.models.forEach((model: unknown, index) => {
      const label = `models[${index}]`;
      if (!isRecord(model)) {
        issues.push(`${label} must be an object`);
        return;
      }
      if (typeof model.id !== 'string' || !ID.test(model.id)) issues.push(`${label}.id is invalid`);
      else if (modelIds.has(model.id)) issues.push(`${label}.id is a duplicate`);
      else modelIds.add(model.id);
      if (typeof model.label !== 'string' || !model.label.trim())
        issues.push(`${label}.label is required`);
      if (typeof model.license !== 'string' || !model.license)
        issues.push(`${label}.license is required`);
      checkFile(model.model, `${label}.model`, issues);
      checkFile(model.mmproj, `${label}.mmproj`, issues);
      for (const key of ['vramMiB', 'ramMiB'] as const)
        if (
          model[key] !== undefined &&
          !(Number.isInteger(model[key]) && (model[key] as number) > 0)
        )
          issues.push(`${label}.${key} must be a positive integer`);
      if (model.recommended !== undefined && typeof model.recommended !== 'boolean')
        issues.push(`${label}.recommended must be a boolean`);
      if (
        model.summary !== undefined &&
        !(
          isRecord(model.summary) &&
          typeof model.summary.en === 'string' &&
          Object.entries(model.summary).every(
            ([language, text]) =>
              SUMMARY_LANGUAGES.includes(language) &&
              typeof text === 'string' &&
              text.trim().length > 0 &&
              text.length <= 200,
          )
        )
      )
        issues.push(`${label}.summary needs an en text and optional es text, 200 characters each`);
      if (
        isRecord(model.model) &&
        isRecord(model.mmproj) &&
        model.model.fileName === model.mmproj.fileName
      )
        issues.push(`${label} needs different file names for the model and its projector`);
    });
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, catalog: value as unknown as RuntimeCatalog };
}

export const modelBytes = (model: RuntimeModel) => model.model.size + model.mmproj.size;

/* ---------- Status: what Settings, agents and the extension see ---------- */

export type ExtensionRuntimeProcessState =
  | 'stopped'
  /** A ComfyUI job holds the GPU; the engine starts when it finishes. */
  | 'waiting_gpu'
  | 'loading'
  | 'ready'
  | 'failed';

export interface ExtensionRuntimeModelStatus {
  id: string;
  label: string;
  license: string;
  bytes: number;
  vramMiB: number | null;
  ramMiB: number | null;
  recommended: boolean;
  installed: boolean;
  summary: RuntimeModelSummary | null;
}

export interface ExtensionRuntimeEngineStatus {
  id: string;
  build: string;
  accelerator: RuntimeAccelerator;
  license: string;
  bytes: number;
  installed: boolean;
  /** Graphics memory of the largest device the installed engine lists, in MiB; null before the download or without one. */
  gpuMiB: number | null;
}

export interface ExtensionRuntimeJob {
  action: 'download';
  modelId: string;
  state: 'running' | 'done' | 'failed' | 'cancelled';
  /**
   * `checking`: hashing the part of a file an earlier download left; `downloading`; `unpacking`:
   * extracting the engine and checking its version.
   */
  phase: 'checking' | 'downloading' | 'unpacking';
  /** The file being fetched or checked. */
  fileName: string | null;
  bytesDone: number;
  totalBytes: number;
  /** Recent transfer speed while downloading, 0 otherwise. */
  bytesPerSecond: number;
  /** A code from `EXTENSION_RUNTIME_ERROR_CODES` when the job failed. */
  error: ExtensionRuntimeErrorCode | null;
  startedAt: string;
  finishedAt: string | null;
}

/** An agent asked for a download or a removal; nothing happens until the user confirms it. */
export interface ExtensionRuntimeRequest {
  id: string;
  action: 'download' | 'remove';
  modelId: string;
  /** For a download: the folder the agent suggests, or null to keep the current one. */
  folder: string | null;
  bytes: number;
  note: string | null;
  requestedAt: string;
}

export interface ExtensionRuntimeFolder {
  path: string;
  isDefault: boolean;
  freeBytes: number | null;
}

export interface ExtensionRuntimeStatus {
  extensionId: string;
  platform: string;
  /** False when the catalog has no engine for this platform: the rest of the extension still works. */
  available: boolean;
  engine: ExtensionRuntimeEngineStatus | null;
  models: ExtensionRuntimeModelStatus[];
  folder: ExtensionRuntimeFolder;
  job: ExtensionRuntimeJob | null;
  process: {
    state: ExtensionRuntimeProcessState;
    modelId: string | null;
    error: ExtensionRuntimeErrorCode | null;
  };
  request: ExtensionRuntimeRequest | null;
}

/** A folder Studio offers for the model files, with the free space of its drive. */
export interface ExtensionRuntimeFolderOption {
  path: string;
  /** The drive or volume (`D:`, `/Volumes/Data`, `Home`). */
  label: string;
  freeBytes: number | null;
  totalBytes: number | null;
  isDefault: boolean;
  current: boolean;
  /** Free space covers `neededBytes` plus a 2 GB margin. */
  fits: boolean;
}

export interface ExtensionRuntimeFolderOptions {
  /** Bytes the recommended model, or the one asked for, still needs. */
  neededBytes: number;
  options: ExtensionRuntimeFolderOption[];
}

/** What `ctx.runtime.status()` returns to the extension: no paths, no requests. */
export interface ExtensionRuntimeSummary {
  available: boolean;
  models: { id: string; label: string; installed: boolean; recommended: boolean }[];
  engineInstalled: boolean;
  process: ExtensionRuntimeStatus['process'];
}

/** How the extension reaches its engine after `ctx.runtime.start()`. Valid until the next stop. */
export interface ExtensionRuntimeConnection {
  /** `http://127.0.0.1:<port>`; OpenAI-compatible routes under `/v1`. */
  baseUrl: string;
  /** Bearer token for that engine start. */
  apiKey: string;
  modelId: string;
}

export const EXTENSION_RUNTIME_ERROR_CODES = [
  'runtime_unavailable',
  'unknown_model',
  'not_installed',
  'busy',
  'folder_invalid',
  'folder_in_library',
  'folder_not_writable',
  'folder_has_files',
  'disk_full',
  'host_not_allowed',
  'http_error',
  'network',
  'mismatch',
  'archive_unsafe',
  'archive_failed',
  'engine_version',
  'cancelled',
  'gpu_busy',
  'start_failed',
  'crashed',
  'request_not_found',
] as const;
export type ExtensionRuntimeErrorCode = (typeof EXTENSION_RUNTIME_ERROR_CODES)[number];
