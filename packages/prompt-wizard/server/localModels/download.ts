// Safe download of one catalog file (plan 6.2): HTTPS to the catalog hosts only, redirects only to
// their CDNs, `<name>.part` with Range to resume, SHA-256 while it downloads, and an atomic rename
// only when size and hash match the catalog.
import { createHash, type Hash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { isAllowedDownloadHost } from './catalog';
import { runCommand, type CommandRunner } from './hardware';

export type DownloadErrorCode =
  | 'host_not_allowed'
  | 'http_error'
  | 'mismatch'
  | 'cancelled'
  | 'network'
  | 'archive_unsafe'
  | 'archive_failed'
  | 'engine_version';

/** English text for the log and the API; the UI translates the code. */
const MESSAGES: Record<DownloadErrorCode, string> = {
  host_not_allowed: 'The download went to a host outside the catalog.',
  http_error: 'The download source answered with an error.',
  mismatch: 'The file does not match the source.',
  cancelled: 'The download was cancelled.',
  network: 'The download was interrupted.',
  archive_unsafe: 'The engine archive has an unsafe path.',
  archive_failed: 'The engine archive could not be extracted.',
  engine_version: 'The installed engine does not report the catalog build.',
};

export class DownloadError extends Error {
  constructor(
    readonly code: DownloadErrorCode,
    detail?: string,
  ) {
    super(detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code]);
    this.name = 'DownloadError';
  }
}

export interface DownloadProgress {
  phase: 'checking' | 'downloading';
  bytesDone: number;
  totalBytes: number;
}

export interface DownloadFileOptions {
  url: string;
  /** Final path. The partial file is `<target>.part` in the same folder. */
  target: string;
  size: number;
  sha256: string;
  signal: AbortSignal;
  onProgress?: (progress: DownloadProgress) => void;
  /** Tests point this at a local server; production keeps the catalog hosts. */
  isAllowedUrl?: (url: URL, redirect: boolean) => boolean;
  fetchImpl?: typeof fetch;
}

const MAX_REDIRECTS = 5;
const PROGRESS_INTERVAL_MS = 250;
const READ_CHUNK = 4 * 1024 * 1024;

export const partialPath = (target: string) => `${target}.part`;

/** Hashes the first `limit` bytes of a file (all of it without a limit). */
export async function hashFile(
  file: string,
  options: {
    signal?: AbortSignal;
    onBytes?: (bytes: number) => void;
    hash?: Hash;
    limit?: number;
  } = {},
): Promise<{ sha256: string; bytes: number; hash: Hash }> {
  const hash = options.hash ?? createHash('sha256');
  let bytes = 0;
  if (options.limit === 0) return { sha256: '', bytes, hash };
  const stream = createReadStream(file, {
    highWaterMark: READ_CHUNK,
    ...(options.limit !== undefined ? { end: options.limit - 1 } : {}),
  });
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      if (options.signal?.aborted) throw new DownloadError('cancelled');
      hash.update(chunk);
      bytes += chunk.length;
      options.onBytes?.(bytes);
    }
  } finally {
    stream.destroy();
  }
  // Only a full read is digested: a resume keeps feeding the same hash.
  return { sha256: options.limit === undefined ? hash.copy().digest('hex') : '', bytes, hash };
}

async function fileSize(file: string): Promise<number | null> {
  try {
    return (await stat(file)).size;
  } catch {
    return null;
  }
}

/** Follows redirects by hand so every hop is checked against the allowed hosts. */
async function request(
  url: string,
  headers: Record<string, string>,
  options: DownloadFileOptions,
): Promise<Response> {
  const allowed = options.isAllowedUrl ?? isAllowedDownloadHost;
  const fetchImpl = options.fetchImpl ?? fetch;
  let current = new URL(url);
  if (!allowed(current, false)) throw new DownloadError('host_not_allowed', current.hostname);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let response: Response;
    try {
      response = await fetchImpl(current, {
        headers,
        redirect: 'manual',
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal.aborted) throw new DownloadError('cancelled');
      throw new DownloadError('network', error instanceof Error ? error.name : undefined);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => undefined);
      if (!location) throw new DownloadError('http_error', `HTTP ${response.status}`);
      current = new URL(location, current);
      if (!allowed(current, true)) throw new DownloadError('host_not_allowed', current.hostname);
      continue;
    }
    return response;
  }
  throw new DownloadError('http_error', 'too many redirects');
}

/**
 * Downloads one file to `<target>.part`, resuming what is there, and renames it to `target` only
 * when size and SHA-256 match. A mismatch deletes the partial file; a cancel keeps it.
 */
export async function downloadVerifiedFile(options: DownloadFileOptions): Promise<void> {
  const part = partialPath(options.target);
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

  // Resume: hash what is already there first, so the final hash covers every byte.
  let hash = createHash('sha256');
  if (existing > 0) {
    report({ phase: 'checking', bytesDone: 0, totalBytes: existing }, true);
    ({ hash } = await hashFile(part, {
      signal: options.signal,
      limit: existing,
      onBytes: (bytes) => report({ phase: 'checking', bytesDone: bytes, totalBytes: existing }),
    }));
  }

  let written = existing;
  if (existing < options.size) {
    const response = await request(
      options.url,
      existing > 0 ? { Range: `bytes=${existing}-` } : {},
      options,
    );
    let append = false;
    if (response.status === 206 && existing > 0) {
      const range = /^bytes (\d+)-/.exec(response.headers.get('content-range') ?? '');
      append = Boolean(range && Number(range[1]) === existing);
    } else if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      throw new DownloadError('http_error', `HTTP ${response.status}`);
    }
    if (!append) {
      // The server ignored Range: start over from byte 0.
      hash = createHash('sha256');
      written = 0;
    }
    const handle = await open(part, append ? 'a' : 'w');
    try {
      const reader = response.body?.getReader();
      if (!reader) throw new DownloadError('network', 'empty body');
      for (;;) {
        let chunk: Awaited<ReturnType<typeof reader.read>>;
        try {
          chunk = await reader.read();
        } catch (error) {
          if (options.signal.aborted) throw new DownloadError('cancelled');
          throw new DownloadError('network', error instanceof Error ? error.name : undefined);
        }
        if (chunk.done) break;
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
    report({ phase: 'downloading', bytesDone: written, totalBytes: options.size }, true);
  }
  if (options.signal.aborted) throw new DownloadError('cancelled');
  if (written < options.size) throw new DownloadError('network', 'the source ended early');
  const digest = hash.digest('hex');
  if (written !== options.size || digest !== options.sha256) {
    await rm(part, { force: true });
    throw new DownloadError('mismatch');
  }
  await rename(part, options.target);
}

/** Checks size and SHA-256 of a file that is already on disk. */
export async function verifyExistingFile(
  file: string,
  expected: { size: number; sha256: string },
  options: { signal?: AbortSignal; onBytes?: (bytes: number) => void } = {},
): Promise<boolean> {
  if ((await fileSize(file)) !== expected.size) return false;
  const { sha256 } = await hashFile(file, options);
  return sha256 === expected.sha256;
}

function tarPath(): string {
  return process.platform === 'win32'
    ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';
}

/** An archive entry may only name a relative path inside the target folder. */
export function isSafeArchiveEntry(entry: string): boolean {
  if (!entry || entry.includes('\0')) return false;
  const normalized = entry.replaceAll('\\', '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return false;
  return !normalized.split('/').some((part) => part === '..');
}

/** Lists, checks and extracts a verified zip with Windows' own `tar.exe` (no new dependency). */
export async function extractArchive(
  archive: string,
  targetDir: string,
  run: CommandRunner = runCommand,
): Promise<void> {
  const listing = await run(tarPath(), ['-tf', archive], 60_000);
  if (listing.code !== 0) throw new DownloadError('archive_failed', 'list');
  const entries = listing.stdout.split(/\r?\n/).filter(Boolean);
  if (entries.length === 0) throw new DownloadError('archive_failed', 'empty');
  const unsafe = entries.find((entry) => !isSafeArchiveEntry(entry));
  if (unsafe) throw new DownloadError('archive_unsafe', unsafe.slice(0, 120));
  await mkdir(targetDir, { recursive: true });
  const extracted = await run(tarPath(), ['-xf', archive, '-C', targetDir], 300_000);
  if (extracted.code !== 0) throw new DownloadError('archive_failed', 'extract');
}

/** `llama-server --version` must name the catalog build (`build 13007` for `b13007`). */
export async function checkEngineVersion(
  executable: string,
  build: string,
  run: CommandRunner = runCommand,
): Promise<string> {
  // llama-server prints its version on stderr.
  const { stdout, stderr } = await run(executable, ['--version'], 30_000);
  const number = build.replace(/^b/, '');
  const line =
    `${stderr}\n${stdout}`.split(/\r?\n/).find((entry) => /\bbuild\s+\d+/.test(entry)) ?? '';
  if (!new RegExp(`\\bbuild\\s+${number}\\b`).test(line))
    throw new DownloadError('engine_version', line.slice(0, 120) || 'no version');
  return line.trim();
}
