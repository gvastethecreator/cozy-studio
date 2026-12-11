import path from 'node:path';
import type {
  ComfyConnectionReport,
  ComfyInstallCandidate,
  ComfyManualSettings,
  ComfyManualSettingsProblem,
  UpdateComfyManualSettingsInput,
} from '../../../../../packages/shared/src/outputSources';
import {
  comfyProbeUrls,
  detectComfyInstalls,
  inspectComfyFolder,
  normalizeComfyServerUrl,
  probeComfyServer,
} from './comfyInstallDetection';
import type { StudioSettingsStorage } from '../../studioSettingsStore';
import { peekDefaultDb } from '../../db/connection';
import { getSettingValue } from '../../db/settings';

export const COMFY_MANUAL_SETTINGS_KEY = 'comfy_manual_settings';

/** A typed URL may be on another machine, so it gets longer than a loopback port. */
const MANUAL_URL_TIMEOUT_MS = 1500;

export function readComfyManualSettings(storage: StudioSettingsStorage): ComfyManualSettings {
  try {
    const parsed = JSON.parse(storage.getSetting(COMFY_MANUAL_SETTINGS_KEY) ?? 'null') as unknown;
    const record =
      parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const text = (value: unknown) =>
      typeof value === 'string' && value.trim() ? value.trim() : null;
    return { folder: text(record?.folder), serverUrl: text(record?.serverUrl) };
  } catch {
    return { folder: null, serverUrl: null };
  }
}

/**
 * The ComfyUI server URL saved in Settings, which runs use when no `COMFY_API_URL` is set. It
 * reads only a database the server already opened, so it never opens one on its own.
 */
export function readSavedComfyServerUrl(): string | null {
  const db = peekDefaultDb();
  if (!db) return null;
  try {
    return readComfyManualSettings({
      getSetting: (key) => getSettingValue(key, db),
      setSetting: () => undefined,
    }).serverUrl;
  } catch {
    return null;
  }
}

/** Saves the fields present in `input`; `null` or an empty string clears one. */
export function updateComfyManualSettings({
  storage,
  libraryDir,
  input,
  now = new Date().toISOString(),
  pathExists,
  isFile,
}: {
  storage: StudioSettingsStorage;
  libraryDir: string;
  input: UpdateComfyManualSettingsInput;
  now?: string;
  pathExists?: (candidatePath: string) => boolean;
  isFile?: (candidatePath: string) => boolean;
}): { ok: true; manual: ComfyManualSettings } | { ok: false; problem: ComfyManualSettingsProblem } {
  const next = readComfyManualSettings(storage);
  if (input.folder !== undefined) {
    const folder = input.folder?.trim() || null;
    if (folder) {
      const checked = inspectComfyFolder(folder, { libraryDir, pathExists, isFile });
      if (!checked.ok) return checked;
      next.folder = checked.candidate.root;
    } else {
      next.folder = null;
    }
  }
  if (input.serverUrl !== undefined) {
    const raw = input.serverUrl?.trim() || null;
    if (raw) {
      const url = normalizeComfyServerUrl(raw);
      if (!url) return { ok: false, problem: 'url_invalid' };
      next.serverUrl = url;
    } else {
      next.serverUrl = null;
    }
  }
  storage.setSetting(COMFY_MANUAL_SETTINGS_KEY, JSON.stringify(next), now);
  return { ok: true, manual: next };
}

function portOf(url: string) {
  try {
    const parsed = new URL(url);
    return Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
  } catch {
    return null;
  }
}

export interface ReadComfyConnectionDependencies {
  storage: StudioSettingsStorage;
  libraryDir: string;
  registeredPaths: ReadonlySet<string>;
  probe: boolean;
  detect?: typeof detectComfyInstalls;
  inspect?: typeof inspectComfyFolder;
  probeServer?: typeof probeComfyServer;
}

/**
 * The ComfyUI card's data. The manual folder comes first and the manual URL is the only URL
 * probed when set; detection fills in whatever the user did not set.
 */
export async function readComfyConnection({
  storage,
  libraryDir,
  registeredPaths,
  probe,
  detect = detectComfyInstalls,
  inspect = inspectComfyFolder,
  probeServer = probeComfyServer,
}: ReadComfyConnectionDependencies): Promise<{
  comfyInstalls: ComfyInstallCandidate[];
  comfy: ComfyConnectionReport;
}> {
  const manual = readComfyManualSettings(storage);
  let installs = detect({ libraryDir, registeredPaths });
  let folderProblem: ComfyConnectionReport['folderProblem'] = null;
  if (manual.folder) {
    const checked = inspect(manual.folder, { libraryDir, registeredPaths });
    if (checked.ok) {
      const key = (value: string | null) => {
        if (!value) return null;
        const resolved = path.resolve(value);
        return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
      };
      // A Comfy Desktop build folder writes to Desktop's shared output, which detection knows.
      const sameInstall = installs.find((install) => key(install.root) === key(manual.folder));
      const candidate = sameInstall
        ? {
            ...checked.candidate,
            label: sameInstall.label,
            version: sameInstall.version,
            outputDir: sameInstall.outputDir,
            inputDir: sameInstall.inputDir,
            modelsDir: sameInstall.modelsDir ?? checked.candidate.modelsDir,
            outputSourceId: sameInstall.outputSourceId,
            status: sameInstall.status,
            portHints: sameInstall.portHints,
          }
        : checked.candidate;
      const manualOutput = key(candidate.outputDir);
      installs = [
        candidate,
        ...installs.filter((install) => !manualOutput || key(install.outputDir) !== manualOutput),
      ];
    } else {
      folderProblem = checked.problem;
    }
  }

  const server: ComfyConnectionReport['server'] = {
    state: 'not_checked',
    url: manual.serverUrl,
    version: null,
    source: manual.serverUrl ? 'manual' : null,
    checkedUrls: [],
  };
  if (probe) {
    const urls = manual.serverUrl ? [manual.serverUrl] : comfyProbeUrls(installs);
    const running = await probeServer(urls, manual.serverUrl ? MANUAL_URL_TIMEOUT_MS : undefined);
    server.checkedUrls = urls;
    if (running) {
      server.state = 'running';
      server.url = running.url;
      server.version = running.version;
      server.source = manual.serverUrl ? 'manual' : 'detected';
      const port = portOf(running.url);
      // The badge goes to the install that serves this port, else to the first one.
      const owner = installs.findIndex(
        (install) => port !== null && install.portHints?.includes(port),
      );
      const index = owner >= 0 ? owner : 0;
      if (installs[index]) {
        installs[index] = {
          ...installs[index],
          runningUrl: running.url,
          version: installs[index].version ?? running.version,
        };
      } else {
        installs.push({
          id: `running:${running.url}`,
          flavor: 'running',
          label: running.version ? `ComfyUI v${running.version}` : 'ComfyUI',
          version: running.version,
          root: running.url,
          outputDir: null,
          inputDir: null,
          runningUrl: running.url,
          outputSourceId: '',
          status: 'missing',
        });
      }
    } else {
      server.state = 'not_found';
    }
  }

  return { comfyInstalls: installs, comfy: { manual, folderProblem, server } };
}
