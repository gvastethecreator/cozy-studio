// Model files for a ComfyUI provider (ADR 0017, amendment of 2026-12-11): Studio downloads the
// pinned files a provider lacks into the models folder of a ComfyUI install it found on this
// computer, only after the user clicks Download in the setup dialog. New files only: Studio never
// replaces, renames or deletes a file there. It hashes only what it downloads, and on a mismatch it
// deletes only the partial file it wrote itself (`<name>.cozy-part`).
import { serverText } from '../../../packages/shared/src/serverMessages';
import { mkdir, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  isAllowedModelUrl,
  isComfyModelDirectory,
  isComfyModelFileName,
  type ComfyModelDownloadErrorCode,
  type ComfyModelDownloadStatus,
  type ComfyModelSetupFile,
  type ComfyModelSetupPlan,
  type ComfyModelsEntry,
  type ComfyModelsFolder,
  type ComfyModelsResponse,
  type ComfySetupRequest,
} from '../../../packages/shared/src/comfyModels';
import type { ComfyWorkflowProviderDescriptor } from '../../../packages/shared/src/customProviders';
import type { ComfyInstallCandidate } from '../../../packages/shared/src/outputSources';
import type { ProviderPresetSource } from './customProviderRoutes';
import { downloadVerifiedFile, TargetExistsError } from './extensions/host/runtime/download';
import { RuntimeError } from './extensions/host/runtime/errors';
import { DISK_MARGIN_BYTES, diskSpace } from './extensions/host/runtime/folders';
import { resolveLibraryPathFromRoot } from './library';
import { isPathInside } from './pathContainment';
import { checkComfyProvider, type ComfyServerFetch } from './providers/comfy/comfyModelCheck';
import { readCustomWorkflow } from './providers/custom/customComfyWorkflow';
import {
  getCustomProviderRecord,
  listCustomProviderRecords,
} from './providers/custom/customProviderStore';

export const COMFY_MODELS_EVENT = 'comfy.models';
/** Only Studio writes this suffix, so a partial file with it is Studio's own to resume or delete. */
const PART_SUFFIX = '.cozy-part';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const MESSAGES: Record<ComfyModelDownloadErrorCode, string> = {
  busy: 'A model download is already running.',
  nothing_to_download: 'Every model file this provider needs is there, or none can be downloaded.',
  folder_unknown: 'Studio did not find that ComfyUI models folder on this computer.',
  folder_not_writable: 'Studio cannot write to the ComfyUI models folder.',
  disk_full: 'There is not enough free space in the ComfyUI models folder.',
  file_exists: 'A file with that name is already in the folder. Studio left it as it is.',
  host_not_allowed: 'The download went to a host outside Hugging Face.',
  http_error: 'The download source answered with an error.',
  network: 'The download was interrupted. Download again to resume it.',
  mismatch:
    'The downloaded file does not match its pinned SHA-256. Studio deleted the partial file it wrote.',
  cancelled: 'The download was cancelled.',
};

const STATUS: Partial<Record<ComfyModelDownloadErrorCode, 400 | 404 | 409 | 507>> = {
  busy: 409,
  nothing_to_download: 409,
  folder_unknown: 400,
  folder_not_writable: 400,
  disk_full: 507,
  file_exists: 409,
};

export class ComfyModelDownloadError extends Error {
  readonly status: 400 | 404 | 409 | 502 | 507;
  constructor(
    readonly code: ComfyModelDownloadErrorCode,
    detail?: string,
  ) {
    super(detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code]);
    this.name = 'ComfyModelDownloadError';
    this.status = STATUS[code] ?? 502;
  }
}

/** The first request goes to huggingface.co; its redirects may only reach the Hugging Face CDN. */
export function isAllowedComfyModelHost(url: URL, redirect: boolean) {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  if (host === 'huggingface.co') return true;
  return redirect && (host.endsWith('.hf.co') || host.endsWith('.huggingface.co'));
}

function sameServer(baseUrl: string, install: ComfyInstallCandidate) {
  try {
    const provider = new URL(baseUrl);
    if (!LOOPBACK_HOSTS.has(provider.hostname.toLowerCase())) return false;
    const port = Number(provider.port || (provider.protocol === 'https:' ? 443 : 80));
    if (install.runningUrl && Number(new URL(install.runningUrl).port) === port) return true;
    return Boolean(install.portHints?.includes(port));
  } catch {
    return false;
  }
}

function isLoopback(baseUrl: string) {
  try {
    return LOOPBACK_HOSTS.has(new URL(baseUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function sizeOf(file: string) {
  try {
    return (await stat(file)).size;
  } catch {
    return null;
  }
}

function errorCode(error: unknown): ComfyModelDownloadErrorCode {
  if (error instanceof ComfyModelDownloadError) return error.code;
  if (error instanceof TargetExistsError) return 'file_exists';
  if (error instanceof RuntimeError) {
    const code = error.code as string;
    if (
      code === 'host_not_allowed' ||
      code === 'http_error' ||
      code === 'mismatch' ||
      code === 'cancelled'
    )
      return code;
    return 'network';
  }
  const errno = (error as NodeJS.ErrnoException | null)?.code;
  if (errno === 'ENOSPC') return 'disk_full';
  if (errno === 'EACCES' || errno === 'EPERM' || errno === 'EROFS') return 'folder_not_writable';
  return 'network';
}

export interface ComfyModelDownloadsOptions {
  readLibraryDir: () => string;
  /** Detected installs (with the running server's badge) and the server Studio found. */
  readInstalls: () => Promise<ComfyInstallCandidate[]>;
  presets?: ProviderPresetSource;
  /** The running ComfyUI Studio found, else the saved URL: where a new preset provider points. */
  readServerUrl?: () => Promise<string | null>;
  publishEvent: (type: string, payload: unknown) => void;
  log: (level: 'info' | 'warn', message: string) => void;
  /** The ComfyUI server check; agents and the dialog read it without a key. */
  serverFetch?: ComfyServerFetch;
  /** Test seams: a local server instead of Hugging Face. */
  fetchImpl?: typeof fetch;
  isAllowedUrl?: (url: URL, redirect: boolean) => boolean;
}

export function createComfyModelDownloads(options: ComfyModelDownloadsOptions) {
  let job: {
    status: ComfyModelDownloadStatus;
    abort: AbortController;
    done: Promise<void>;
  } | null = null;
  /** Taken before the first `await` of `start`, so a double click or a second tab starts one download. */
  // Held before the first await, so a Cancel during the preparation still stops the download.
  let preparing: { abort: AbortController; done: Promise<unknown> } | null = null;
  /** `state` is the download's, so a page reads the plan again only when a download stops. */
  const publish = () =>
    options.publishEvent(COMFY_MODELS_EVENT, {
      providerId: job?.status.providerId ?? null,
      state: job?.status.state ?? null,
    });
  const requestPath = () =>
    resolveLibraryPathFromRoot(options.readLibraryDir(), 'state', 'comfy-setup-request.json');

  function comfyProvider(providerId: string): ComfyWorkflowProviderDescriptor {
    const record = getCustomProviderRecord(providerId);
    if (!record || record.descriptor.kind !== 'comfy-workflow')
      throw Object.assign(new Error('ComfyUI provider not found.'), {
        status: 404,
        code: 'custom_provider_not_found',
        text: serverText('custom.comfyNotFound'),
      });
    return record.descriptor;
  }

  /** Models folders of detected installs, the one that serves the provider first. */
  async function foldersFor(baseUrl: string): Promise<ComfyModelsFolder[]> {
    // A ComfyUI on another computer keeps its models there: nothing here to write into.
    if (!isLoopback(baseUrl)) return [];
    const seen = new Set<string>();
    const folders: ComfyModelsFolder[] = [];
    for (const install of await options.readInstalls()) {
      if (!install.modelsDir) continue;
      const key =
        process.platform === 'win32' ? install.modelsDir.toLowerCase() : install.modelsDir;
      if (seen.has(key)) continue;
      seen.add(key);
      folders.push({
        installId: install.id,
        label: install.label,
        path: install.modelsDir,
        freeBytes: diskSpace(install.modelsDir)?.freeBytes ?? null,
        servesProvider: sameServer(baseUrl, install),
      });
    }
    return folders.sort((a, b) => Number(b.servesProvider) - Number(a.servesProvider));
  }

  /** The file's path in a models folder; null when its name or folder would leave it. */
  function targetOf(folder: string, directory: string, name: string) {
    if (!isComfyModelDirectory(directory) || !isComfyModelFileName(name)) return null;
    const target = path.resolve(folder, directory, name);
    return isPathInside(path.resolve(folder), target) ? target : null;
  }

  /** What the server lacks and what a folder already holds of it. */
  async function missingFiles(
    check: Awaited<ReturnType<typeof checkComfyProvider>>,
    folder: ComfyModelsFolder | null,
  ) {
    const files: ComfyModelSetupFile[] = [];
    for (const entry of check.models.filter((model) => model.state === 'missing')) {
      const { file } = entry;
      const pinned = Boolean(file.url && file.size && file.sha256);
      let state: ComfyModelSetupFile['state'] = !pinned
        ? 'unpinned'
        : !isAllowedModelUrl(file.url)
          ? 'bad_url'
          : 'missing';
      let partialBytes = 0;
      const target = folder ? targetOf(folder.path, entry.directory, file.name) : null;
      if (state === 'missing' && target) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- A few stat calls.
        if ((await sizeOf(target)) !== null) state = 'on_disk';
        else {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- A few stat calls.
          partialBytes = Math.min((await sizeOf(`${target}${PART_SUFFIX}`)) ?? 0, file.size!);
          if (partialBytes > 0) state = 'partial';
        }
      }
      files.push({
        ref: entry.ref,
        name: file.name,
        directory: entry.directory,
        size: file.size ?? null,
        url: file.url ?? null,
        sha256: file.sha256 ?? null,
        license: file.license ?? null,
        licenseUrl: file.licenseUrl ?? null,
        commercial: file.commercial ?? null,
        state,
        partialBytes,
      });
    }
    return {
      files,
      downloadBytes: files
        .filter((file) => file.state === 'missing' || file.state === 'partial')
        .reduce((sum, file) => sum + (file.size ?? 0) - file.partialBytes, 0),
    };
  }

  async function plan(providerId: string, installId?: string | null): Promise<ComfyModelSetupPlan> {
    const descriptor = comfyProvider(providerId);
    const check = await checkComfyProvider(
      descriptor,
      readCustomWorkflow(descriptor.id),
      options.serverFetch ?? (fetch as ComfyServerFetch),
    );
    const folders = await foldersFor(descriptor.baseUrl);
    const folder =
      (installId ? folders.find((entry) => entry.installId === installId) : null) ??
      folders[0] ??
      null;
    return {
      providerId: descriptor.id,
      label: descriptor.label,
      code: check.code,
      message: check.message,
      folders,
      installId: folder?.installId ?? null,
      ...(await missingFiles(check, folder)),
      download: job?.status ?? null,
    };
  }

  /** Each preset of enabled extensions with its provider and what ComfyUI still lacks for it. */
  async function list(): Promise<ComfyModelsResponse> {
    const [listings, serverUrl] = await Promise.all([
      options.presets?.listProviderPresets() ?? [],
      options.readServerUrl?.() ?? null,
    ]);
    // Presets share folders and nodes: this read asks the server for each address once.
    const answers = new Map<string, Promise<Response>>();
    const serverFetch = options.serverFetch ?? (fetch as ComfyServerFetch);
    const askOnce: ComfyServerFetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      let answer = answers.get(url);
      if (!answer) {
        answer = serverFetch(url, init) as Promise<Response>;
        answers.set(url, answer);
      }
      return (await answer).clone();
    };
    const folderReads = new Map<string, Promise<ComfyModelsFolder[]>>();
    const foldersOf = (baseUrl: string) => {
      const read = folderReads.get(baseUrl) ?? foldersFor(baseUrl);
      folderReads.set(baseUrl, read);
      return read;
    };
    const providers = listCustomProviderRecords().flatMap(({ descriptor }) =>
      descriptor.kind === 'comfy-workflow' ? [descriptor] : [],
    );
    const models = await Promise.all(
      listings.map(async (preset): Promise<ComfyModelsEntry> => {
        const added = providers.find(
          ({ origin }) =>
            origin?.extensionId === preset.extensionId && origin.presetId === preset.presetId,
        );
        const source = added
          ? { descriptor: added, workflow: readCustomWorkflow(added.id) }
          : await options.presets?.readProviderPreset(preset.extensionId, preset.presetId);
        if (!source)
          return {
            preset,
            providerId: null,
            state: 'blocked',
            code: null,
            message: preset.issues[0] ?? 'This preset is not available.',
            downloadBytes: 0,
          };
        const baseUrl = added?.baseUrl ?? serverUrl ?? source.descriptor.baseUrl;
        const check = await checkComfyProvider(
          { ...source.descriptor, baseUrl },
          source.workflow,
          askOnce,
        );
        const folder = (await foldersOf(baseUrl))[0] ?? null;
        const { files, downloadBytes } = await missingFiles(check, folder);
        const entry = {
          preset,
          providerId: added?.id ?? null,
          code: check.code,
          message: check.message,
          ...(check.messageText ? { messageText: check.messageText } : {}),
          downloadBytes,
        };
        if (check.code === 'comfy_not_running')
          return {
            ...entry,
            state: 'unknown',
            downloadBytes: (source.descriptor.modelFiles ?? []).reduce((sum, { files, offer }) => {
              const file = files.find(({ name }) => name === offer) ?? files[0];
              return sum + (file?.size ?? 0);
            }, 0),
          };
        if (check.code !== 'ready' && check.code !== 'comfy_models_missing')
          return { ...entry, state: 'blocked' };
        if (check.code === 'ready') return { ...entry, state: 'ready' };
        const pinned = files.every(({ state }) => state === 'missing' || state === 'partial');
        return { ...entry, state: folder && pinned ? 'missing' : 'manual' };
      }),
    );
    return {
      models,
      folders: await foldersOf(serverUrl ?? providers[0]?.baseUrl ?? 'http://127.0.0.1:8188'),
      download: job?.status ?? null,
    };
  }

  async function runDownload(
    status: ComfyModelDownloadStatus,
    queue: { target: string; url: string; size: number; sha256: string }[],
    abort: AbortController,
  ) {
    let base = 0;
    let sample = { at: Date.now(), bytes: 0 };
    let part: string | null = null;
    /** A models subfolder this download created, removed again if it stays empty. */
    let createdDir: string | null = null;
    try {
      for (const [index, entry] of queue.entries()) {
        const file = status.files[index]!;
        file.state = 'running';
        status.fileName = file.name;
        publish();
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- One file at a time keeps the disk and the network steady.
        if ((await sizeOf(entry.target)) !== null) throw new TargetExistsError(entry.target);
        part = `${entry.target}${PART_SUFFIX}`;
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- One stat per file.
        createdDir =
          (await sizeOf(path.dirname(entry.target))) === null ? path.dirname(entry.target) : null;
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- One file at a time.
        await downloadVerifiedFile({
          url: entry.url,
          target: entry.target,
          partPath: part,
          exclusive: true,
          size: entry.size,
          sha256: entry.sha256,
          signal: abort.signal,
          isAllowedUrl: options.isAllowedUrl ?? isAllowedComfyModelHost,
          ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
          onProgress: (progress) => {
            if (progress.phase !== 'downloading') return;
            status.bytesDone = base + progress.bytesDone;
            const now = Date.now();
            if (now - sample.at >= 1000) {
              const speed = ((status.bytesDone - sample.bytes) * 1000) / (now - sample.at);
              status.bytesPerSecond = status.bytesPerSecond
                ? Math.round(status.bytesPerSecond * 0.6 + speed * 0.4)
                : Math.round(speed);
              sample = { at: now, bytes: status.bytesDone };
            }
            publish();
          },
        });
        part = null;
        createdDir = null;
        file.state = 'done';
        base += entry.size;
        status.bytesDone = base;
        options.log('info', `downloaded the ComfyUI model ${file.name} into ${file.directory}`);
      }
      status.state = 'done';
      status.fileName = null;
    } catch (error) {
      const code = errorCode(error);
      // Cancel, or a verified file that found its name taken: the partial file is Studio's own.
      if (part && (code === 'cancelled' || code === 'file_exists'))
        await rm(part, { force: true }).catch(() => undefined);
      // Only an empty folder Studio made for this file; rmdir never removes one with files.
      if (createdDir && code !== 'network') await rmdir(createdDir).catch(() => undefined);
      const stopped = status.files.find((entry) => entry.state === 'running');
      if (stopped) stopped.state = 'stopped';
      status.state = code === 'cancelled' ? 'cancelled' : 'failed';
      status.error =
        code === 'cancelled' ? null : { code, message: MESSAGES[code], fileName: status.fileName };
      options.log(
        'warn',
        `ComfyUI model download stopped (${code}): ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      status.bytesPerSecond = 0;
      status.finishedAt = new Date().toISOString();
      publish();
    }
  }

  /** Starts the download the user confirmed in the setup dialog; progress comes as events. */
  async function start(providerId: string, installId: string) {
    if (preparing || job?.status.state === 'running') throw new ComfyModelDownloadError('busy');
    const abort = new AbortController();
    const run = prepareAndStart(providerId, installId, abort);
    const slot = { abort, done: run.catch(() => undefined) };
    preparing = slot;
    try {
      return await run;
    } finally {
      if (preparing === slot) preparing = null;
    }
  }

  async function prepareAndStart(providerId: string, installId: string, abort: AbortController) {
    const current = await plan(providerId, installId);
    const folder = current.folders.find((entry) => entry.installId === installId);
    if (!folder) throw new ComfyModelDownloadError('folder_unknown');
    const files = current.files.filter(
      (file) => file.state === 'missing' || file.state === 'partial',
    );
    if (files.length === 0) throw new ComfyModelDownloadError('nothing_to_download');
    const space = diskSpace(folder.path);
    if (space && space.freeBytes < current.downloadBytes + DISK_MARGIN_BYTES)
      throw new ComfyModelDownloadError('disk_full');
    // URL, size and SHA-256 come from the provider's own pins, never from the client.
    const queue = files.map((file) => {
      const target = targetOf(folder.path, file.directory, file.name);
      if (!target) throw new ComfyModelDownloadError('folder_unknown');
      return { target, url: file.url!, size: file.size!, sha256: file.sha256! };
    });
    const status: ComfyModelDownloadStatus = {
      providerId,
      folder: folder.path,
      state: 'running',
      files: files.map((file) => ({
        name: file.name,
        directory: file.directory,
        size: file.size!,
        state: 'queued',
      })),
      fileName: null,
      bytesDone: 0,
      totalBytes: files.reduce((sum, file) => sum + file.size!, 0),
      bytesPerSecond: 0,
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    job = { status, abort, done: Promise.resolve() };
    options.log(
      'info',
      `the user started a ComfyUI model download: ${files.length} files into ${folder.path}`,
    );
    job.done = runDownload(status, queue, abort);
    publish();
    return status;
  }

  async function readRequest(): Promise<ComfySetupRequest | null> {
    try {
      const saved = JSON.parse(await readFile(requestPath(), 'utf8')) as {
        request?: ComfySetupRequest;
      };
      return saved.request ?? null;
    } catch {
      return null;
    }
  }

  async function writeRequest(request: ComfySetupRequest | null) {
    await mkdir(path.dirname(requestPath()), { recursive: true });
    await writeFile(requestPath(), JSON.stringify(request ? { request } : {}), 'utf8');
    publish();
  }

  /** An agent's request: Settings shows it, and only the user adds a preset or downloads. */
  async function request(input: {
    providerId?: string;
    extensionId?: string;
    presetId?: string;
    note?: string;
  }) {
    let target: ComfySetupRequest['target'];
    let label: string;
    if (input.providerId && !input.extensionId && !input.presetId) {
      label = comfyProvider(input.providerId).label;
      target = { providerId: input.providerId };
    } else if (input.extensionId && input.presetId && !input.providerId) {
      const preset = await options.presets?.readProviderPreset(input.extensionId, input.presetId);
      if (!preset)
        throw Object.assign(new Error('This preset is not available. Turn its extension on.'), {
          status: 404,
          code: 'provider_preset_unavailable',
          text: serverText('custom.presetUnavailable'),
        });
      label = preset.descriptor.label;
      target = { extensionId: input.extensionId, presetId: input.presetId };
    } else
      throw Object.assign(new Error('Send providerId, or extensionId and presetId.'), {
        status: 400,
        code: 'invalid_arguments',
      });
    const next: ComfySetupRequest = {
      id: `csr_${crypto.randomUUID().slice(0, 12)}`,
      target,
      label,
      note: input.note?.trim().slice(0, 300) || null,
      requestedAt: new Date().toISOString(),
    };
    await writeRequest(next);
    options.log(
      'info',
      `an agent asked to set up the ComfyUI provider ${label}; waiting for the user`,
    );
    return next;
  }

  async function dismissRequest(id: string) {
    const current = await readRequest();
    if (!current || current.id !== id)
      throw Object.assign(new Error('That request is gone.'), {
        status: 404,
        code: 'request_not_found',
        text: serverText('comfyLaunch.request_not_found'),
      });
    await writeRequest(null);
  }

  return {
    plan,
    list,
    start,
    async cancel() {
      const waiting = preparing;
      waiting?.abort.abort();
      job?.abort.abort();
      // The answer comes after the partial file is removed and the state has settled.
      await waiting?.done;
      const current = job;
      await current?.done;
      return current?.status ?? null;
    },
    status: () => job?.status ?? null,
    request,
    readRequest,
    dismissRequest,
    /** The models folder of an install, for Open folder; never a path from the client. */
    async folderOf(providerId: string, installId: string) {
      const folders = await foldersFor(comfyProvider(providerId).baseUrl);
      const folder = folders.find((entry) => entry.installId === installId);
      if (!folder) throw new ComfyModelDownloadError('folder_unknown');
      return folder.path;
    },
  };
}

export type ComfyModelDownloads = ReturnType<typeof createComfyModelDownloads>;
