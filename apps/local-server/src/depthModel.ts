// The shared local depth model (Parallax, Relight): one pinned ONNX file that Studio downloads only after
// the user clicks Download, into the folder the user chose. HTTPS to Hugging Face only, redirects
// only to its CDN, SHA-256 while it downloads, and an atomic rename only when size and hash match.
// The browser runs the model; this service only stores and serves the verified file.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DEPTH_MODEL,
  depthModelUrl,
  type DepthModelErrorCode,
  type DepthModelStatus,
} from '../../../packages/shared/src/depthModel';
import { resolveLibraryPathFromRoot } from './library';

const MESSAGES: Record<DepthModelErrorCode, string> = {
  host_not_allowed: 'The download went to a host outside Hugging Face.',
  http_error: 'The download source answered with an error.',
  mismatch: 'The file does not match the pinned model.',
  network: 'The download was interrupted.',
  cancelled: 'The download was cancelled.',
  folder_invalid: 'Choose an absolute folder on this computer.',
};

export class DepthModelError extends Error {
  constructor(
    readonly code: DepthModelErrorCode,
    detail?: string,
  ) {
    super(detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code]);
    this.name = 'DepthModelError';
  }
}

const MAX_REDIRECTS = 5;

/** The first request goes to huggingface.co; its redirects may only reach the hf.co CDN. */
export function isAllowedDepthModelHost(url: URL, redirect: boolean) {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  if (host === 'huggingface.co') return true;
  return redirect && host.endsWith('.hf.co');
}

/** Absolute local folders only: no relative paths and no network shares or device paths. */
export function normalizeDepthModelFolder(folder: string) {
  const trimmed = folder.trim();
  if (!trimmed || trimmed.includes('\0') || !path.isAbsolute(trimmed))
    throw new DepthModelError('folder_invalid');
  if (/^[\\/]{2}/.test(trimmed)) throw new DepthModelError('folder_invalid');
  return path.resolve(trimmed);
}

async function fileSize(file: string) {
  try {
    return (await stat(file)).size;
  } catch {
    return null;
  }
}

async function sha256File(file: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file) as AsyncIterable<Buffer>) hash.update(chunk);
  return hash.digest('hex');
}

interface DepthModelServiceOptions {
  readLibraryDir: () => string;
  fetchImpl?: typeof fetch;
  isAllowedUrl?: (url: URL, redirect: boolean) => boolean;
  logger?: (level: 'info' | 'warn', area: string, message: string) => void;
}

export function createDepthModelService(options: DepthModelServiceOptions) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const allowed = options.isAllowedUrl ?? isAllowedDepthModelHost;
  let download: {
    controller: AbortController;
    bytesDone: number;
    done: Promise<void>;
  } | null = null;
  let lastError: DepthModelStatus['error'] = null;
  /** The verified file path, so a serve hashes the file once per start. */
  let verifiedPath: string | null = null;

  const configPath = () =>
    resolveLibraryPathFromRoot(options.readLibraryDir(), 'state', 'depth-model.json');
  const defaultFolder = () => path.join(options.readLibraryDir(), '.studio', 'models', 'depth');

  async function readFolder() {
    try {
      const saved = JSON.parse(await readFile(configPath(), 'utf8')) as { folder?: unknown };
      if (typeof saved.folder === 'string') return normalizeDepthModelFolder(saved.folder);
    } catch {
      /* No saved folder, or an unreadable one: use the default. */
    }
    return defaultFolder();
  }

  const modelPath = async () => path.join(await readFolder(), DEPTH_MODEL.fileName);

  async function status(): Promise<DepthModelStatus> {
    const folder = await readFolder();
    const size = await fileSize(path.join(folder, DEPTH_MODEL.fileName));
    const state = download
      ? 'downloading'
      : size === DEPTH_MODEL.size
        ? 'ready'
        : lastError
          ? 'failed'
          : 'missing';
    return {
      model: {
        id: DEPTH_MODEL.id,
        label: DEPTH_MODEL.label,
        license: DEPTH_MODEL.license,
        size: DEPTH_MODEL.size,
      },
      folder,
      defaultFolder: defaultFolder(),
      state,
      bytesDone: download?.bytesDone ?? (state === 'ready' ? DEPTH_MODEL.size : 0),
      error: state === 'failed' ? lastError : null,
    };
  }

  async function setFolder(folder: string | null) {
    if (download) throw new DepthModelError('cancelled', 'a download is running');
    const next = folder === null ? null : normalizeDepthModelFolder(folder);
    await mkdir(path.dirname(configPath()), { recursive: true });
    await writeFile(configPath(), JSON.stringify(next ? { folder: next } : {}), 'utf8');
    verifiedPath = null;
    lastError = null;
    return status();
  }

  async function request(url: string, signal: AbortSignal) {
    let current = new URL(url);
    if (!allowed(current, false)) throw new DepthModelError('host_not_allowed');
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      let response: Response;
      try {
        response = await fetchImpl(current, { redirect: 'manual', signal });
      } catch (error) {
        if (signal.aborted) throw new DepthModelError('cancelled');
        throw new DepthModelError('network', error instanceof Error ? error.name : undefined);
      }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => undefined);
        if (!location) throw new DepthModelError('http_error', `HTTP ${response.status}`);
        current = new URL(location, current);
        if (!allowed(current, true))
          throw new DepthModelError('host_not_allowed', current.hostname);
        continue;
      }
      if (response.status !== 200) {
        await response.body?.cancel().catch(() => undefined);
        throw new DepthModelError('http_error', `HTTP ${response.status}`);
      }
      return response;
    }
    throw new DepthModelError('http_error', 'too many redirects');
  }

  async function runDownload(target: string, controller: AbortController) {
    const part = `${target}.part`;
    await mkdir(path.dirname(target), { recursive: true });
    const response = await request(depthModelUrl(), controller.signal);
    const reader = response.body?.getReader();
    if (!reader) throw new DepthModelError('network', 'empty body');
    const hash = createHash('sha256');
    let written = 0;
    const handle = await open(part, 'w');
    try {
      for (;;) {
        let chunk: Awaited<ReturnType<typeof reader.read>>;
        try {
          chunk = await reader.read();
        } catch {
          if (controller.signal.aborted) throw new DepthModelError('cancelled');
          throw new DepthModelError('network');
        }
        if (chunk.done) break;
        written += chunk.value.length;
        if (written > DEPTH_MODEL.size) {
          await reader.cancel().catch(() => undefined);
          break;
        }
        await handle.write(chunk.value);
        hash.update(chunk.value);
        if (download) download.bytesDone = written;
      }
    } finally {
      await handle.close();
    }
    if (controller.signal.aborted) throw new DepthModelError('cancelled');
    if (written !== DEPTH_MODEL.size || hash.digest('hex') !== DEPTH_MODEL.sha256) {
      await rm(part, { force: true });
      throw new DepthModelError('mismatch');
    }
    await rename(part, target);
    verifiedPath = target;
  }

  /** Starts the download in the background; the caller reads progress with `status`. */
  async function startDownload() {
    if (download) return status();
    // Taken before the first `await`: a double click or a second tab starts one download.
    const controller = new AbortController();
    const finished = Promise.withResolvers<void>();
    download = { controller, bytesDone: 0, done: finished.promise };
    let target: string;
    try {
      target = await modelPath();
      if ((await fileSize(target)) === DEPTH_MODEL.size) {
        download = null;
        finished.resolve();
        return status();
      }
    } catch (error) {
      download = null;
      finished.resolve();
      throw error;
    }
    lastError = null;
    void runDownload(target, controller)
      .catch(async (error: unknown) => {
        await rm(`${target}.part`, { force: true }).catch(() => undefined);
        const coded = error instanceof DepthModelError ? error : new DepthModelError('network');
        lastError =
          coded.code === 'cancelled' ? null : { code: coded.code, message: coded.message };
        options.logger?.('warn', 'depth-model', `depth model download failed: ${coded.code}`);
      })
      .finally(() => {
        download = null;
        finished.resolve();
      });
    return status();
  }

  async function cancelDownload() {
    const current = download;
    current?.controller.abort();
    // The answer comes after the partial file is removed, so Remove and Folder work at once.
    await current?.done;
    return status();
  }

  async function removeModel() {
    if (download) throw new DepthModelError('cancelled', 'a download is running');
    await rm(await modelPath(), { force: true });
    verifiedPath = null;
    lastError = null;
    return status();
  }

  /** The verified model file, or null. The first read in a start checks the SHA-256. */
  async function readVerifiedModelPath() {
    if (download) return null;
    const target = await modelPath();
    if ((await fileSize(target)) !== DEPTH_MODEL.size) return null;
    if (verifiedPath === target) return target;
    if ((await sha256File(target)) !== DEPTH_MODEL.sha256) return null;
    verifiedPath = target;
    return target;
  }

  return { status, setFolder, startDownload, cancelDownload, removeModel, readVerifiedModelPath };
}

export type DepthModelService = ReturnType<typeof createDepthModelService>;
