import type { ComfyServerState } from '../../../packages/shared/src/comfyServer';
import type { ComfyLauncherSummary } from '../../../packages/shared/src/extensionApi/comfyLauncher';
import type {
  ComfyConnectionReport,
  ComfyInstallCandidate,
} from '../../../packages/shared/src/outputSources';
import { comfyProbeUrls, probeComfyServer } from './providers/comfy/comfyInstallDetection';
import type { ComfyServerFetch } from './providers/comfy/comfyModelCheck';
import { comfyEndpoint } from './providers/comfy/comfyRuntime';
import { isLoopbackHost } from '../../../packages/shared/src/customProviders';

/** A server that already answered may be busy loading a model. */
const KNOWN_TIMEOUT_MS = 2_000;
/** Missed reads before a known server counts as gone: a dropped frame loses an unsaved graph. */
const KNOWN_MISSES = 2;
/** How long a provider's file check holds; a detect read and a server that comes back ask again. */
const FILES_FRESH_MS = 5 * 60_000;

interface Detection {
  installs: ComfyInstallCandidate[];
  manualUrl: string | null;
}

/** One key for the names of this computer, so `localhost` and `127.0.0.1` are the same server. */
function serverKey(raw: string) {
  const url = new URL(raw);
  const host = isLoopbackHost(url.hostname) ? 'loopback' : url.hostname;
  return `${url.protocol}//${host}:${url.port}${url.pathname.replace(/\/$/, '')}`;
}

/**
 * The state behind the status widget. Folder detection runs on the first read and when asked; the
 * ticks in between only ask the ports whether ComfyUI answers.
 */
export function createComfyServerReader({
  detect,
  providers = () => [],
  lacksFiles = async () => false,
  probe = probeComfyServer,
  fetch: fetchFn = fetch as ComfyServerFetch,
}: {
  detect: () => Promise<{ comfyInstalls: ComfyInstallCandidate[]; comfy: ComfyConnectionReport }>;
  /** The configured ComfyUI providers and the server each one uses. */
  providers?: () => ReadonlyArray<{ id: string; url: string }>;
  /** Whether a provider's server lacks what its workflow needs; null when it did not say. */
  lacksFiles?: (id: string, signal: AbortSignal) => Promise<boolean | null>;
  probe?: typeof probeComfyServer;
  fetch?: ComfyServerFetch;
}) {
  let detection: Detection | null = null;
  let known: { url: string; version: string | null; misses: number } | null = null;
  const frames = new Map<string, boolean>();
  /** Provider servers that answered, with the timeouts since: a busy one is not off yet. */
  const providerMisses = new Map<string, number>();

  async function frameable(url: string) {
    const cached = frames.get(url);
    if (cached !== undefined) return cached;
    try {
      const response = await fetchFn(`${url}/`, { signal: AbortSignal.timeout(KNOWN_TIMEOUT_MS) });
      const allowed =
        !response.headers.has('x-frame-options') &&
        !/frame-ancestors/i.test(response.headers.get('content-security-policy') ?? '');
      await response.body?.cancel();
      frames.set(url, allowed);
      return allowed;
    } catch {
      return true;
    }
  }

  /** Any HTTP answer counts, also one that asks for a key. A refused connection is off at once. */
  async function answers(key: string, url: string) {
    try {
      const response = await fetchFn(comfyEndpoint(url.replace(/\/$/, ''), 'system_stats'), {
        signal: AbortSignal.timeout(KNOWN_TIMEOUT_MS),
      });
      await response.body?.cancel();
      providerMisses.set(key, 0);
      return true;
    } catch (error) {
      const misses = (providerMisses.get(key) ?? KNOWN_MISSES) + 1;
      if ((error as Error | null)?.name === 'TimeoutError' && misses < KNOWN_MISSES) {
        providerMisses.set(key, misses);
        return true;
      }
      providerMisses.delete(key);
      return false;
    }
  }

  async function findOffProviders(running: string | null) {
    const runningKey = running && serverKey(running);
    const asked = new Map<string, Promise<boolean>>();
    const rows = await Promise.all(
      providers().map(async ({ id, url }) => {
        const key = serverKey(url);
        if (key === runningKey) return null;
        const answer = asked.get(key) ?? answers(key, url);
        asked.set(key, answer);
        return (await answer) ? null : id;
      }),
    );
    return rows.filter((id) => id !== null);
  }

  const files = new Map<string, { at: number; lacks: boolean }>();

  async function findIncompleteProviders(off: readonly string[], redetect: boolean) {
    const rows = await Promise.all(
      providers().map(async ({ id }) => {
        if (off.includes(id)) {
          files.delete(id);
          return null;
        }
        const seen = files.get(id);
        if (seen && !redetect && Date.now() - seen.at < FILES_FRESH_MS)
          return seen.lacks ? id : null;
        const lacks = await lacksFiles(id, AbortSignal.timeout(KNOWN_TIMEOUT_MS)).catch(() => null);
        // A busy ComfyUI answers late: keep what it last said and ask on the next read.
        if (lacks === null) return seen?.lacks ? id : null;
        files.set(id, { at: Date.now(), lacks });
        return lacks ? id : null;
      }),
    );
    return rows.filter((id) => id !== null);
  }

  async function findExternal({ installs, manualUrl }: Detection) {
    if (known && (!manualUrl || manualUrl === known.url)) {
      const answered = await probe([known.url], KNOWN_TIMEOUT_MS);
      if (answered) return (known = { ...answered, misses: 0 });
      if (++known.misses < KNOWN_MISSES) return known;
      frames.delete(known.url);
      known = null;
    }
    const running = await probe(
      manualUrl ? [manualUrl] : comfyProbeUrls(installs),
      manualUrl ? KNOWN_TIMEOUT_MS : undefined,
    );
    known = running ? { ...running, misses: 0 } : null;
    return known;
  }

  return async function read(
    launcher: ComfyLauncherSummary | null,
    redetect: boolean,
  ): Promise<ComfyServerState> {
    if (!detection || redetect) {
      const { comfyInstalls, comfy } = await detect();
      detection = { installs: comfyInstalls, manualUrl: comfy.manual.serverUrl };
    }
    const { installs } = detection;
    const owned = launcher?.servers[0];
    let server: ComfyServerState['server'] = null;
    if (owned) {
      if (known?.url !== owned.url) {
        const answered = await probe([owned.url], KNOWN_TIMEOUT_MS);
        if (answered) known = { ...answered, misses: 0 };
      }
      server = {
        url: owned.url,
        version: known?.url === owned.url ? known.version : null,
        handle: owned.handle,
        idle: owned.held ? 'held' : owned.idleMinutes,
        frameable: await frameable(owned.url),
      };
    } else if (!launcher?.starting) {
      const found = await findExternal(detection);
      if (found)
        server = {
          url: found.url,
          version: found.version,
          handle: null,
          idle: null,
          frameable: await frameable(found.url),
        };
    }
    const offProviders = await findOffProviders(server?.url ?? null);
    return {
      detected: installs.length > 0 || server !== null,
      desktop:
        installs.length > 0 && installs.every((install) => install.flavor.startsWith('desktop')),
      launcher,
      server,
      offProviders,
      incompleteProviders: await findIncompleteProviders(offProviders, redetect),
    };
  };
}
