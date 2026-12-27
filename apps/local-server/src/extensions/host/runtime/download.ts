// Verified download of one runtime catalog file (ADR 0016 → `ctx.runtime`): HTTPS to the catalog
// hosts only, every redirect checked, `<name>.part` with Range to resume, SHA-256 while it streams,
// and a rename only when size and hash match. Only the host downloads files.
import { spawn } from 'node:child_process';
import { createHash, type Hash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, mkdir, open, rename, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { withDownloadIdleLimit } from '../../../downloadIdle';
import { RuntimeError } from './errors';

/** Hosts a runtime file may come from, and the CDNs their downloads may redirect to. */
const DOWNLOAD_HOSTS = ['huggingface.co', 'github.com'];
const REDIRECT_HOSTS = ['objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
const REDIRECT_HOST_SUFFIXES = ['.hf.co', '.huggingface.co'];

export function isAllowedRuntimeUrl(url: URL, redirect: boolean): boolean {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  if (host === 'registry.npmjs.org') return !redirect;
  if (DOWNLOAD_HOSTS.includes(host)) return true;
  if (!redirect) return false;
  return (
    REDIRECT_HOSTS.includes(host) || REDIRECT_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}

export interface DownloadProgress {
  phase: 'checking' | 'downloading';
  bytesDone: number;
  totalBytes: number;
}

export interface DownloadFileOptions {
  url: string;
  target: string;
  size: number;
  sha256: string;
  signal: AbortSignal;
  onProgress?: (progress: DownloadProgress) => void;
  /** The partial file, `<target>.part` by default. Studio resumes from it. */
  partPath?: string;
  /** Never replace a file at `target`: the verified file only takes a free name. */
  exclusive?: boolean;
  /** Test seams: a local server instead of the catalog hosts. */
  isAllowedUrl?: (url: URL, redirect: boolean) => boolean;
  fetchImpl?: typeof fetch;
}

const MAX_REDIRECTS = 5;
const PROGRESS_INTERVAL_MS = 500;

async function fileSize(file: string) {
  try {
    return (await stat(file)).size;
  } catch {
    return null;
  }
}

export async function hashPrefix(file: string, limit: number, signal: AbortSignal): Promise<Hash> {
  const hash = createHash('sha256');
  if (limit === 0) return hash;
  const stream = createReadStream(file, { end: limit - 1, highWaterMark: 4 * 1024 * 1024 });
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      if (signal.aborted) throw new RuntimeError('cancelled');
      hash.update(chunk);
    }
  } finally {
    stream.destroy();
  }
  return hash;
}

async function request(
  url: string,
  headers: Record<string, string>,
  options: DownloadFileOptions,
  signal: AbortSignal,
) {
  const allowed = options.isAllowedUrl ?? isAllowedRuntimeUrl;
  const fetchImpl = options.fetchImpl ?? fetch;
  let current = new URL(url);
  if (!allowed(current, false)) throw new RuntimeError('host_not_allowed', current.hostname);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let response: Response;
    try {
      response = await fetchImpl(current, { headers, redirect: 'manual', signal });
    } catch (error) {
      if (options.signal.aborted) throw new RuntimeError('cancelled');
      throw new RuntimeError('network', error instanceof Error ? error.name : undefined);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => undefined);
      if (!location) throw new RuntimeError('http_error', `HTTP ${response.status}`);
      current = new URL(location, current);
      if (!allowed(current, true)) throw new RuntimeError('host_not_allowed', current.hostname);
      continue;
    }
    return response;
  }
  throw new RuntimeError('http_error', 'too many redirects');
}

/** An `exclusive` download found a file at its target; the verified part stays for the caller. */
export class TargetExistsError extends Error {
  constructor(readonly target: string) {
    super('A file with that name is already there.');
    this.name = 'TargetExistsError';
  }
}

/** Moves the verified file into place; `exclusive` throws `TargetExistsError` instead of replacing. */
async function finish(part: string, target: string, exclusive: boolean) {
  if (!exclusive) return rename(part, target);
  try {
    // A hard link fails when the name is taken, so a file that appeared meanwhile stays as it is.
    await link(part, target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') throw new TargetExistsError(target);
    // Drives without hard links (FAT, exFAT): check the name, then rename.
    if ((await fileSize(target)) !== null) throw new TargetExistsError(target);
    return rename(part, target);
  }
  await rm(part, { force: true });
}

/** Downloads to `<target>.part`, resuming what is there; renames only when size and hash match. */
export async function downloadVerifiedFile(options: DownloadFileOptions): Promise<void> {
  const part = options.partPath ?? `${options.target}.part`;
  await mkdir(path.dirname(options.target), { recursive: true });
  let existing = (await fileSize(part)) ?? 0;
  if (existing > options.size) {
    await rm(part, { force: true });
    existing = 0;
  }
  let lastReport = 0;
  const report = (progress: DownloadProgress, force = false) => {
    const now = Date.now();
    if (!force && now - lastReport < PROGRESS_INTERVAL_MS) return;
    lastReport = now;
    options.onProgress?.(progress);
  };
  if (existing > 0) report({ phase: 'checking', bytesDone: 0, totalBytes: existing }, true);
  let hash = await hashPrefix(part, existing, options.signal);
  let written = existing;
  if (existing < options.size) {
    await withDownloadIdleLimit(async (timeout, progress) => {
      const signal = AbortSignal.any([options.signal, timeout]);
      let response = await request(
        options.url,
        existing > 0 ? { Range: `bytes=${existing}-` } : {},
        options,
        signal,
      );
      if (existing > 0 && response.status === 416) {
        await response.body?.cancel().catch(() => undefined);
        // The host rejected this offset. Try once from zero, keeping the part until a 200.
        response = await request(options.url, {}, options, signal);
        existing = 0;
      }
      let append = false;
      if (response.status === 206 && existing > 0) {
        const range = /^bytes (\d+)-/.exec(response.headers.get('content-range') ?? '');
        append = Boolean(range && Number(range[1]) === existing);
      } else if (response.status !== 200) {
        await response.body?.cancel().catch(() => undefined);
        throw new RuntimeError('http_error', `HTTP ${response.status}`);
      }
      if (!append) {
        hash = createHash('sha256');
        written = 0;
      }
      const handle = await open(part, append ? 'a' : 'w');
      try {
        const reader = response.body?.getReader();
        if (!reader) throw new RuntimeError('network', 'empty body');
        for (;;) {
          let chunk: Awaited<ReturnType<typeof reader.read>>;
          try {
            chunk = await reader.read();
          } catch (error) {
            if (options.signal.aborted) throw new RuntimeError('cancelled');
            throw new RuntimeError('network', error instanceof Error ? error.name : undefined);
          }
          if (chunk.done) break;
          progress();
          if (written + chunk.value.length > options.size) {
            await reader.cancel().catch(() => undefined);
            written += chunk.value.length;
            break;
          }
          await handle.write(chunk.value);
          hash.update(chunk.value);
          written += chunk.value.length;
          report({ phase: 'downloading', bytesDone: written, totalBytes: options.size });
        }
      } finally {
        await handle.close();
      }
    });
    report({ phase: 'downloading', bytesDone: written, totalBytes: options.size }, true);
  }
  if (options.signal.aborted) throw new RuntimeError('cancelled');
  if (written < options.size) throw new RuntimeError('network', 'the source ended early');
  if (written !== options.size || hash.digest('hex') !== options.sha256) {
    await rm(part, { force: true });
    throw new RuntimeError('mismatch');
  }
  await finish(part, options.target, options.exclusive ?? false);
}

export function engineEnvironment(executable: string) {
  const engineDir = path.dirname(executable);
  const env: Record<string, string> = {
    PATH: engineDir,
    TEMP: os.tmpdir(),
    TMP: os.tmpdir(),
    TMPDIR: os.tmpdir(),
  };
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  if (process.platform === 'linux') env.LD_LIBRARY_PATH = engineDir;
  return env;
}

export function runCommand(
  file: string,
  args: string[],
  timeoutMs: number,
  options?: { signal?: AbortSignal; env: Record<string, string> },
) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(file, args, {
      ...options,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on(
      'data',
      (chunk: Buffer) => (stdout = (stdout + chunk.toString()).slice(-65536)),
    );
    child.stderr.on(
      'data',
      (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-65536)),
    );
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ code: null, stdout, stderr });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

const tarPath = () =>
  process.platform === 'win32'
    ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';

/** An archive entry may only name a relative path inside the target folder. */
export function isSafeArchiveEntry(entry: string): boolean {
  if (!entry || entry.includes('\0')) return false;
  const normalized = entry.replaceAll('\\', '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return false;
  return !normalized.split('/').some((part) => part === '..');
}

/** Lists, checks and extracts a verified zip or tar.gz with the system `tar` (no new dependency). */
export async function extractArchive(archive: string, targetDir: string): Promise<void> {
  const listing = await runCommand(tarPath(), ['-tf', archive], 60_000);
  if (listing.code !== 0) throw new RuntimeError('archive_failed', 'list');
  const entries = listing.stdout.split(/\r?\n/).filter(Boolean);
  if (entries.length === 0) throw new RuntimeError('archive_failed', 'empty');
  const unsafe = entries.find((entry) => !isSafeArchiveEntry(entry));
  if (unsafe) throw new RuntimeError('archive_unsafe', unsafe.slice(0, 120));
  await mkdir(targetDir, { recursive: true });
  const extracted = await runCommand(tarPath(), ['-xf', archive, '-C', targetDir], 300_000);
  if (extracted.code !== 0) throw new RuntimeError('archive_failed', 'extract');
}

/**
 * Read the largest device's total and free memory together. A CPU build lists none.
 */
export async function readGraphicsMemory(executable: string, signal?: AbortSignal) {
  const { stdout, stderr } = await runCommand(executable, ['--list-devices'], 30_000, {
    signal,
    env: engineEnvironment(executable),
  });
  let largest: { totalMiB: number; freeMiB: number } | null = null;
  for (const match of `${stdout}\n${stderr}`.matchAll(
    /^\s*\S+:.*\((\d+) MiB, (\d+) MiB free\)\s*$/gm,
  )) {
    const totalMiB = Number(match[1]);
    const freeMiB = Number(match[2]);
    if (!largest || totalMiB > largest.totalMiB) largest = { totalMiB, freeMiB };
  }
  return largest;
}

/** `llama-server --version` must name the catalog build (`build 13007` for `b13007`). */
export async function checkEngineVersion(executable: string, build: string): Promise<void> {
  const { stdout, stderr } = await runCommand(executable, ['--version'], 30_000, {
    env: engineEnvironment(executable),
  });
  const number = build.replace(/^b/, '');
  if (!new RegExp(`\\bbuild\\s+${number}\\b`).test(`${stderr}\n${stdout}`))
    throw new RuntimeError('engine_version');
}
