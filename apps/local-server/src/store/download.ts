import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, open, readdir, readFile, rm, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import type { SignedArchive } from '../../../../packages/shared/src/store';
import { storeStatusError } from './client';
import { StoreError } from './errors';

const IDLE_MS = 30_000;
const RETRY_WAITS_MS = [500, 2_000, 5_000];
/** Room for the archive, its unpacked copy and the previous version during the swap. */
const SPACE_MARGIN_BYTES = 64 * 1024 * 1024;

export interface DownloadOptions {
  file: SignedArchive;
  /** The unfinished file, kept between attempts and restarts. */
  part: string;
  /** Opens the remote bytes from `start`. It runs again, with a new permission, after a break. */
  open: (start: number, signal: AbortSignal) => Promise<Response>;
  signal: AbortSignal;
  onProgress?: (received: number) => void;
  waits?: readonly number[];
}

const sizeOf = async (file: string) => (existsSync(file) ? (await stat(file)).size : 0);

export function partPath(dir: string, extensionId: string, file: SignedArchive) {
  return path.join(dir, `${extensionId}.${file.sha256.slice(0, 32)}.part`);
}

/** Removes unfinished files: all of them, or those of one pack except the ones in `keep`. */
export async function clearParts(dir: string, extensionId?: string, keep: readonly string[] = []) {
  if (!existsSync(dir)) return;
  await Promise.all(
    (await readdir(dir))
      .filter((name) => name.endsWith('.part'))
      .filter((name) => !extensionId || name.startsWith(`${extensionId}.`))
      .map((name) => path.join(dir, name))
      .filter((file) => !keep.includes(file))
      .map((file) => rm(file, { force: true })),
  );
}

export async function assertSpace(dir: string, bytes: number) {
  await mkdir(dir, { recursive: true });
  const disk = await statfs(dir).catch(() => null);
  if (disk && disk.bavail * disk.bsize < bytes * 2 + SPACE_MARGIN_BYTES)
    throw new StoreError('space', 'There is not enough free space.');
}

/** Where the answer starts, or an error when it is not the range or the file Studio asked for. */
function answerStart(response: Response, start: number, total: number) {
  if (response.status === 200) return 0;
  if (response.status !== 206) throw storeStatusError(response.status);
  if (response.headers.get('content-range') !== `bytes ${start}-${total - 1}/${total}`)
    throw new StoreError('changed', 'The store sent another part of the file.');
  return start;
}

async function receive(options: DownloadOptions) {
  const { file, part, signal, onProgress } = options;
  const start = await sizeOf(part);
  if (start >= file.bytes) return;
  const idle = new AbortController();
  let timer = setTimeout(() => idle.abort(), IDLE_MS);
  const both = AbortSignal.any([signal, idle.signal]);
  try {
    const response = await options.open(start, both);
    let position: number;
    try {
      position = answerStart(response, start, file.bytes);
    } catch (error) {
      await response.body?.cancel().catch(() => undefined);
      throw error;
    }
    const handle = await open(part, position === 0 ? 'w' : 'a');
    try {
      for await (const chunk of response.body ?? []) {
        clearTimeout(timer);
        timer = setTimeout(() => idle.abort(), IDLE_MS);
        position += chunk.byteLength;
        if (position > file.bytes) throw new StoreError('damaged', 'The file is too large.');
        await handle.write(chunk);
        onProgress?.(position);
        if (both.aborted) break;
      }
    } finally {
      await handle.close();
    }
    if (position < file.bytes) throw new StoreError('offline', 'The connection broke.');
  } catch (error) {
    if (signal.aborted) throw new StoreError('cancelled', 'Cancelled.');
    if (error instanceof StoreError && (error.code !== 'cancelled' || !idle.signal.aborted))
      throw error;
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC')
      throw new StoreError('space', 'There is not enough free space.');
    throw new StoreError('offline', 'The connection broke.');
  } finally {
    clearTimeout(timer);
  }
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });

/**
 * Downloads one signed archive, continues from the last byte after a break, and returns the bytes
 * only when their size and sha256 are the signed ones. The part file stays after a broken
 * connection, so the next call continues it, and goes away when the bytes are wrong.
 */
export async function downloadSigned(options: DownloadOptions): Promise<Buffer> {
  const { file, part, signal, waits = RETRY_WAITS_MS } = options;
  await mkdir(path.dirname(part), { recursive: true });
  if ((await sizeOf(part)) > file.bytes) await rm(part, { force: true });
  let failures = 0;
  for (;;) {
    const before = await sizeOf(part);
    options.onProgress?.(before);
    try {
      await receive(options);
      break;
    } catch (error) {
      const code = error instanceof StoreError ? error.code : 'failed';
      if (code === 'damaged') await rm(part, { force: true });
      if (code !== 'offline') throw error;
      if ((await sizeOf(part)) > before) failures = 0;
      if (failures >= waits.length) throw error;
      await wait(waits[failures], signal);
      if (signal.aborted) throw new StoreError('cancelled', 'Cancelled.');
      failures += 1;
    }
  }
  const bytes = await readFile(part);
  if (
    bytes.byteLength !== file.bytes ||
    createHash('sha256').update(bytes).digest('hex') !== file.sha256
  ) {
    await rm(part, { force: true });
    throw new StoreError('damaged', 'The file does not match its signed size and sha256.');
  }
  return bytes;
}
