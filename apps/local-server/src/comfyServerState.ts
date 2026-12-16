import type { ComfyServerState } from '../../../packages/shared/src/comfyServer';
import type { ComfyLauncherSummary } from '../../../packages/shared/src/extensionApi/comfyLauncher';
import type {
  ComfyConnectionReport,
  ComfyInstallCandidate,
} from '../../../packages/shared/src/outputSources';
import { comfyProbeUrls, probeComfyServer } from './providers/comfy/comfyInstallDetection';
import type { ComfyServerFetch } from './providers/comfy/comfyModelCheck';

/** A server that already answered may be busy loading a model. */
const KNOWN_TIMEOUT_MS = 2_000;
/** Missed reads before a known server counts as gone: a dropped frame loses an unsaved graph. */
const KNOWN_MISSES = 2;

interface Detection {
  installs: ComfyInstallCandidate[];
  manualUrl: string | null;
}

/**
 * The state behind the status widget. Folder detection runs on the first read and when asked; the
 * ticks in between only ask the ports whether ComfyUI answers.
 */
export function createComfyServerReader({
  detect,
  probe = probeComfyServer,
  fetch: fetchFn = fetch as ComfyServerFetch,
}: {
  detect: () => Promise<{ comfyInstalls: ComfyInstallCandidate[]; comfy: ComfyConnectionReport }>;
  probe?: typeof probeComfyServer;
  fetch?: ComfyServerFetch;
}) {
  let detection: Detection | null = null;
  let known: { url: string; version: string | null; misses: number } | null = null;
  const frames = new Map<string, boolean>();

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
    return {
      detected: installs.length > 0 || server !== null,
      desktop:
        installs.length > 0 && installs.every((install) => install.flavor.startsWith('desktop')),
      launcher,
      server,
    };
  };
}
