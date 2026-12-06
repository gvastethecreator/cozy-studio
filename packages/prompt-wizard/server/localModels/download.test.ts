import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isAllowedDownloadHost } from './catalog';
import { DownloadError, downloadVerifiedFile, isSafeArchiveEntry, partialPath } from './download';

const content = Buffer.alloc(256 * 1024, 7).map((_, index) => index % 251);
const sha256 = createHash('sha256').update(content).digest('hex');

let server: Server;
let base: string;
let dir: string;
/** Cut the first full response after this many bytes. */
let cutAfter: number | null = null;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'pw-download-'));
  cutAfter = null;
  server = createServer((request, response) => {
    if (request.url === '/redirect-evil') {
      response.writeHead(302, { Location: 'http://evil.invalid/file' });
      return response.end();
    }
    if (request.url === '/redirect-ok') {
      response.writeHead(302, { Location: '/file' });
      return response.end();
    }
    const range = /^bytes=(\d+)-$/.exec(request.headers.range ?? '');
    const start = range ? Number(range[1]) : 0;
    if (range) {
      response.writeHead(206, {
        'Content-Range': `bytes ${start}-${content.length - 1}/${content.length}`,
        'Content-Length': content.length - start,
      });
      return response.end(content.subarray(start));
    }
    response.writeHead(200, { 'Content-Length': content.length });
    if (cutAfter !== null) {
      response.write(content.subarray(0, cutAfter));
      cutAfter = null;
      // Wait for the bytes to leave before the cut.
      setTimeout(() => response.destroy(), 50);
      return;
    }
    response.end(content);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(dir, { recursive: true, force: true });
});

// The test server stands in for the catalog hosts; any other host is still refused.
const allowLocal = (url: URL) => url.hostname === '127.0.0.1';

const download = (
  target: string,
  overrides: Partial<Parameters<typeof downloadVerifiedFile>[0]> = {},
) =>
  downloadVerifiedFile({
    url: `${base}/file`,
    target,
    size: content.length,
    sha256,
    signal: new AbortController().signal,
    isAllowedUrl: allowLocal,
    ...overrides,
  });

describe('downloadVerifiedFile', () => {
  it('resumes a cut download with Range and renames only after the hash matches', async () => {
    const target = path.join(dir, 'model.gguf');
    cutAfter = 100 * 1024;
    await expect(download(target)).rejects.toBeInstanceOf(DownloadError);
    expect(existsSync(target)).toBe(false);
    expect(readFileSync(partialPath(target)).length).toBeGreaterThan(0);

    const phases = new Set<string>();
    await download(target, { onProgress: (progress) => phases.add(progress.phase) });
    expect(phases.has('checking')).toBe(true);
    expect(readFileSync(target).equals(content)).toBe(true);
    expect(existsSync(partialPath(target))).toBe(false);
  });

  it('deletes the partial file when the hash or the size does not match the catalog', async () => {
    const target = path.join(dir, 'bad.gguf');
    await expect(download(target, { sha256: '0'.repeat(64) })).rejects.toMatchObject({
      code: 'mismatch',
    });
    await expect(download(target, { size: content.length - 1 })).rejects.toMatchObject({
      code: 'mismatch',
    });
    expect(existsSync(partialPath(target))).toBe(false);
    expect(existsSync(target)).toBe(false);
  });

  it('refuses a redirect to a host outside the allowed list and follows an allowed one', async () => {
    const target = path.join(dir, 'redirect.gguf');
    await expect(download(target, { url: `${base}/redirect-evil` })).rejects.toMatchObject({
      code: 'host_not_allowed',
    });
    await download(target, { url: `${base}/redirect-ok` });
    expect(readFileSync(target).equals(content)).toBe(true);
  });

  it('keeps the partial file when the download is cancelled', async () => {
    const target = path.join(dir, 'cancel.gguf');
    writeFileSync(partialPath(target), content.subarray(0, 1000));
    const control = new AbortController();
    control.abort();
    await expect(download(target, { signal: control.signal })).rejects.toMatchObject({
      code: 'cancelled',
    });
    expect(readFileSync(partialPath(target)).length).toBe(1000);
  });
});

describe('catalog hosts and archive paths', () => {
  it('allows HTTPS to the catalog hosts and their CDNs only', () => {
    expect(isAllowedDownloadHost(new URL('https://huggingface.co/x'), false)).toBe(true);
    expect(isAllowedDownloadHost(new URL('https://us.aws.cdn.hf.co/x'), false)).toBe(false);
    expect(isAllowedDownloadHost(new URL('https://us.aws.cdn.hf.co/x'), true)).toBe(true);
    expect(
      isAllowedDownloadHost(new URL('https://release-assets.githubusercontent.com/x'), true),
    ).toBe(true);
    expect(isAllowedDownloadHost(new URL('http://huggingface.co/x'), false)).toBe(false);
    expect(isAllowedDownloadHost(new URL('https://evil.example/x'), true)).toBe(false);
    expect(isAllowedDownloadHost(new URL('https://hf.co.evil.example/x'), true)).toBe(false);
  });

  it('rejects absolute and parent paths in the engine archive', () => {
    expect(isSafeArchiveEntry('llama-server.exe')).toBe(true);
    expect(isSafeArchiveEntry('lib/ggml.dll')).toBe(true);
    expect(isSafeArchiveEntry('../evil.dll')).toBe(false);
    expect(isSafeArchiveEntry('a\\..\\..\\evil.dll')).toBe(false);
    expect(isSafeArchiveEntry('/etc/evil')).toBe(false);
    expect(isSafeArchiveEntry('C:/Windows/evil.dll')).toBe(false);
  });
});
