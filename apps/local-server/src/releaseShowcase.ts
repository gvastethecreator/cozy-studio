import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  compareStudioVersions,
  isStableStudioVersion,
  type UpdateShowcaseRef,
} from '../../../packages/shared/src/repositoryUpdates';
import {
  parseUpdateShowcase,
  UPDATE_SHOWCASE_LIMITS,
  type UpdateShowcase,
} from '../../../packages/shared/src/updateShowcase';

/** The one asset name that holds a release's scenes. */
export const SHOWCASE_ASSET_NAME = 'Cozy-Studio-Showcase.json';
/** At most this many showcases are read, newest first, when versions were skipped. */
export const MAX_SHOWCASES = 3;
const MAX_REDIRECTS = 3;
const DIGEST = /^sha256:([a-f0-9]{64})$/i;
const CACHE_FILE = /^([a-f0-9]{64})\.json$/;
// The temporary name that `writeCache` uses, and no other `.tmp` file.
const CACHE_TEMPORARY = /^[a-f0-9]{64}\.json\.\d+\.tmp$/;

type FetchRelease = (url: string, init?: RequestInit) => Promise<Response>;

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  digest: string | null;
  size: number;
}
export interface ShowcaseSource {
  version: string;
  assets: ReleaseAsset[];
}

/** The assets of one release from the API, reduced to the fields that are used. */
export function toReleaseAssets(value: unknown): ReleaseAsset[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    const asset = item as Partial<Record<keyof ReleaseAsset, unknown>> | null;
    if (typeof asset?.name !== 'string' || typeof asset.browser_download_url !== 'string')
      return [];
    return [
      {
        name: asset.name,
        browser_download_url: asset.browser_download_url,
        digest: typeof asset.digest === 'string' ? asset.digest : null,
        size: typeof asset.size === 'number' ? asset.size : 0,
      },
    ];
  });
}

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Where a release file may come from: HTTPS, or plain HTTP to this computer when a test points
 * Studio at a local release server (`STUDIO_GITHUB_API_BASE`). The ZIP and the scenes share it.
 */
export function allowsReleaseDownloadUrl(url: URL) {
  return (
    url.protocol === 'https:' ||
    (!!process.env.STUDIO_GITHUB_API_BASE &&
      url.protocol === 'http:' &&
      LOOPBACK_HOSTS.includes(url.hostname))
  );
}

/**
 * GitHub answers an asset address with a redirect to its own storage host, so a redirect may stay
 * on the same host or go to GitHub. Any other host ends the download.
 */
function allowsRedirect(from: URL, to: URL) {
  if (!allowsReleaseDownloadUrl(to)) return false;
  if (to.host === from.host) return true;
  return (
    to.protocol === 'https:' &&
    (to.hostname === 'github.com' || to.hostname.endsWith('.githubusercontent.com'))
  );
}

/** Reads a body up to `limit` bytes. The declared length is only a hint; the bytes decide. */
async function readLimited(response: Response, limit: number) {
  if (!response.ok || !response.body) throw new Error(`the server answered ${response.status}`);
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body.cancel();
    throw new Error('the file is larger than the limit');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new Error('the file is larger than the limit');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return Buffer.concat(chunks, bytes);
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export function createReleaseShowcases({
  cacheDir,
  fetchImpl = fetch,
  timeoutMs = 10_000,
  log: writeLog = (message) => console.warn(message),
}: {
  /** The app cache folder for this feature. It never holds Library data. */
  cacheDir: string;
  fetchImpl?: FetchRelease;
  timeoutMs?: number;
  /** One line for each showcase that cannot be used. The user sees today's dialog instead. */
  log?: (message: string) => void;
}) {
  // A logger that fails (full disk, closed database) must never break a refresh.
  const log = (message: string) => {
    try {
      writeLog(message);
    } catch {
      // Nothing else can report it.
    }
  };
  let entries: { ref: UpdateShowcaseRef; showcase: UpdateShowcase }[] = [];
  // Only the newest refresh may fill in the entries; a slow, older one is dropped.
  let generation = 0;

  async function download(address: string) {
    // One clock for the whole download, redirects and body included.
    const signal = AbortSignal.timeout(timeoutMs);
    let url = new URL(address);
    for (let hop = 0; ; hop += 1) {
      const response = await fetchImpl(url.href, {
        redirect: 'manual',
        signal,
        headers: { 'User-Agent': 'Cozy-Studio' },
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel().catch(() => undefined);
        const location = response.headers.get('location');
        if (!location || hop >= MAX_REDIRECTS) throw new Error('too many redirects');
        const next = new URL(location, url);
        if (!allowsRedirect(url, next)) throw new Error(`redirect to ${next.host} is not allowed`);
        url = next;
        continue;
      }
      return readLimited(response, UPDATE_SHOWCASE_LIMITS.bytes);
    }
  }

  /** The text of a cached file, or null. A file that no longer matches its name is deleted. */
  function readCache(digest: string) {
    const file = join(cacheDir, `${digest}.json`);
    if (!existsSync(file)) return null;
    try {
      const bytes = readFileSync(file);
      if (sha256(bytes) === digest) return bytes.toString('utf8');
    } catch {
      // Unreadable: treated like a damaged file.
    }
    rmSync(file, { force: true });
    return null;
  }

  /** Best effort: the scenes were verified, so a cache that cannot be written only costs a download. */
  function writeCache(digest: string, bytes: Buffer, version: string) {
    const file = join(cacheDir, `${digest}.json`);
    const temporary = `${file}.${process.pid}.tmp`;
    try {
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(temporary, bytes);
      renameSync(temporary, file);
    } catch (error) {
      try {
        rmSync(temporary, { force: true });
      } catch {
        // `force` only covers a missing file; the next clean removes what stays here.
      }
      const reason = error instanceof Error ? error.message : 'unknown error';
      log(`[updates] scenes for ${version} not cached: ${reason.slice(0, 160)}`);
    }
  }

  async function load(source: ShowcaseSource) {
    const asset = source.assets.find((item) => item.name === SHOWCASE_ASSET_NAME);
    if (!asset) return null; // A release without scenes is normal.
    const digest = DIGEST.exec(asset.digest ?? '')?.[1]?.toLowerCase();
    if (!digest) throw new Error('the asset has no SHA-256 digest');
    if (
      !Number.isSafeInteger(asset.size) ||
      asset.size <= 0 ||
      asset.size > UPDATE_SHOWCASE_LIMITS.bytes
    ) {
      throw new Error('the asset size is missing or over the limit');
    }
    const url = new URL(asset.browser_download_url);
    if (!allowsReleaseDownloadUrl(url)) throw new Error('the address must use HTTPS');
    let text = readCache(digest);
    let fresh: Buffer | null = null;
    if (text === null) {
      const bytes = await download(url.href);
      // The digest comes first: nothing is parsed from a file that is not the published one.
      if (sha256(bytes) !== digest) throw new Error('the file does not match its SHA-256 digest');
      text = bytes.toString('utf8');
      fresh = bytes;
    }
    const parsed = parseUpdateShowcase(text, source.version);
    if (!parsed.ok) {
      rmSync(join(cacheDir, `${digest}.json`), { force: true });
      throw new Error(parsed.reason);
    }
    // The original bytes are cached, so the file keeps matching its digest.
    if (fresh) writeCache(digest, fresh, source.version);
    return { ref: { version: source.version, digest }, showcase: parsed.showcase };
  }

  /** Deletes cached files that no current release needs, including versions already installed. */
  function clean(installed: string, keep: Set<string>) {
    let names: string[] = [];
    try {
      names = readdirSync(cacheDir);
    } catch {
      return;
    }
    for (const name of names) {
      const digest = CACHE_FILE.exec(name)?.[1];
      // Only this feature's own files are ever touched.
      if (!digest && !CACHE_TEMPORARY.test(name)) continue;
      let remove = !digest || !keep.has(digest);
      if (!remove && digest) {
        let version: unknown = null;
        try {
          version = JSON.parse(readCache(digest) ?? 'null')?.version;
        } catch {
          // A file that is not JSON is removed below.
        }
        remove = !isStableStudioVersion(version) || compareStudioVersions(version, installed) <= 0;
      }
      if (remove) rmSync(join(cacheDir, name), { force: true });
    }
  }

  return {
    /**
     * Downloads, checks and caches the scenes of the newest releases above `installed`. It never
     * throws: a failure writes one line to the log and leaves that release without scenes.
     */
    async refresh(sources: ShowcaseSource[], installed: string): Promise<UpdateShowcaseRef[]> {
      const mine = ++generation;
      const newer = sources
        .filter(
          (source) =>
            isStableStudioVersion(source.version) &&
            compareStudioVersions(source.version, installed) > 0 &&
            source.assets.some((asset) => asset.name === SHOWCASE_ASSET_NAME),
        )
        .sort((a, b) => compareStudioVersions(b.version, a.version))
        .slice(0, MAX_SHOWCASES);
      const loaded = await Promise.all(
        newer.map((source) =>
          load(source).catch((error: unknown) => {
            const reason = error instanceof Error ? error.message : 'unknown error';
            log(`[updates] scenes for ${source.version} skipped: ${reason.slice(0, 160)}`);
            return null;
          }),
        ),
      );
      if (mine !== generation) return [];
      entries = loaded.filter((entry) => entry !== null);
      try {
        clean(installed, new Set(entries.map((entry) => entry.ref.digest)));
      } catch {
        // A cache that cannot be cleaned does not change what is shown.
      }
      return entries.map((entry) => entry.ref);
    },
    /** The checked scenes of the last refresh, newest first. */
    content: (): { version: string; digest: string; showcase: UpdateShowcase }[] =>
      entries.map((entry) => ({ ...entry.ref, showcase: entry.showcase })),
    reset() {
      generation += 1;
      entries = [];
    },
  };
}

export type ReleaseShowcases = ReturnType<typeof createReleaseShowcases>;
