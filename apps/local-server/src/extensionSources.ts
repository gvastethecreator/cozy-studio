import { withDownloadIdleLimit } from './downloadIdle';
import { withServerText, serverText } from '../../../packages/shared/src/serverMessages';
import {
  OFFICIAL_CODE_INDEX,
  parseExtensionReleaseIndex,
  type ExtensionReleaseIndex,
} from '../../../packages/shared/src/extensions';

/** A GitHub repository that publishes Cozy Extensions as release assets (ADR 0011). */
export interface RemoteExtensionSource {
  id: string;
  repo: string;
}

/** Released style packs, and the official code extensions (ADR 0016). */
const DEFAULT_REMOTE_SOURCES = ['gvastethecreator/cozy-styles', 'gvastethecreator/cozy-extensions'];

/**
 * Official code extensions (ADR 0016 → Trust and signing): releases from these sources under this
 * publisher enable with an inline switch. A constant, not a setting, so no route, environment
 * variable or agent can make another source official. Release signing replaces it later.
 */
export const OFFICIAL_CODE_EXTENSIONS = {
  sources: ['gvastethecreator/cozy-extensions'],
  publisher: 'cozy',
} as const;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/**
 * Remote sources from `STUDIO_EXTENSION_REMOTE_SOURCES` (comma-separated `owner/repo`), else the
 * public cozy-styles and cozy-extensions repositories. Invalid entries are skipped.
 */
export function resolveRemoteExtensionSources(
  env: Record<string, string | undefined> = process.env,
): RemoteExtensionSource[] {
  const configured = env.STUDIO_EXTENSION_REMOTE_SOURCES?.split(',')
    .map((repo) => repo.trim())
    .filter((repo) => REPO_PATTERN.test(repo));
  const repos = configured?.length ? configured : DEFAULT_REMOTE_SOURCES;
  return repos.map((repo) => ({ id: repo, repo }));
}

/** A private Cozy hub: its URL and password, which the user enters in Settings > Extensions. */
export interface ExtensionHub {
  url: string;
  password: string;
}

/** The hub serves the GitHub-shaped `cozy/private` repository under `/gh`. */
export const HUB_SOURCE: RemoteExtensionSource = { id: 'cozy-hub', repo: 'cozy/private' };

/** The hub origin, or null. Plain http is allowed only for a hub on this machine. */
export function normalizeHubUrl(value: string) {
  try {
    const url = new URL(value.trim());
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function createHubSourceClient(hub: ExtensionHub, fetchImpl: typeof fetch = fetch) {
  return createGitHubExtensionSourceClient({
    fetchImpl,
    apiBase: `${hub.url}/gh`,
    token: hub.password,
  });
}

export class ExtensionSourceError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'ExtensionSourceError';
    this.status = status;
  }
}

export interface ExtensionSourceClient {
  /** Only the built-in GitHub endpoint can attest to an official repository. */
  readonly officialGitHub?: boolean;
  /** True when a GitHub token is configured; the value is never exposed. */
  readonly tokenConfigured: boolean;
  fetchIndex(source: RemoteExtensionSource): Promise<ExtensionReleaseIndex>;
  downloadAsset(
    source: RemoteExtensionSource,
    tag: string,
    assetName: string,
    maxBytes?: number,
  ): Promise<Uint8Array>;
}

export function isOfficialCodeSource(client: ExtensionSourceClient, source: RemoteExtensionSource) {
  return (
    client.officialGitHub === true &&
    source.id === source.repo &&
    OFFICIAL_CODE_EXTENSIONS.sources.some((repo) => repo === source.repo)
  );
}

/**
 * Reads release indexes and assets through the GitHub API. The token comes from `COZY_STYLES_GITHUB_TOKEN`.
 */
export function createGitHubExtensionSourceClient({
  fetchImpl = fetch,
  apiBase = process.env.STUDIO_GITHUB_API_BASE ?? 'https://api.github.com',
  token = process.env.COZY_STYLES_GITHUB_TOKEN?.trim() || undefined,
}: {
  fetchImpl?: typeof fetch;
  apiBase?: string;
  token?: string;
} = {}): ExtensionSourceClient {
  const headers = (accept: string) => ({
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28',
    'X-Cozy-Client': 'cozy-studio',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

  async function get(url: string, accept: string, signal = AbortSignal.timeout(30_000)) {
    const response = await fetchImpl(url, {
      headers: headers(accept),
      signal,
    }).catch((error: unknown) => {
      if (signal.aborted) throw error;
      throw withServerText(
        new ExtensionSourceError(
          'Cannot reach the extension source. Check your connection and try again.',
        ),
        serverText('extension.sourceUnreachable'),
      );
    });
    if (!response.ok) {
      const reason =
        response.status === 404
          ? 'not found (for a private repository, check COZY_STYLES_GITHUB_TOKEN)'
          : `HTTP ${response.status}`;
      throw withServerText(
        new ExtensionSourceError(`${url.replace(apiBase, '')}: ${reason}`, response.status),
        response.status === 404
          ? serverText('extension.sourceMissing')
          : serverText('extension.sourceHttp', { status: response.status }),
      );
    }
    return response;
  }

  return {
    officialGitHub: apiBase === 'https://api.github.com',
    tokenConfigured: Boolean(token),
    async fetchIndex(source) {
      // Select the catalog by repository, independently of whether this endpoint is trusted.
      const indexFile = OFFICIAL_CODE_EXTENSIONS.sources.some(
        (repo) => repo === source.repo.toLowerCase(),
      )
        ? OFFICIAL_CODE_INDEX
        : 'index.json';
      const response = await get(
        `${apiBase}/repos/${source.repo}/contents/${indexFile}`,
        'application/vnd.github.raw+json',
      );
      const parsed = parseExtensionReleaseIndex(await response.json());
      if (!parsed.ok)
        throw new ExtensionSourceError(`${source.repo} ${indexFile}: ${parsed.issues.join('; ')}`);
      return parsed.index;
    },
    async downloadAsset(source, tag, assetName, maxBytes) {
      const release = (await (
        await get(
          `${apiBase}/repos/${source.repo}/releases/tags/${encodeURIComponent(tag)}`,
          'application/vnd.github+json',
        )
      ).json()) as { assets?: { name: string; url: string }[] };
      const asset = release.assets?.find((item) => item.name === assetName);
      if (!asset)
        throw withServerText(
          new ExtensionSourceError(`${source.repo} ${tag}: no asset ${assetName}`),
          serverText('extension.assetMissing'),
        );
      if (new URL(asset.url).origin !== new URL(apiBase).origin)
        throw withServerText(
          new ExtensionSourceError('The release asset is outside the configured source'),
          serverText('extension.outside'),
        );
      return withDownloadIdleLimit(async (timeout, progress) => {
        const response = await get(
          asset.url,
          'application/octet-stream',
          maxBytes === undefined
            ? timeout
            : AbortSignal.any([timeout, AbortSignal.timeout(120_000)]),
        );
        const bytes = maxBytes === undefined ? undefined : new Uint8Array(maxBytes);
        const chunks: Uint8Array[] = [];
        let used = 0;
        const reader = response.body?.getReader();
        if (!reader)
          throw withServerText(
            new ExtensionSourceError('The release asset is empty'),
            serverText('extension.empty'),
          );
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return bytes ? bytes.subarray(0, used) : Buffer.concat(chunks, used);
          progress();
          if (bytes && used + value.length > bytes.length) {
            await reader.cancel();
            throw withServerText(
              new ExtensionSourceError('The release asset exceeds its declared size'),
              serverText('extension.large'),
            );
          }
          if (bytes) bytes.set(value, used);
          else chunks.push(value);
          used += value.length;
        }
      });
    },
  };
}
