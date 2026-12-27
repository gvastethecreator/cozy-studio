// The model runtime of code extensions (ADR 0016 → `ctx.runtime`, Extension API 1.1.0). Studio
// owns every step: the pinned catalog, the folder, the download, the files and the engine
// process. A download or a removal runs only from the user's click in Settings, or from an agent
// request the user confirms there. The extension only asks to start or stop the engine.
import { existsSync } from 'node:fs';
import { chmod, lstat, mkdir, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  modelBytes,
  parseRuntimeCatalog,
  parseRuntimeFilesCatalog,
  runtimeModelFiles,
  type ExtensionRuntimeConnection,
  type ExtensionRuntimeFolderOptions,
  type ExtensionRuntimeJob,
  type ExtensionRuntimeRequest,
  type ExtensionRuntimeStatus,
  type ExtensionRuntimeSummary,
  type RuntimeCatalog,
  type RuntimeCatalogFile,
  type RuntimeEngine,
  type RuntimeFilesCatalog,
  type RuntimeFilesModel,
  type RuntimeKind,
  type RuntimeModel,
} from '../../../../../../packages/shared/src/extensionApi/runtime';
import {
  checkEngineVersion,
  downloadVerifiedFile,
  extractArchive,
  hashPrefix,
  readGraphicsMemory,
  runCommand,
} from './download';
import { isPathInside } from '../../../pathContainment';
import { EngineProcess, stopStaleEngine } from './engine';
import { RuntimeError } from './errors';
import {
  checkFolder,
  DISK_MARGIN_BYTES,
  diskSpace,
  ensureWritable,
  folderOptions,
} from './folders';

/** What the manager needs to know about an enabled extension with a `runtime` block. */
export interface RuntimeExtension {
  id: string;
  version: string;
  root: string;
  /** `code.runtime.catalog`, relative to `root`. */
  catalog: string;
  /** `code.runtime.kind`: `files` has no engine to start (API 1.19.0). */
  kind: RuntimeKind;
}

type ManagedCatalog = RuntimeCatalog | RuntimeFilesCatalog;
type ManagedModel = RuntimeModel | RuntimeFilesModel;

export interface RuntimeManagerOptions {
  /** `ExtensionRuntime/`: the default folder; files go in `<folder>/<extension id>/`. */
  defaultFolder: string;
  /** Where the per-extension runtime state (`<id>.runtime.json`) lives. */
  stateDir: string;
  /** Library roots; no model folder may overlap one. */
  protectedRoots: () => string[];
  gpuJobs: () => number;
  publishEvent: (type: string, payload: unknown) => void;
  log: (level: 'info' | 'warn' | 'error', message: string) => void;
  /** Test seams. */
  platform?: string;
  fetchImpl?: typeof fetch;
  isAllowedUrl?: (url: URL, redirect: boolean) => boolean;
  engineOptions?: { gpuWaitMs?: number; loadTimeoutMs?: number; idleSeconds?: number };
}

interface Receipt {
  size: number;
  mtimeMs: number;
  sha256: string;
}

interface RuntimeState {
  /** Null keeps the default folder. */
  folder: string | null;
  /** Verified files by name, so a start checks size and time instead of hashing gigabytes. */
  receipts: Record<string, Receipt>;
  /** Complete GGUF sets in the selected folder are read-only, separate from downloads. */
  local: Record<string, Record<string, Receipt>>;
  /** The engine build that was extracted and checked. */
  engine: { id: string; executable: string } | null;
  request: ExtensionRuntimeRequest | null;
}

export const RUNTIME_EVENT = 'extensions.runtime';

/** Graphics memory the desktop, the browser and Studio keep while a model runs. */
const GPU_HEADROOM_MIB = 2048;

/**
 * The model Settings recommends. Without a graphics memory reading (before the engine is
 * downloaded, or a CPU build), the catalog's pick. With one, the catalog's pick when its
 * `vramMiB` plus 2 GB fits, else the largest lighter model that fits, else the lightest.
 */
export function recommendedModelId(
  models: readonly Pick<RuntimeModel, 'id' | 'recommended' | 'vramMiB'>[],
  gpuMiB: number | null,
): string | undefined {
  const flagged = models.find((model) => model.recommended) ?? models[0];
  if (!flagged || gpuMiB === null || flagged.vramMiB === undefined) return flagged?.id;
  const fits = (vramMiB: number) => vramMiB + GPU_HEADROOM_MIB <= gpuMiB;
  if (fits(flagged.vramMiB)) return flagged.id;
  const lighter = models
    .filter((model) => model.vramMiB !== undefined && model.vramMiB < flagged.vramMiB!)
    .sort((a, b) => b.vramMiB! - a.vramMiB!);
  return (lighter.find((model) => fits(model.vramMiB!)) ?? lighter.at(-1) ?? flagged).id;
}

const emptyState = (): RuntimeState => ({
  folder: null,
  receipts: {},
  local: {},
  engine: null,
  request: null,
});

export function currentPlatform() {
  return `${process.platform}-${process.arch}`;
}

export interface ExtensionRuntimeManager {
  status(ext: RuntimeExtension): Promise<ExtensionRuntimeStatus>;
  folderOptions(ext: RuntimeExtension, modelId?: string): Promise<ExtensionRuntimeFolderOptions>;
  setFolder(ext: RuntimeExtension, folder: string | null): Promise<ExtensionRuntimeStatus>;
  download(ext: RuntimeExtension, modelId: string): Promise<ExtensionRuntimeStatus>;
  /**
   * A `files` runtime only: the verified file of the catalog named `fileName`, or null when the
   * name is not in the catalog or the file is missing, partial or changed since its check.
   */
  verifiedFile(
    ext: RuntimeExtension,
    fileName: string,
  ): Promise<{ path: string; size: number } | null>;
  cancel(ext: RuntimeExtension): Promise<ExtensionRuntimeStatus>;
  remove(ext: RuntimeExtension, modelId: string): Promise<ExtensionRuntimeStatus>;
  /** An agent asks; nothing is downloaded, removed or moved until the user confirms. */
  request(
    ext: RuntimeExtension,
    input: {
      action: 'download' | 'remove';
      modelId: string;
      folder?: string | null;
      note?: string;
    },
  ): Promise<ExtensionRuntimeStatus>;
  confirmRequest(ext: RuntimeExtension, requestId: string): Promise<ExtensionRuntimeStatus>;
  dismissRequest(ext: RuntimeExtension, requestId: string): Promise<ExtensionRuntimeStatus>;
  summary(ext: RuntimeExtension): Promise<ExtensionRuntimeSummary>;
  start(
    ext: RuntimeExtension,
    modelId?: string,
    cpuExperts?: boolean,
  ): Promise<ExtensionRuntimeConnection>;
  stop(extensionId: string): Promise<void>;
  shutdown(): Promise<void>;
}

export function createExtensionRuntimeManager(
  options: RuntimeManagerOptions,
): ExtensionRuntimeManager {
  const platform = options.platform ?? currentPlatform();
  const catalogs = new Map<string, ManagedCatalog>();
  const engines = new Map<string, EngineProcess>();
  const jobs = new Map<
    string,
    { job: ExtensionRuntimeJob; abort: AbortController; done: Promise<void> }
  >();
  /** Extensions whose download is being prepared: taken before the first `await`, so a double click starts one. */
  // Held before the first await, so a Cancel during the preparation still stops the download.
  const preparing = new Map<string, { abort: AbortController; done: Promise<unknown> }>();
  const busy = (id: string) => preparing.has(id) || jobs.get(id)?.job.state === 'running';
  const stateLocks = new Map<string, Promise<unknown>>();

  const stateFile = (id: string) => path.join(options.stateDir, `${id}.runtime.json`);
  const folderOf = (state: RuntimeState) => state.folder ?? options.defaultFolder;
  const filesDirOf = (id: string, state: RuntimeState) => path.join(folderOf(state), id);
  const modelPath = (id: string, state: RuntimeState, file: RuntimeCatalogFile) =>
    path.join(filesDirOf(id, state), 'models', file.fileName);

  const publish = (id: string) => options.publishEvent(RUNTIME_EVENT, { extensionId: id });

  async function readState(id: string): Promise<RuntimeState> {
    try {
      return {
        ...emptyState(),
        ...(JSON.parse(await readFile(stateFile(id), 'utf8')) as RuntimeState),
      };
    } catch {
      return emptyState();
    }
  }

  /** Serializes read-modify-write of one extension's state file. */
  function updateState<T>(id: string, change: (state: RuntimeState) => Promise<T> | T): Promise<T> {
    const previous = stateLocks.get(id) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(async () => {
        const state = await readState(id);
        const result = await change(state);
        await mkdir(options.stateDir, { recursive: true });
        await writeFile(stateFile(id), JSON.stringify(state, null, 2), 'utf8');
        return result;
      });
    stateLocks.set(id, next);
    return next;
  }

  async function catalogOf(ext: RuntimeExtension): Promise<ManagedCatalog> {
    const key = `${ext.root}@${ext.version}@${ext.kind}`;
    const cached = catalogs.get(key);
    if (cached) return cached;
    const file = path.resolve(ext.root, ext.catalog);
    if (path.relative(ext.root, file).startsWith('..'))
      throw new RuntimeError('runtime_unavailable');
    let parsed:
      | ReturnType<typeof parseRuntimeCatalog>
      | ReturnType<typeof parseRuntimeFilesCatalog>;
    try {
      const json: unknown = JSON.parse(await readFile(file, 'utf8'));
      parsed = ext.kind === 'files' ? parseRuntimeFilesCatalog(json) : parseRuntimeCatalog(json);
    } catch {
      throw new RuntimeError('runtime_unavailable', 'the catalog cannot be read');
    }
    if (!parsed.ok)
      throw new RuntimeError('runtime_unavailable', parsed.issues.slice(0, 3).join('; '));
    catalogs.set(key, parsed.catalog);
    return parsed.catalog;
  }

  const engineFor = (catalog: ManagedCatalog): RuntimeEngine | null =>
    'engines' in catalog
      ? (catalog.engines[platform as keyof RuntimeCatalog['engines']]?.[0] ?? null)
      : null;

  const findModel = (catalog: ManagedCatalog, modelId: string): ManagedModel => {
    const model = catalog.models.find((entry) => entry.id === modelId);
    if (!model) throw new RuntimeError('unknown_model', modelId);
    return model;
  };

  // Only catalog names in the folder the user chose. Never accept a path from the child.
  async function localInfo(folder: string, file: RuntimeCatalogFile) {
    const target = path.join(folder, file.fileName);
    if (
      !/\.gguf$/i.test(file.fileName) ||
      !isPathInside(folder, target) ||
      options
        .protectedRoots()
        .some((root) => root && isPathInside(root, target, { eitherView: true, allowRoot: true }))
    )
      throw new RuntimeError('folder_invalid');
    const info = await lstat(target);
    if (!info.isFile() || info.nlink !== 1 || info.size !== file.size)
      throw new RuntimeError('mismatch');
    return { size: info.size, mtimeMs: info.mtimeMs, sha256: file.sha256 };
  }

  function localSet(state: RuntimeState, model: ManagedModel) {
    if (!state.folder || 'files' in model) return false;
    const folder = state.folder;
    return runtimeModelFiles(model).every(
      (file) => /\.gguf$/i.test(file.fileName) && existsSync(path.join(folder, file.fileName)),
    );
  }

  async function verifyLocal(
    folder: string,
    model: ManagedModel,
    signal: AbortSignal,
    checking: (name: string) => void,
  ) {
    const receipts: Record<string, Receipt> = {};
    for (const file of runtimeModelFiles(model)) {
      checking(file.fileName);
      const before = await localInfo(folder, file);
      const hash = await hashPrefix(path.join(folder, file.fileName), file.size, signal);
      const after = await localInfo(folder, file);
      if (before.mtimeMs !== after.mtimeMs || hash.digest('hex') !== file.sha256)
        throw new RuntimeError('mismatch');
      receipts[file.fileName] = after;
    }
    return receipts;
  }

  /** A file counts as installed while its size and time match the receipt of its verified download. */
  async function hasFile(id: string, state: RuntimeState, file: RuntimeCatalogFile) {
    const receipt = state.receipts[file.fileName];
    if (!receipt || receipt.sha256 !== file.sha256) return false;
    try {
      const info = await lstat(modelPath(id, state, file));
      return (
        info.isFile() &&
        info.size === file.size &&
        info.size === receipt.size &&
        Math.trunc(info.mtimeMs) === receipt.mtimeMs
      );
    } catch {
      return false;
    }
  }
  async function modelInstalled(id: string, state: RuntimeState, model: ManagedModel) {
    const local =
      !('files' in model) && Object.hasOwn(state.local, model.id) ? state.local[model.id] : null;
    const folder = state.folder;
    return (
      await Promise.all(
        runtimeModelFiles(model).map(async (file) => {
          if (!local || !folder) return hasFile(id, state, file);
          const receipt = local[file.fileName];
          const info = await localInfo(folder, file).catch(() => null);
          return !!info && receipt?.sha256 === file.sha256 && receipt.mtimeMs === info.mtimeMs;
        }),
      )
    ).every(Boolean);
  }
  const engineInstalled = (state: RuntimeState, engine: RuntimeEngine | null) =>
    Boolean(engine && state.engine?.id === engine.id && existsSync(state.engine.executable));

  // Asked once per engine executable: the graphics card does not change while Studio runs.
  const graphicsMemory = new Map<string, Promise<number | null>>();
  function gpuMiBOf(state: RuntimeState, engine: RuntimeEngine | null) {
    if (!engineInstalled(state, engine)) return Promise.resolve(null);
    const executable = state.engine!.executable;
    let reading = graphicsMemory.get(executable);
    if (!reading) {
      reading = readGraphicsMemory(executable)
        .then((device) => device?.totalMiB ?? null)
        .catch(() => null);
      graphicsMemory.set(executable, reading);
    }
    return reading;
  }
  async function recommendedModel(catalog: ManagedCatalog, state: RuntimeState) {
    const id = recommendedModelId(catalog.models, await gpuMiBOf(state, engineFor(catalog)));
    return catalog.models.find((model) => model.id === id) ?? catalog.models[0]!;
  }

  function engineProcess(id: string) {
    let engine = engines.get(id);
    if (!engine) {
      const pidFile = path.join(options.stateDir, `${id}.engine.pid`);
      // A hard stop of Studio can leave the model loaded: stop that process first.
      stopStaleEngine(pidFile);
      engine = new EngineProcess({
        pidFile,
        gpuJobs: options.gpuJobs,
        log: (level, message) => options.log(level, `[${id}] ${message}`),
        onChange: () => publish(id),
        ...options.engineOptions,
      });
      engines.set(id, engine);
    }
    return engine;
  }

  async function status(ext: RuntimeExtension): Promise<ExtensionRuntimeStatus> {
    const catalog = await catalogOf(ext);
    const state = await readState(ext.id);
    const engine = engineFor(catalog);
    const running = engines.get(ext.id);
    const folder = folderOf(state);
    const gpuMiB = await gpuMiBOf(state, engine);
    const recommendedId = recommendedModelId(catalog.models, gpuMiB);
    return {
      extensionId: ext.id,
      platform,
      kind: ext.kind,
      available: ext.kind === 'files' || engine !== null,
      engine: engine
        ? {
            id: engine.id,
            build: engine.build,
            accelerator: engine.accelerator,
            license: engine.license,
            bytes: engine.size,
            installed: engineInstalled(state, engine),
            gpuMiB,
          }
        : null,
      models: await Promise.all(
        catalog.models.map(async (model) => ({
          id: model.id,
          label: model.label,
          license: model.license,
          bytes: modelBytes(model),
          files: runtimeModelFiles(model).map((file) => file.fileName),
          vramMiB: ('vramMiB' in model ? model.vramMiB : undefined) ?? null,
          ramMiB: model.ramMiB ?? null,
          recommended: model.id === recommendedId,
          installed: await modelInstalled(ext.id, state, model),
          summary: model.summary ?? null,
        })),
      ),
      folder: {
        path: folder,
        isDefault: state.folder === null,
        freeBytes: diskSpace(folder)?.freeBytes ?? null,
      },
      job: jobs.get(ext.id)?.job ?? null,
      process: {
        state: running?.state ?? 'stopped',
        ...(running?.wait && { wait: running.wait }),
        modelId: running?.modelId ?? null,
        error: running?.error ?? null,
      },
      request: state.request,
    };
  }

  /** Bytes still missing for `model`: its files and the engine when it is not there yet. */
  async function missingBytes(
    ext: RuntimeExtension,
    state: RuntimeState,
    catalog: ManagedCatalog,
    model: ManagedModel,
  ) {
    const engine = engineFor(catalog);
    let bytes = engine && !engineInstalled(state, engine) ? engine.size : 0;
    if (localSet(state, model)) return bytes;
    for (const file of runtimeModelFiles(model))
      if (!(await hasFile(ext.id, state, file))) bytes += file.size;
    return bytes;
  }

  async function hasInstalledFiles(id: string, state: RuntimeState) {
    return (
      Boolean(state.engine) ||
      Object.keys(state.receipts).length > 0 ||
      Object.keys(state.local).length > 0 ||
      existsSync(filesDirOf(id, state))
    );
  }

  async function setFolder(ext: RuntimeExtension, folder: string | null) {
    if (busy(ext.id)) throw new RuntimeError('busy');
    await updateState(ext.id, async (state) => {
      const next = folder === null ? null : path.resolve(folder);
      if ((next ?? null) === (state.folder ?? null)) return;
      if (await hasInstalledFiles(ext.id, state)) throw new RuntimeError('folder_has_files');
      const target = next ?? options.defaultFolder;
      checkFolder(target, path.join(target, ext.id), options.protectedRoots());
      await ensureWritable(path.join(target, ext.id));
      // The empty folder Studio just proved is removed again; downloads create it.
      await rmdir(path.join(target, ext.id)).catch(() => undefined);
      state.folder = next;
    });
    publish(ext.id);
    return status(ext);
  }

  async function installEngine(
    ext: RuntimeExtension,
    state: RuntimeState,
    engine: RuntimeEngine,
    signal: AbortSignal,
    progress: (fileName: string, done: number, phase?: 'checking' | 'downloading') => void,
    unpacking: () => void,
  ) {
    const dir = path.join(filesDirOf(ext.id, state), 'engines');
    const archive = path.join(dir, engine.fileName);
    await downloadVerifiedFile({
      url: engine.url,
      target: archive,
      size: engine.size,
      sha256: engine.sha256,
      signal,
      onProgress: (value) => progress(engine.fileName, value.bytesDone, value.phase),
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.isAllowedUrl ? { isAllowedUrl: options.isAllowedUrl } : {}),
    });
    unpacking();
    const target = path.join(dir, engine.id);
    await rm(target, { recursive: true, force: true });
    await extractArchive(archive, target);
    await rm(archive, { force: true });
    const executable = path.join(target, ...engine.executable.split('/'));
    if (!existsSync(executable)) throw new RuntimeError('archive_failed', 'no llama-server');
    if (process.platform !== 'win32') {
      await chmod(executable, 0o755);
      // Gatekeeper blocks a downloaded helper; this one matched the pinned SHA-256.
      if (process.platform === 'darwin')
        await runCommand('xattr', ['-dr', 'com.apple.quarantine', target], 30_000);
    }
    await checkEngineVersion(executable, engine.build);
    state.engine = { id: engine.id, executable };
  }

  async function runDownload(
    ext: RuntimeExtension,
    catalog: ManagedCatalog,
    model: ManagedModel,
    job: ExtensionRuntimeJob,
    abort: AbortController,
  ) {
    try {
      // The folder cannot change while the job runs (`busy`), so this snapshot names it. Each
      // verified file is recorded right away; the state file is never held during a transfer.
      const state = await readState(ext.id);
      const record = (change: (next: RuntimeState) => void) =>
        updateState(ext.id, (next) => {
          if (folderOf(next) === folderOf(state)) change(next);
        });
      const engine = engineFor(catalog);
      if (!engine && ext.kind !== 'files') throw new RuntimeError('runtime_unavailable');
      let base = 0;
      // Speed over a moving window, so the time left does not jump with each chunk.
      let sample = { at: Date.now(), bytes: 0 };
      const progress = (fileName: string, done: number, phase?: 'checking' | 'downloading') => {
        job.fileName = fileName;
        job.phase = phase ?? 'downloading';
        if (job.phase === 'checking') {
          job.bytesPerSecond = 0;
          sample = { at: Date.now(), bytes: base };
        } else {
          job.bytesDone = base + done;
          const now = Date.now();
          if (now - sample.at >= 1000) {
            const speed = ((job.bytesDone - sample.bytes) * 1000) / (now - sample.at);
            job.bytesPerSecond = job.bytesPerSecond
              ? Math.round(job.bytesPerSecond * 0.6 + speed * 0.4)
              : Math.round(speed);
            sample = { at: now, bytes: job.bytesDone };
          }
        }
        publish(ext.id);
      };
      const unpacking = () => {
        job.phase = 'unpacking';
        job.bytesPerSecond = 0;
        publish(ext.id);
      };
      const local =
        state.folder && localSet(state, model)
          ? await verifyLocal(state.folder, model, abort.signal, (name) =>
              progress(name, 0, 'checking'),
            )
          : null;
      if (abort.signal.aborted) throw new RuntimeError('cancelled');
      if (engine && !engineInstalled(state, engine)) {
        await installEngine(ext, state, engine, abort.signal, progress, unpacking);
        await record((next) => (next.engine = state.engine));
        base += engine.size;
      }
      if (local) await record((next) => (next.local[model.id] = local));
      else if (Object.hasOwn(state.local, model.id))
        await record((next) => {
          delete next.local[model.id];
        });
      for (const file of local ? [] : runtimeModelFiles(model)) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- One file at a time keeps the disk and the network steady.
        if (!(await hasFile(ext.id, state, file))) {
          const target = modelPath(ext.id, state, file);
          await downloadVerifiedFile({
            url: file.url,
            target,
            size: file.size,
            sha256: file.sha256,
            signal: abort.signal,
            onProgress: (value) => progress(file.fileName, value.bytesDone, value.phase),
            ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
            ...(options.isAllowedUrl ? { isAllowedUrl: options.isAllowedUrl } : {}),
          });
          const info = await stat(target);
          const receipt = {
            size: info.size,
            mtimeMs: Math.trunc(info.mtimeMs),
            sha256: file.sha256,
          };
          await record((next) => (next.receipts[file.fileName] = receipt));
          base += file.size;
        }
      }
      job.state = 'done';
      job.bytesDone = job.totalBytes;
      options.log('info', `[${ext.id}] downloaded the model ${model.id}`);
    } catch (error) {
      const code =
        error instanceof RuntimeError
          ? error.code
          : (error as NodeJS.ErrnoException | null)?.code === 'ENOSPC'
            ? 'disk_full'
            : 'network';
      job.state = code === 'cancelled' ? 'cancelled' : 'failed';
      job.error = code;
      options.log(
        'warn',
        `[${ext.id}] model download stopped: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      job.finishedAt = new Date().toISOString();
      publish(ext.id);
    }
  }

  async function download(ext: RuntimeExtension, modelId: string) {
    if (busy(ext.id)) throw new RuntimeError('busy');
    return reserve(ext.id, (abort) => startDownload(ext, modelId, abort));
  }

  /** Takes the extension's slot before the first await; a second action meanwhile is `busy`. */
  async function reserve<T>(id: string, run: (abort: AbortController) => Promise<T>) {
    const abort = new AbortController();
    const running = run(abort);
    const slot = { abort, done: running.catch(() => undefined) };
    preparing.set(id, slot);
    try {
      return await running;
    } finally {
      if (preparing.get(id) === slot) preparing.delete(id);
    }
  }

  async function startDownload(ext: RuntimeExtension, modelId: string, abort: AbortController) {
    const catalog = await catalogOf(ext);
    const model = findModel(catalog, modelId);
    if (!engineFor(catalog) && ext.kind !== 'files') throw new RuntimeError('runtime_unavailable');
    const state = await readState(ext.id);
    const needed = await missingBytes(ext, state, catalog, model);
    const dir = filesDirOf(ext.id, state);
    checkFolder(folderOf(state), dir, options.protectedRoots());
    await ensureWritable(dir);
    const space = diskSpace(dir);
    if (space && space.freeBytes < needed + DISK_MARGIN_BYTES) throw new RuntimeError('disk_full');
    const job: ExtensionRuntimeJob = {
      action: 'download',
      modelId,
      state: 'running',
      phase: 'downloading',
      fileName: null,
      bytesDone: 0,
      totalBytes: needed,
      bytesPerSecond: 0,
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    const entry = { abort, job, done: Promise.resolve() };
    jobs.set(ext.id, entry);
    entry.done = runDownload(ext, catalog, model, job, abort);
    return status(ext);
  }

  async function remove(ext: RuntimeExtension, modelId: string) {
    if (busy(ext.id)) throw new RuntimeError('busy');
    return reserve(ext.id, () => removeModel(ext, modelId));
  }

  async function removeModel(ext: RuntimeExtension, modelId: string) {
    const catalog = await catalogOf(ext);
    const model = findModel(catalog, modelId);
    if (engines.get(ext.id)?.modelId === modelId) await engines.get(ext.id)!.stop();
    await updateState(ext.id, async (state) => {
      const dir = filesDirOf(ext.id, state);
      // Forget local receipts without ever removing the user's originals. A downloaded
      // projector can serve several variants, so keep it while another installed model uses it.
      const local = Object.hasOwn(state.local, modelId);
      delete state.local[modelId];
      const others = catalog.models.filter((other) => other.id !== modelId);
      const installed = await Promise.all(
        others.map((other) => modelInstalled(ext.id, state, other)),
      );
      const shared = new Set(
        others.flatMap((other, index) =>
          installed[index] && !Object.hasOwn(state.local, other.id)
            ? runtimeModelFiles(other).map((file) => file.fileName)
            : [],
        ),
      );
      for (const file of local ? [] : runtimeModelFiles(model)) {
        if (shared.has(file.fileName)) continue;
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- A few files.
        await rm(modelPath(ext.id, state, file), { force: true });
        await rm(`${modelPath(ext.id, state, file)}.part`, { force: true });
        delete state.receipts[file.fileName];
      }
      if (!installed.some(Boolean)) {
        await engines.get(ext.id)?.stop();
        const engine = engineFor(catalog);
        if (engine) {
          await rm(path.join(dir, 'engines', engine.id), { recursive: true, force: true });
          await rm(path.join(dir, 'engines', `${engine.fileName}.part`), { force: true });
        }
        state.engine = null;
        state.receipts = {};
        state.local = {};
        for (const sub of ['models', 'engines', ''])
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Empty folders only, innermost first.
          await rmdir(path.join(dir, sub)).catch(() => undefined);
      }
    });
    options.log('info', `[${ext.id}] removed the model ${modelId}`);
    publish(ext.id);
    return status(ext);
  }

  async function confirmRequest(ext: RuntimeExtension, requestId: string) {
    const state = await readState(ext.id);
    const request = state.request;
    if (!request || request.id !== requestId) throw new RuntimeError('request_not_found');
    if (request.action === 'download') {
      if (request.folder !== null && path.resolve(request.folder) !== path.resolve(folderOf(state)))
        await setFolder(ext, request.folder);
      await download(ext, request.modelId);
    } else await remove(ext, request.modelId);
    await updateState(ext.id, (next) => {
      if (next.request?.id === requestId) next.request = null;
    });
    publish(ext.id);
    return status(ext);
  }

  return {
    status,
    async folderOptions(ext, modelId) {
      const catalog = await catalogOf(ext);
      const state = await readState(ext.id);
      const model = modelId ? findModel(catalog, modelId) : await recommendedModel(catalog, state);
      const neededBytes = await missingBytes(ext, state, catalog, model);
      return {
        neededBytes,
        options: folderOptions({
          defaultFolder: options.defaultFolder,
          currentFolder: folderOf(state),
          neededBytes,
          extensionId: ext.id,
          protectedRoots: options.protectedRoots(),
        }),
      };
    },
    setFolder,
    download,
    async verifiedFile(ext, fileName) {
      if (ext.kind !== 'files') return null;
      const catalog = await catalogOf(ext);
      const file = catalog.models
        .flatMap((model) => runtimeModelFiles(model))
        .find((entry) => entry.fileName === fileName);
      if (!file) return null;
      const state = await readState(ext.id);
      if (!(await hasFile(ext.id, state, file))) return null;
      return { path: modelPath(ext.id, state, file), size: file.size };
    },
    async cancel(ext) {
      const waiting = preparing.get(ext.id);
      const entry = jobs.get(ext.id);
      waiting?.abort.abort();
      entry?.abort.abort();
      // The answer comes after the download stopped and settled its state. Its `.part` file stays
      // so a later Download resumes; unpacking takes no signal, so Cancel can wait for it to end.
      await waiting?.done;
      await jobs.get(ext.id)?.done;
      return status(ext);
    },
    remove,
    async request(ext, input) {
      const catalog = await catalogOf(ext);
      const model = findModel(catalog, input.modelId);
      if (input.action === 'download' && !engineFor(catalog) && ext.kind !== 'files')
        throw new RuntimeError('runtime_unavailable');
      const folder = input.folder ? path.resolve(input.folder) : null;
      if (folder) checkFolder(folder, path.join(folder, ext.id), options.protectedRoots());
      await updateState(ext.id, async (state) => {
        state.request = {
          id: `rtq_${crypto.randomUUID().slice(0, 12)}`,
          action: input.action,
          modelId: model.id,
          folder: input.action === 'download' ? folder : null,
          bytes:
            input.action === 'download'
              ? await missingBytes(ext, state, catalog, model)
              : modelBytes(model),
          note: input.note?.trim().slice(0, 300) || null,
          requestedAt: new Date().toISOString(),
        };
      });
      options.log(
        'info',
        `[${ext.id}] an agent asked to ${input.action} the model ${model.id}; waiting for the user`,
      );
      publish(ext.id);
      return status(ext);
    },
    confirmRequest,
    async dismissRequest(ext, requestId) {
      await updateState(ext.id, (state) => {
        if (state.request?.id !== requestId) throw new RuntimeError('request_not_found');
        state.request = null;
      });
      publish(ext.id);
      return status(ext);
    },
    async summary(ext) {
      const full = await status(ext);
      return {
        available: full.available,
        job: full.job,
        models: full.models.map(({ id, label, installed, recommended }) => ({
          id,
          label,
          installed,
          recommended,
        })),
        engineInstalled: full.engine?.installed ?? false,
        process: full.process,
      };
    },
    async start(ext, modelId, cpuExperts = false) {
      const catalog = await catalogOf(ext);
      const engine = engineFor(catalog);
      // A `files` runtime has no engine, so there is nothing to start.
      if (!engine || !('engines' in catalog)) throw new RuntimeError('runtime_unavailable');
      const state = await readState(ext.id);
      let model: RuntimeModel | undefined;
      if (modelId) model = findModel(catalog, modelId) as RuntimeModel;
      else {
        const installed = await Promise.all(
          catalog.models.map((entry) => modelInstalled(ext.id, state, entry)),
        );
        const choices = catalog.models.filter((_, index) => installed[index]);
        const recommended = await recommendedModel(catalog, state);
        model = choices.find((entry) => entry.id === recommended.id) ?? choices[0];
      }
      if (
        !model ||
        !engineInstalled(state, engine) ||
        !(await modelInstalled(ext.id, state, model))
      )
        throw new RuntimeError('not_installed');
      if (cpuExperts && !model.cpuExpertsMinMiB) throw new RuntimeError('runtime_unavailable');
      const location = (file: RuntimeCatalogFile) =>
        state.folder && Object.hasOwn(state.local, model.id)
          ? path.join(state.folder, file.fileName)
          : modelPath(ext.id, state, file);
      return engineProcess(ext.id).start({
        cpuExperts,
        requiredMiB:
          engine.accelerator !== 'cpu' && model.cpuExpertsMinMiB
            ? cpuExperts
              ? model.cpuExpertsMinMiB
              : model.vramMiB
            : undefined,
        executable: state.engine!.executable,
        modelPath: location(model.model),
        mmprojPath: location(model.mmproj),
        modelId: model.id,
      });
    },
    async stop(extensionId) {
      await engines.get(extensionId)?.stop();
    },
    async shutdown() {
      for (const { abort } of jobs.values()) abort.abort();
      await Promise.allSettled([...engines.values()].map((engine) => engine.stop()));
    },
  };
}
