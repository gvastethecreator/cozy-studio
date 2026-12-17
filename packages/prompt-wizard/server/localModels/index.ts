// The local model manager (plan 6.2, ADR 0006): closed catalog, hardware check, safe downloads,
// "use files I already have", the engine install and the `llama-server` lifecycle. It lives in the
// Wizard's lazily loaded server, so a turned-off module loads none of it.
//
// Downloads start only from the manager's screen (`POST /local-models/downloads`), never from MCP,
// an analysis or startup. Analysis reaches the engine only through `ensureEngine()`.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { link, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveLibraryDirectory } from '../local/paths';
import {
  catalogFileUrl,
  entryBytes,
  findCatalogEntry,
  findLocalModel,
  LOCAL_CATALOG,
  LOCAL_ENGINE,
  LOCAL_MODELS,
  type CatalogFile,
  type CatalogFileRole,
  type LocalCatalogEntry,
  type LocalCatalogEntryId,
  type LocalEngineId,
  type LocalModelEntry,
  type LocalModelId,
} from './catalog';
import {
  checkEngineVersion,
  DownloadError,
  downloadVerifiedFile,
  extractArchive,
  partialPath,
  verifyExistingFile,
} from './download';
import {
  DISK_MARGIN_BYTES,
  readGpu,
  readHardware,
  recommendModel,
  runCommand,
  type CommandRunner,
  type EngineMode,
  type HardwareReport,
  type Recommendation,
} from './hardware';
import {
  EngineRuntime,
  LocalEngineError,
  type EngineRuntimeDeps,
  type EngineRuntimeStatus,
  type GpuWaitReason,
  type LocalEngineErrorCode,
} from './runtime';

export { LocalEngineError, type LocalEngineErrorCode, type GpuWaitReason };
export type { EngineMode, HardwareReport, Recommendation, LocalModelId, LocalCatalogEntryId };
export { LOCAL_CATALOG, LOCAL_MODELS, LOCAL_ENGINE };

// ---------------------------------------------------------------------------------------------
// Public types (the interface 6B and 6C use)
// ---------------------------------------------------------------------------------------------

/**
 * What the local provider shows (6B): `unavailable` (this computer cannot run it), `no_engine`,
 * `no_model`, `stopped` (installed, not loaded), `waiting_gpu`, `loading`, `ready` (using the GPU),
 * `sleeping` (idle, memory released) and `failed` (did not start or stopped unexpectedly).
 */
export type LocalEngineState =
  | 'unavailable'
  | 'no_engine'
  | 'no_model'
  | EngineRuntimeStatus['state'];

export interface LocalEngineStatus {
  state: LocalEngineState;
  /** The model that runs, or that `ensureEngine()` would load. */
  modelId?: LocalModelId;
  mode?: EngineMode;
  waitReason?: GpuWaitReason;
  error?: LocalEngineErrorCode;
  /** Private RAM of the running process, when it can be read. */
  processRamBytes?: number;
}

export interface EnsureEngineOptions {
  /** The analysis signal; it also bounds the GPU wait and the load. */
  signal?: AbortSignal;
  /** "Analyze without waiting": experts on the CPU (4–8 min per report) instead of waiting. */
  withoutWaiting?: boolean;
  /** `waiting_gpu`, `loading` and `ready` as they happen, for the analysis progress. */
  onState?: (status: LocalEngineStatus) => void;
}

/** How the OpenAI-compatible client (6B) reaches the engine. */
export interface LocalEngineHandle {
  /** `http://127.0.0.1:<port>`; the client posts to `${baseUrl}/v1/chat/completions`. */
  baseUrl: string;
  /** Send as `Authorization: Bearer <apiKey>`. New on every start; never log it. */
  apiKey: string;
  modelId: LocalModelId;
  mode: EngineMode;
  /** Call once when the request ends (success or failure); the idle clock starts again. */
  done(): void;
}

export interface LocalModelFileStatus {
  role: CatalogFileRole;
  fileName: string;
  size: number;
  present: boolean;
  /** Registered where it already was, outside the models folder; removing it only unregisters. */
  external: boolean;
}

export interface LocalCatalogEntryStatus {
  id: LocalCatalogEntryId;
  kind: 'model' | 'engine';
  label: string;
  license: string;
  totalBytes: number;
  installed: boolean;
  files: LocalModelFileStatus[];
  /** Bytes inside the models folder that removing this entry frees. */
  folderBytes: number;
  /** Bytes of `.part` files left by a cancelled or broken download. */
  partialBytes: number;
  /** The engine's `--version` line once installed. */
  version?: string;
}

export type LocalModelsJobPhase =
  | 'checking'
  | 'downloading'
  | 'installing'
  | 'ready'
  | 'error'
  | 'cancelled';

export interface LocalModelsJob {
  /** `download`: a catalog entry. `register`: check a folder of files the user already has. */
  kind: 'download' | 'register';
  entryId?: LocalCatalogEntryId;
  folder?: string;
  phase: LocalModelsJobPhase;
  fileName?: string;
  fileIndex: number;
  fileCount: number;
  /** Bytes of the current file. */
  bytesDone: number;
  totalBytes: number;
  bytesPerSecond: number;
  error?: { code: string; message: string };
  /** `register` result: the files that matched the catalog and the ones that did not. */
  registered?: string[];
  rejected?: string[];
}

export interface LocalModelsSettings {
  folder: string;
  /** True while the folder is the default `<data dir>/models`. */
  folderIsDefault: boolean;
  idleMinutes: number;
  /** The model `ensureEngine()` loads; null picks the first installed one. */
  modelId: LocalModelId | null;
}

export interface LocalModelsStatus {
  schemaVersion: 1;
  settings: LocalModelsSettings;
  hardware: HardwareReport;
  recommendation: Recommendation;
  entries: LocalCatalogEntryStatus[];
  /** The running job, or the last one until the next starts. */
  job: LocalModelsJob | null;
  engine: LocalEngineStatus;
}

/** Server-sent events on `GET /local-models/events`. `changed`: read `GET /local-models` again. */
export type LocalModelsEvent =
  | { type: 'job'; job: LocalModelsJob }
  | { type: 'engine'; engine: LocalEngineStatus }
  | { type: 'changed' };

export type LocalModelsErrorCode =
  | 'invalid_request'
  | 'job_running'
  | 'unsupported'
  | 'disk_full'
  | 'folder_invalid'
  | 'folder_protected'
  | 'not_found'
  | 'not_installed';

const ERROR_TEXT: Record<LocalModelsErrorCode, string> = {
  invalid_request: 'The request is malformed.',
  job_running: 'Another download or check is running.',
  unsupported: 'This computer cannot run this entry.',
  disk_full: 'There is not enough free space in the models folder.',
  folder_invalid: 'The folder must be a local, writable absolute path.',
  folder_protected: 'The models folder cannot be inside the Cozy Library.',
  not_found: 'The catalog has no such entry.',
  not_installed: 'The entry is not installed.',
};

export class LocalModelsError extends Error {
  constructor(
    readonly code: LocalModelsErrorCode,
    readonly status: 400 | 404 | 409 = 400,
  ) {
    super(ERROR_TEXT[code]);
    this.name = 'LocalModelsError';
  }
}

export interface LocalModelManager {
  /** Starts or wakes `llama-server` for the chosen model and says how to reach it. */
  ensureEngine(options?: EnsureEngineOptions): Promise<LocalEngineHandle>;
  /** Cheap and synchronous, for provider detection. */
  engineStatus(): LocalEngineStatus;
  status(): Promise<LocalModelsStatus>;
  updateSettings(patch: unknown): Promise<LocalModelsSettings>;
  /** Only the manager's screen calls this, after the user clicks Download. */
  startDownload(entryId: unknown): LocalModelsJob;
  /** Checks a folder of GGUF files or the engine zips and registers what matches, without copying. */
  startRegister(folder: unknown): LocalModelsJob;
  /** Cancels the running job; a download keeps its `.part` to resume. */
  cancelJob(): void;
  deletePartial(entryId: unknown): Promise<void>;
  remove(entryId: unknown): Promise<void>;
  /** "Release GPU": stops the engine. The next analysis starts it again. */
  releaseGpu(): Promise<void>;
  subscribe(listener: (event: LocalModelsEvent) => void): () => void;
  close(): Promise<void>;
}

export interface LocalModelManagerOptions {
  /** The Wizard's data folder; `PROMPT_WIZARD_DATA_DIR` or the per-user one by default. */
  dataDir?: string;
  /** Cozy's Library roots; the models folder may not be inside one. */
  protectedRoots?: () => string[];
  /** Running Cozy jobs that use the local GPU (ComfyUI), read only. */
  cozyGpuJobs?: () => number;
  log?: (level: 'info' | 'warn', message: string) => void;
  /** Test seams. */
  runCommand?: CommandRunner;
  fetchImpl?: typeof fetch;
  isAllowedUrl?: (url: URL, redirect: boolean) => boolean;
  spawnProcess?: EngineRuntimeDeps['spawnProcess'];
  readCommandLine?: EngineRuntimeDeps['readCommandLine'];
  pollMs?: number;
}

// ---------------------------------------------------------------------------------------------
// Stored state
// ---------------------------------------------------------------------------------------------

const SETTINGS_FILE = 'local-models.json';
const REGISTRY_FILE = 'installed.json';
const DEFAULT_IDLE_MINUTES = 10;
const MAX_IDLE_MINUTES = 240;

interface StoredSettings {
  schemaVersion: 1;
  folder?: string;
  idleMinutes?: number;
  modelId?: LocalModelId;
}

interface RegistryFile {
  sha256: string;
  size: number;
  path: string;
  external: boolean;
  verifiedAt: string;
}

interface RegistryEngine {
  id: LocalEngineId;
  build: string;
  dir: string;
  executable: string;
  version: string;
  verifiedAt: string;
}

interface Registry {
  schemaVersion: 1;
  files: RegistryFile[];
  engines: RegistryEngine[];
}

const emptyRegistry = (): Registry => ({ schemaVersion: 1, files: [], engines: [] });

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

async function writeJsonAtomic(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temporary, file);
}

const samePath = (a: string, b: string) =>
  process.platform === 'win32'
    ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
    : path.resolve(a) === path.resolve(b);

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  const inside = relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  return process.platform === 'win32'
    ? inside &&
        path.resolve(child).slice(0, 2).toLowerCase() ===
          path.resolve(parent).slice(0, 2).toLowerCase()
    : inside;
}

function fileHasSize(file: string, size: number): boolean {
  try {
    return statSync(file).size === size;
  } catch {
    return false;
  }
}

/** A local absolute path: no UNC share, no device path, no NUL. */
function localAbsolutePath(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 1024 || value.includes('\0'))
    throw new LocalModelsError('folder_invalid');
  if (!path.isAbsolute(value) || value.startsWith('\\\\') || value.startsWith('//'))
    throw new LocalModelsError('folder_invalid');
  return path.resolve(value);
}

// ---------------------------------------------------------------------------------------------
// The manager
// ---------------------------------------------------------------------------------------------

export function createLocalModelManager(options: LocalModelManagerOptions = {}): LocalModelManager {
  const dataDir = options.dataDir ?? resolveLibraryDirectory();
  const defaultFolder = path.join(dataDir, 'models');
  const run = options.runCommand ?? runCommand;
  const listeners = new Set<(event: LocalModelsEvent) => void>();
  const log = (level: 'info' | 'warn', message: string) => {
    try {
      options.log?.(level, `local models: ${message}`);
    } catch {
      /* Logging never fails the manager. */
    }
  };
  const emit = (event: LocalModelsEvent) => {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        /* One listener never breaks another. */
      }
    }
  };

  let stored = readSettings();
  let registry = readRegistry(folder());
  let job: LocalModelsJob | null = null;
  let jobControl: AbortController | null = null;
  let jobRunning: Promise<void> | null = null;
  let updatingSettings = false;
  let gpuKnown: boolean | null = null;
  let closed = false;

  const runtime = new EngineRuntime({
    stateDir: dataDir,
    readGpu: () => readGpu(run),
    freeRamBytes: () => os.freemem(),
    cozyGpuJobs: () => {
      try {
        return options.cozyGpuJobs?.() ?? 0;
      } catch {
        return 0;
      }
    },
    idleSeconds: () => idleMinutes() * 60,
    onChange: () => emit({ type: 'engine', engine: engineStatus() }),
    log: options.log,
    spawnProcess: options.spawnProcess,
    readCommandLine: options.readCommandLine,
    pollMs: options.pollMs,
  });

  function readSettings(): StoredSettings {
    const value = readJson(path.join(dataDir, SETTINGS_FILE)) as Partial<StoredSettings> | null;
    const settings: StoredSettings = { schemaVersion: 1 };
    if (value && typeof value === 'object') {
      if (typeof value.folder === 'string' && path.isAbsolute(value.folder))
        settings.folder = value.folder;
      if (
        typeof value.idleMinutes === 'number' &&
        Number.isInteger(value.idleMinutes) &&
        value.idleMinutes >= 1 &&
        value.idleMinutes <= MAX_IDLE_MINUTES
      )
        settings.idleMinutes = value.idleMinutes;
      if (findLocalModel(value.modelId)) settings.modelId = value.modelId;
    }
    return settings;
  }

  function folder() {
    return stored.folder ?? defaultFolder;
  }

  function idleMinutes() {
    return stored.idleMinutes ?? DEFAULT_IDLE_MINUTES;
  }

  function readRegistry(dir: string): Registry {
    const value = readJson(path.join(dir, REGISTRY_FILE)) as Partial<Registry> | null;
    if (!value || value.schemaVersion !== 1) return emptyRegistry();
    const files = Array.isArray(value.files)
      ? value.files.filter(
          (file): file is RegistryFile =>
            Boolean(file) &&
            typeof file.sha256 === 'string' &&
            /^[0-9a-f]{64}$/.test(file.sha256) &&
            typeof file.size === 'number' &&
            typeof file.path === 'string' &&
            path.isAbsolute(file.path) &&
            typeof file.external === 'boolean',
        )
      : [];
    const engines = Array.isArray(value.engines)
      ? value.engines.filter(
          (engine): engine is RegistryEngine =>
            Boolean(engine) &&
            engine.id === LOCAL_ENGINE.id &&
            typeof engine.executable === 'string' &&
            typeof engine.dir === 'string' &&
            isInside(engine.executable, dir),
        )
      : [];
    return { schemaVersion: 1, files, engines };
  }

  async function saveRegistry() {
    await writeJsonAtomic(path.join(folder(), REGISTRY_FILE), registry);
  }

  async function saveSettings() {
    await writeJsonAtomic(path.join(dataDir, SETTINGS_FILE), stored);
  }

  function registerFile(file: CatalogFile, location: string, external: boolean) {
    registry.files = registry.files.filter((entry) => !samePath(entry.path, location));
    registry.files.push({
      sha256: file.sha256,
      size: file.size,
      path: location,
      external,
      verifiedAt: new Date().toISOString(),
    });
  }

  /** The registered, present copy of each file of a model, with the split next to the first. */
  function resolveModel(model: LocalModelEntry) {
    const present = (file: CatalogFile) =>
      registry.files.filter(
        (entry) => entry.sha256 === file.sha256 && fileHasSize(entry.path, file.size),
      );
    const role = (name: CatalogFileRole) => model.files.find((file) => file.role === name)!;
    const main = present(role('model'))[0];
    const mmprojCopies = present(role('mmproj'));
    const engramFile = role('engram');
    const engram = main
      ? present(engramFile).find((entry) =>
          samePath(entry.path, path.join(path.dirname(main.path), engramFile.fileName)),
        )
      : undefined;
    const mmproj =
      (main &&
        mmprojCopies.find((entry) =>
          samePath(path.dirname(entry.path), path.dirname(main.path)),
        )) ??
      mmprojCopies[0];
    return {
      main,
      engram,
      mmproj,
      complete: Boolean(main && engram && mmproj),
      byRole: { model: main, engram, mmproj } as Partial<Record<CatalogFileRole, RegistryFile>>,
    };
  }

  function installedEngine(): RegistryEngine | undefined {
    return registry.engines.find(
      (engine) => engine.id === LOCAL_ENGINE.id && existsSync(engine.executable),
    );
  }

  function installedModels(): LocalModelEntry[] {
    return LOCAL_MODELS.filter((model) => resolveModel(model).complete);
  }

  function chosenModel(): LocalModelEntry | undefined {
    const installed = installedModels();
    return installed.find((model) => model.id === stored.modelId) ?? installed[0];
  }

  const platformSupported = () => process.platform === 'win32' && process.arch === 'x64';

  function engineStatus(): LocalEngineStatus {
    const running = runtime.status();
    if (running.state !== 'stopped') return { ...running } as LocalEngineStatus;
    if (!platformSupported() || gpuKnown === false) return { state: 'unavailable' };
    if (!installedEngine()) return { state: 'no_engine' };
    const model = chosenModel();
    if (!model) return { state: 'no_model' };
    return { state: 'stopped', modelId: model.id };
  }

  function missingBytes(model: LocalModelEntry) {
    const resolved = resolveModel(model);
    return model.files.reduce(
      (total, file) => total + (resolved.byRole[file.role] ? 0 : file.size),
      0,
    );
  }

  function partialBytes(entry: LocalCatalogEntry) {
    return entry.files.reduce((total, file) => {
      try {
        return total + statSync(partialPath(downloadTarget(entry, file))).size;
      } catch {
        return total;
      }
    }, 0);
  }

  function downloadTarget(entry: LocalCatalogEntry, file: CatalogFile) {
    return entry.kind === 'engine'
      ? path.join(folder(), 'downloads', file.fileName)
      : path.join(folder(), file.fileName);
  }

  function engineDir() {
    return path.join(folder(), 'engine', LOCAL_ENGINE.build);
  }

  function entryStatus(entry: LocalCatalogEntry): LocalCatalogEntryStatus {
    if (entry.kind === 'engine') {
      const engine = installedEngine();
      return {
        id: entry.id,
        kind: 'engine',
        label: entry.label,
        license: entry.license,
        totalBytes: entryBytes(entry),
        installed: Boolean(engine),
        files: entry.files.map((file) => ({
          role: file.role,
          fileName: file.fileName,
          size: file.size,
          present: Boolean(engine),
          external: false,
        })),
        folderBytes: engine ? directoryBytes(engine.dir) : 0,
        partialBytes: partialBytes(entry),
        ...(engine ? { version: engine.version } : {}),
      };
    }
    const resolved = resolveModel(entry);
    const files = entry.files.map((file) => {
      const record = resolved.byRole[file.role];
      return {
        role: file.role,
        fileName: file.fileName,
        size: file.size,
        present: Boolean(record),
        external: Boolean(record?.external),
      };
    });
    const ownBytes = entry.files.reduce((total, file) => {
      const record = resolved.byRole[file.role];
      return record && !record.external && !sharedWithOtherModel(entry, record)
        ? total + file.size
        : total;
    }, 0);
    return {
      id: entry.id,
      kind: 'model',
      label: entry.label,
      license: entry.license,
      totalBytes: entryBytes(entry),
      installed: resolved.complete,
      files,
      folderBytes: ownBytes,
      partialBytes: partialBytes(entry),
    };
  }

  function sharedWithOtherModel(entry: LocalModelEntry, record: RegistryFile) {
    return LOCAL_MODELS.some((other) => {
      if (other.id === entry.id) return false;
      const resolved = resolveModel(other);
      return (
        resolved.complete &&
        Object.values(resolved.byRole).some((used) => used && samePath(used.path, record.path))
      );
    });
  }

  function directoryBytes(dir: string): number {
    let total = 0;
    try {
      for (const name of readdirSyncSafe(dir)) {
        const full = path.join(dir, name);
        const stats = statSync(full);
        total += stats.isDirectory() ? directoryBytes(full) : stats.size;
      }
    } catch {
      /* A folder that cannot be read counts as empty. */
    }
    return total;
  }

  async function processRam(pid: number | undefined): Promise<number | undefined> {
    if (!pid || process.platform !== 'win32') return undefined;
    const tasklist = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tasklist.exe');
    const { stdout, code } = await run(
      tasklist,
      ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
      5_000,
    );
    if (code !== 0) return undefined;
    const memory = stdout.trim().split('","').at(-1)?.replace(/\D/g, '');
    return memory ? Number(memory) * 1024 : undefined;
  }

  async function status(): Promise<LocalModelsStatus> {
    const hardware = await readHardware(folder(), run);
    gpuKnown = Boolean(hardware.gpu);
    const engine = engineStatus();
    const running = runtime.status();
    const ram = running.pid ? await processRam(running.pid).catch(() => undefined) : undefined;
    return {
      schemaVersion: 1,
      settings: currentSettings(),
      hardware,
      recommendation: recommendModel(hardware, missingBytes),
      entries: LOCAL_CATALOG.map(entryStatus),
      job: job ? { ...job } : null,
      engine: ram ? { ...engine, processRamBytes: ram } : engine,
    };
  }

  function currentSettings(): LocalModelsSettings {
    return {
      folder: folder(),
      folderIsDefault: !stored.folder,
      idleMinutes: idleMinutes(),
      modelId: stored.modelId ?? null,
    };
  }

  async function checkFolder(candidate: string) {
    for (const root of options.protectedRoots?.() ?? []) {
      if (root && (isInside(candidate, root) || isInside(root, candidate)))
        throw new LocalModelsError('folder_protected');
    }
    try {
      await mkdir(candidate, { recursive: true });
      const probe = path.join(candidate, `.write-check-${process.pid}-${Date.now()}`);
      await writeFile(probe, '');
      await rm(probe, { force: true });
    } catch {
      throw new LocalModelsError('folder_invalid');
    }
  }

  async function updateSettings(patch: unknown): Promise<LocalModelsSettings> {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch))
      throw new LocalModelsError('invalid_request');
    const input = patch as Record<string, unknown>;
    if (Object.keys(input).some((key) => !['folder', 'idleMinutes', 'modelId'].includes(key)))
      throw new LocalModelsError('invalid_request');
    const next: StoredSettings = { ...stored };
    if ('folder' in input) {
      if (jobRunning || updatingSettings) throw new LocalModelsError('job_running', 409);
      if (input.folder === null) delete next.folder;
      else {
        const candidate = localAbsolutePath(input.folder);
        updatingSettings = true;
        try {
          await checkFolder(candidate);
        } finally {
          updatingSettings = false;
        }
        if (jobRunning) throw new LocalModelsError('job_running', 409);
        if (samePath(candidate, defaultFolder)) delete next.folder;
        else next.folder = candidate;
      }
    }
    if ('idleMinutes' in input) {
      const value = input.idleMinutes;
      if (
        typeof value !== 'number' ||
        !Number.isInteger(value) ||
        value < 1 ||
        value > MAX_IDLE_MINUTES
      )
        throw new LocalModelsError('invalid_request');
      next.idleMinutes = value;
    }
    if ('modelId' in input) {
      if (input.modelId === null) delete next.modelId;
      else if (findLocalModel(input.modelId)) next.modelId = input.modelId as LocalModelId;
      else throw new LocalModelsError('not_found', 404);
    }
    const folderChanged = (next.folder ?? defaultFolder) !== folder();
    const modelChanged = next.modelId !== stored.modelId;
    stored = next;
    await saveSettings();
    if (folderChanged) registry = readRegistry(folder());
    // One model at a time: a new choice stops the one that runs; the next analysis loads it.
    if (folderChanged || modelChanged) await runtime.stop();
    emit({ type: 'changed' });
    return currentSettings();
  }

  // --- Jobs ----------------------------------------------------------------------------------

  function beginJob(initial: LocalModelsJob, work: (signal: AbortSignal) => Promise<void>) {
    if (closed) throw new LocalModelsError('invalid_request');
    if (jobRunning || updatingSettings) throw new LocalModelsError('job_running', 409);
    const control = new AbortController();
    jobControl = control;
    job = initial;
    emit({ type: 'job', job: { ...job } });
    jobRunning = (async () => {
      try {
        await work(control.signal);
        updateJob({ phase: 'ready', bytesPerSecond: 0 });
      } catch (error) {
        if (
          control.signal.aborted ||
          (error instanceof DownloadError && error.code === 'cancelled')
        ) {
          updateJob({ phase: 'cancelled', bytesPerSecond: 0 });
        } else {
          const code =
            error instanceof DownloadError || error instanceof LocalModelsError
              ? error.code
              : 'failed';
          const message =
            error instanceof DownloadError || error instanceof LocalModelsError
              ? error.message
              : 'The job failed.';
          log('warn', `${initial.kind} ${initial.entryId ?? ''} stopped (${code})`);
          updateJob({ phase: 'error', bytesPerSecond: 0, error: { code, message } });
        }
      } finally {
        jobControl = null;
        jobRunning = null;
        emit({ type: 'changed' });
      }
    })();
    return { ...job };
  }

  let speedMark = { at: 0, bytes: 0 };
  function updateJob(patch: Partial<LocalModelsJob>) {
    if (!job) return;
    job = { ...job, ...patch };
    emit({ type: 'job', job: { ...job } });
  }

  function progressReporter(fileIndex: number, file: CatalogFile) {
    speedMark = { at: Date.now(), bytes: 0 };
    updateJob({
      fileName: file.fileName,
      fileIndex,
      bytesDone: 0,
      totalBytes: file.size,
      bytesPerSecond: 0,
    });
    return (progress: {
      phase: 'checking' | 'downloading';
      bytesDone: number;
      totalBytes: number;
    }) => {
      const now = Date.now();
      let speed = job?.bytesPerSecond ?? 0;
      if (now - speedMark.at >= 1000) {
        speed = Math.max(
          0,
          Math.round(((progress.bytesDone - speedMark.bytes) * 1000) / (now - speedMark.at)),
        );
        speedMark = { at: now, bytes: progress.bytesDone };
      }
      updateJob({
        phase: progress.phase,
        bytesDone: progress.bytesDone,
        totalBytes: progress.totalBytes,
        bytesPerSecond: speed,
      });
    };
  }

  async function requireSupported() {
    const hardware = await readHardware(folder(), run);
    gpuKnown = Boolean(hardware.gpu);
    if (!hardware.platformSupported || !hardware.gpu)
      throw new LocalModelsError('unsupported', 409);
    return hardware;
  }

  function startDownload(entryId: unknown): LocalModelsJob {
    const entry = findCatalogEntry(entryId);
    if (!entry) throw new LocalModelsError('not_found', 404);
    return beginJob(
      {
        kind: 'download',
        entryId: entry.id,
        phase: 'checking',
        fileIndex: 0,
        fileCount: entry.files.length,
        bytesDone: 0,
        totalBytes: 0,
        bytesPerSecond: 0,
      },
      (signal) => (entry.kind === 'engine' ? downloadEngine(signal) : downloadModel(entry, signal)),
    );
  }

  async function downloadModel(model: LocalModelEntry, signal: AbortSignal) {
    const hardware = await requireSupported();
    const missing = missingBytes(model);
    const partial = partialBytes(model);
    if (
      missing > 0 &&
      (hardware.diskFreeBytes === null ||
        hardware.diskFreeBytes + partial < missing + DISK_MARGIN_BYTES)
    )
      throw new LocalModelsError('disk_full', 409);
    await mkdir(folder(), { recursive: true });
    // Smallest first: the projector finishes in minutes and shows progress early.
    const ordered = [...model.files].sort((a, b) => a.size - b.size);
    for (const [index, file] of ordered.entries()) {
      signal.throwIfAborted();
      const report = progressReporter(index, file);
      const resolved = resolveModel(model);
      if (resolved.byRole[file.role]) continue;
      const target = downloadTarget(model, file);
      // The engram is the same file in every quantization: hard-link a verified copy if one is
      // on this drive, so it is stored once.
      const copy = registry.files.find(
        (entry) => entry.sha256 === file.sha256 && fileHasSize(entry.path, file.size),
      );
      if (copy && file.role === 'engram' && !existsSync(target)) {
        try {
          await link(copy.path, target);
          registerFile(file, target, false);
          await saveRegistry();
          continue;
        } catch {
          /* Another drive: download it below. */
        }
      }
      if (fileHasSize(target, file.size)) {
        // Left by an earlier run but not registered: check it before using it.
        if (
          await verifyExistingFile(target, file, {
            signal,
            onBytes: (bytes) =>
              report({ phase: 'checking', bytesDone: bytes, totalBytes: file.size }),
          })
        ) {
          registerFile(file, target, false);
          await saveRegistry();
          continue;
        }
      }
      await downloadVerifiedFile({
        url: catalogFileUrl(model, file),
        target,
        size: file.size,
        sha256: file.sha256,
        signal,
        onProgress: report,
        fetchImpl: options.fetchImpl,
        isAllowedUrl: options.isAllowedUrl,
      });
      registerFile(file, target, false);
      await saveRegistry();
    }
    log('info', `${model.id} installed in ${folder()}`);
  }

  async function downloadEngine(signal: AbortSignal) {
    const hardware = await requireSupported();
    const partial = partialBytes(LOCAL_ENGINE);
    if (
      hardware.diskFreeBytes === null ||
      hardware.diskFreeBytes + partial < entryBytes(LOCAL_ENGINE) * 2 + DISK_MARGIN_BYTES
    )
      throw new LocalModelsError('disk_full', 409);
    const archives: string[] = [];
    for (const [index, file] of LOCAL_ENGINE.files.entries()) {
      signal.throwIfAborted();
      const report = progressReporter(index, file);
      const target = downloadTarget(LOCAL_ENGINE, file);
      if (
        !fileHasSize(target, file.size) ||
        !(await verifyExistingFile(target, file, {
          signal,
          onBytes: (bytes) =>
            report({ phase: 'checking', bytesDone: bytes, totalBytes: file.size }),
        }))
      ) {
        await downloadVerifiedFile({
          url: catalogFileUrl(LOCAL_ENGINE, file),
          target,
          size: file.size,
          sha256: file.sha256,
          signal,
          onProgress: report,
          fetchImpl: options.fetchImpl,
          isAllowedUrl: options.isAllowedUrl,
        });
      }
      archives.push(target);
    }
    await installEngine(archives, signal);
    await rm(path.join(folder(), 'downloads'), { recursive: true, force: true });
  }

  /** Extracts the verified zips to a fresh folder, checks `--version`, then swaps it in. */
  async function installEngine(archives: string[], signal: AbortSignal) {
    updateJob({ phase: 'installing', bytesPerSecond: 0 });
    const finalDir = engineDir();
    const binary = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
    const staging = `${finalDir}.staging-${process.pid}-${Date.now()}`;
    let version: string;
    try {
      for (const archive of archives) {
        signal.throwIfAborted();
        await extractArchive(archive, staging, run);
      }
      const stagedExecutable = path.join(staging, binary);
      if (!existsSync(stagedExecutable))
        throw new DownloadError('archive_failed', 'no llama-server');
      version = await checkEngineVersion(stagedExecutable, LOCAL_ENGINE.build, run);
      await runtime.stop();
      await rm(finalDir, { recursive: true, force: true });
      await rename(staging, finalDir);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
    const executable = path.join(finalDir, binary);
    registry.engines = [
      {
        id: LOCAL_ENGINE.id,
        build: LOCAL_ENGINE.build,
        dir: finalDir,
        executable,
        version,
        verifiedAt: new Date().toISOString(),
      },
    ];
    await saveRegistry();
    log('info', `engine ${LOCAL_ENGINE.build} installed`);
  }

  function startRegister(input: unknown): LocalModelsJob {
    const source = localAbsolutePath(input);
    return beginJob(
      {
        kind: 'register',
        folder: source,
        phase: 'checking',
        fileIndex: 0,
        fileCount: 0,
        bytesDone: 0,
        totalBytes: 0,
        bytesPerSecond: 0,
        registered: [],
        rejected: [],
      },
      (signal) => registerFolder(source, signal),
    );
  }

  /** Checks the catalog files found in `source` (by name and size, then SHA-256) and registers them. */
  async function registerFolder(source: string, signal: AbortSignal) {
    let isDirectory = false;
    try {
      isDirectory = (await stat(source)).isDirectory();
    } catch {
      /* Reported below. */
    }
    if (!isDirectory) throw new LocalModelsError('folder_invalid');
    const seen = new Set<string>();
    const candidates: CatalogFile[] = [];
    for (const model of LOCAL_MODELS) {
      for (const file of model.files) {
        if (seen.has(file.fileName)) continue;
        seen.add(file.fileName);
        if (fileHasSize(path.join(source, file.fileName), file.size)) candidates.push(file);
      }
    }
    const archives = LOCAL_ENGINE.files.filter((file) =>
      fileHasSize(path.join(source, file.fileName), file.size),
    );
    const total = candidates.length + archives.length;
    updateJob({ fileCount: total });
    const registered: string[] = [];
    const rejected: string[] = [];
    const external = !isInside(source, folder());
    let index = 0;
    for (const file of candidates) {
      const location = path.join(source, file.fileName);
      const report = progressReporter(index, file);
      index += 1;
      if (
        await verifyExistingFile(location, file, {
          signal,
          onBytes: (bytes) =>
            report({ phase: 'checking', bytesDone: bytes, totalBytes: file.size }),
        })
      ) {
        registerFile(file, location, external);
        registered.push(file.fileName);
      } else rejected.push(file.fileName);
      updateJob({ registered: [...registered], rejected: [...rejected] });
    }
    if (registered.length > 0) await saveRegistry();
    // The engine only installs from the catalog zips: a loose llama-server.exe cannot be checked.
    if (archives.length === LOCAL_ENGINE.files.length) {
      const verified: string[] = [];
      for (const file of archives) {
        const location = path.join(source, file.fileName);
        const report = progressReporter(index, file);
        index += 1;
        if (
          await verifyExistingFile(location, file, {
            signal,
            onBytes: (bytes) =>
              report({ phase: 'checking', bytesDone: bytes, totalBytes: file.size }),
          })
        ) {
          verified.push(location);
          registered.push(file.fileName);
        } else rejected.push(file.fileName);
        updateJob({ registered: [...registered], rejected: [...rejected] });
      }
      if (verified.length === LOCAL_ENGINE.files.length) await installEngine(verified, signal);
    }
    log('info', `checked ${total} files in a registered folder: ${registered.length} match`);
  }

  function cancelJob() {
    jobControl?.abort();
  }

  async function deletePartial(entryId: unknown) {
    const entry = findCatalogEntry(entryId);
    if (!entry) throw new LocalModelsError('not_found', 404);
    if (jobRunning && job?.entryId === entry.id) throw new LocalModelsError('job_running', 409);
    for (const file of entry.files)
      await rm(partialPath(downloadTarget(entry, file)), { force: true });
    emit({ type: 'changed' });
  }

  async function remove(entryId: unknown) {
    const entry = findCatalogEntry(entryId);
    if (!entry) throw new LocalModelsError('not_found', 404);
    if (jobRunning) throw new LocalModelsError('job_running', 409);
    if (entry.kind === 'engine') {
      const engine = installedEngine();
      if (!engine) throw new LocalModelsError('not_installed', 409);
      await runtime.stop();
      if (isInside(engine.dir, folder())) await rm(engine.dir, { recursive: true, force: true });
      registry.engines = [];
      await saveRegistry();
      emit({ type: 'changed' });
      return;
    }
    const resolved = resolveModel(entry);
    const records = Object.values(resolved.byRole).filter((record): record is RegistryFile =>
      Boolean(record),
    );
    if (records.length === 0) throw new LocalModelsError('not_installed', 409);
    if (runtime.status().modelId === entry.id) await runtime.stop();
    for (const record of records) {
      if (sharedWithOtherModel(entry, record)) continue;
      registry.files = registry.files.filter((file) => !samePath(file.path, record.path));
      // Only files of this registry inside this folder are deleted; registered ones stay.
      if (!record.external && isInside(record.path, folder()))
        await rm(record.path, { force: true });
    }
    await saveRegistry();
    emit({ type: 'changed' });
  }

  // --- Engine ----------------------------------------------------------------------------------

  async function ensureEngine(given: EnsureEngineOptions = {}): Promise<LocalEngineHandle> {
    if (closed) throw new LocalEngineError('cancelled');
    if (!platformSupported()) throw new LocalEngineError('unsupported');
    const engine = installedEngine();
    if (!engine) throw new LocalEngineError('engine_missing');
    const model = chosenModel();
    if (!model) throw new LocalEngineError('model_missing');
    const resolved = resolveModel(model);
    const connection = await runtime.ensure(
      {
        executable: engine.executable,
        modelPath: resolved.main!.path,
        mmprojPath: resolved.mmproj!.path,
        model,
      },
      {
        signal: given.signal,
        withoutWaiting: given.withoutWaiting,
        onState: given.onState ? () => given.onState?.(engineStatus()) : undefined,
      },
    );
    given.onState?.(engineStatus());
    let finished = false;
    return {
      ...connection,
      modelId: model.id,
      done() {
        if (finished) return;
        finished = true;
        runtime.done();
      },
    };
  }

  return {
    ensureEngine,
    engineStatus,
    status,
    updateSettings,
    startDownload,
    startRegister,
    cancelJob,
    deletePartial,
    remove,
    releaseGpu: () => runtime.stop(),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      closed = true;
      jobControl?.abort();
      await jobRunning?.catch(() => undefined);
      await runtime.close();
      listeners.clear();
    },
  };
}

function readdirSyncSafe(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
