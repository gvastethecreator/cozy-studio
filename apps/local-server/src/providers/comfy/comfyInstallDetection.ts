import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  ComfyInstallCandidate,
  ComfyManualFolderProblem,
} from '../../../../../packages/shared/src/outputSources';
import { isPathInside } from '../../pathContainment';
import { isAbsolutePlatformPath } from '../../platformHome';

/** ComfyUI's own default `--port` (comfy/cli_args.py); Comfy Desktop starts builds on it too. */
const COMFY_DEFAULT_PORT = 8188;
/** The older Electron ComfyUI Desktop starts its server on 8000 (DEFAULT_SERVER_ARGS). */
const COMFY_DESKTOP_LEGACY_PORT = 8000;
const FALLBACK_PORTS = [COMFY_DESKTOP_LEGACY_PORT, COMFY_DEFAULT_PORT, 8189, 8190, 8191];

type ReadDir = (dirPath: string) => { name: string; isDirectory: () => boolean }[];

export interface DetectComfyInstallsDependencies {
  libraryDir: string;
  registeredPaths?: ReadonlySet<string>;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  appDataDir?: string;
  localAppDataDir?: string;
  platform?: NodeJS.Platform;
  pathExists?: (candidatePath: string) => boolean;
  isFile?: (candidatePath: string) => boolean;
  readTextFile?: (candidatePath: string) => string;
  readDir?: ReadDir;
}

type CandidateDraft = Omit<ComfyInstallCandidate, 'outputSourceId' | 'status'>;

function stableSourceId(targetPath: string) {
  const normalized = path.resolve(targetPath);
  const canonical = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
  return `source-${createHash('sha256').update(canonical).digest('hex').slice(0, 24)}`;
}

function defaultPathExists(candidatePath: string) {
  try {
    return existsSync(candidatePath) && statSync(candidatePath).isDirectory();
  } catch {
    return false;
  }
}

function defaultIsFile(candidatePath: string) {
  try {
    return existsSync(candidatePath) && statSync(candidatePath).isFile();
  } catch {
    return false;
  }
}

function defaultReadDir(dirPath: string) {
  try {
    return readdirSync(dirPath, { withFileTypes: true }).map((entry) => ({
      name: entry.name,
      isDirectory: () => entry.isDirectory(),
    }));
  } catch {
    return [];
  }
}

// A locked or unreadable Comfy file or folder counts as absent, so one bad path never fails
// the whole Import sources panel.
function safely<T>(read: (candidatePath: string) => T, fallback: T) {
  return (candidatePath: string) => {
    try {
      return read(candidatePath);
    } catch {
      return fallback;
    }
  };
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function cleanText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function cleanDir(value: unknown): string | null {
  const trimmed = cleanText(value);
  return trimmed && isAbsolutePlatformPath(trimmed) ? path.resolve(trimmed) : null;
}

function canonicalPath(targetPath: string) {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function buildStatus(
  outputDir: string | null,
  libraryDir: string,
  registeredPaths: ReadonlySet<string>,
  pathExists: (candidatePath: string) => boolean,
): ComfyInstallCandidate['status'] {
  if (!outputDir) return 'missing';
  const normalizedOutput = path.resolve(outputDir);
  if (
    isPathInside(path.resolve(libraryDir), normalizedOutput, { allowRoot: true, eitherView: true })
  ) {
    return 'blocked';
  }
  if (registeredPaths.has(canonicalPath(normalizedOutput))) return 'registered';
  return pathExists(normalizedOutput) ? 'detected' : 'missing';
}

function toCandidate(
  draft: CandidateDraft,
  libraryDir: string,
  registeredPaths: ReadonlySet<string>,
  pathExists: (candidatePath: string) => boolean,
): ComfyInstallCandidate {
  const outputDir = draft.outputDir ? path.resolve(draft.outputDir) : null;
  return {
    ...draft,
    root: path.resolve(draft.root),
    outputDir,
    inputDir: draft.inputDir ? path.resolve(draft.inputDir) : null,
    modelsDir: draft.modelsDir ? path.resolve(draft.modelsDir) : null,
    outputSourceId: outputDir ? stableSourceId(outputDir) : '',
    status: buildStatus(outputDir, libraryDir, registeredPaths, pathExists),
  };
}

function uniquePorts(ports: readonly number[]) {
  return [...new Set(ports.filter((port) => Number.isInteger(port) && port > 0 && port < 65536))];
}

/** `--port 8190` or `--port=8190` in Comfy Desktop's per-build launch arguments. */
function portFromLaunchArgs(value: unknown): number | null {
  const match = cleanText(value)?.match(/(?:^|\s)--port(?:=|\s+)(\d{2,5})(?=\s|$)/);
  return match ? Number(match[1]) : null;
}

/**
 * Comfy Desktop writes `port-locks/port-<port>.json` ({ pid, installationName }) in its state
 * folder while a build runs. A stale lock only adds a port to try first.
 */
function readDesktopPortLocks(
  stateDir: string,
  readDir: ReadDir,
  readTextFile: (filePath: string) => string,
) {
  const portsByName = new Map<string, number[]>();
  const lockDir = path.join(stateDir, 'port-locks');
  for (const entry of readDir(lockDir)) {
    const match = /^port-(\d{2,5})\.json$/.exec(entry.name);
    if (!match || entry.isDirectory()) continue;
    const lock = asRecord(safeJsonParse(readTextFile(path.join(lockDir, entry.name))));
    const name = cleanText(lock?.installationName);
    if (!name) continue;
    portsByName.set(name, [...(portsByName.get(name) ?? []), Number(match[1])]);
  }
  return portsByName;
}

/** Electron userData of Comfy Desktop; on Linux it uses XDG folders named `comfyui-desktop-2`. */
function desktopFolders(
  platform: NodeJS.Platform,
  env: Record<string, string | undefined>,
  homeDir: string,
  appDataDir: string,
) {
  if (platform === 'win32') {
    const dir = path.join(appDataDir, 'Comfy Desktop');
    return { configDirs: [dir], stateDir: dir };
  }
  if (platform === 'darwin') {
    const dir = path.join(homeDir, 'Library', 'Application Support', 'Comfy Desktop');
    return { configDirs: [dir], stateDir: dir };
  }
  const xdg = (name: string, fallback: string[]) =>
    path.join(cleanDir(env[name]) ?? path.join(homeDir, ...fallback), 'comfyui-desktop-2');
  return {
    configDirs: [xdg('XDG_CONFIG_HOME', ['.config']), xdg('XDG_DATA_HOME', ['.local', 'share'])],
    stateDir: xdg('XDG_STATE_HOME', ['.local', 'state']),
  };
}

/** Electron userData of the older ComfyUI Desktop, where its `config.json` keeps `basePath`. */
function legacyDesktopFolder(
  platform: NodeJS.Platform,
  env: Record<string, string | undefined>,
  homeDir: string,
  appDataDir: string,
) {
  if (platform === 'win32') return path.join(appDataDir, 'ComfyUI');
  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'ComfyUI');
  }
  return path.join(cleanDir(env.XDG_CONFIG_HOME) ?? path.join(homeDir, '.config'), 'ComfyUI');
}

/** `comfyui_desktop: base_path:` in the legacy app's extra_models_config.yaml. */
function readLegacyYamlBasePath(raw: string): string | null {
  const lines = raw.split(/\r?\n/);
  const start = lines.findIndex((line) => /^comfyui_desktop:\s*$/.test(line));
  if (start < 0) return null;
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && !/^\s/.test(line)) break;
    const match = /^\s+base_path:\s*(.+?)\s*$/.exec(line);
    if (match) return cleanDir(match[1].replace(/^(['"])(.*)\1$/, '$2'));
  }
  return null;
}

function desktopVersion(entry: Record<string, unknown>) {
  // `comfyVersion.baseTag` is the ComfyUI core release; `version` is the bundled environment.
  const raw = cleanText(asRecord(entry.comfyVersion)?.baseTag) ?? cleanText(entry.version);
  return raw ? raw.replace(/^v/i, '') : null;
}

export function detectComfyInstalls({
  libraryDir,
  registeredPaths = new Set<string>(),
  env = process.env,
  homeDir = os.homedir(),
  appDataDir = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming'),
  localAppDataDir = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local'),
  platform = process.platform,
  pathExists: rawPathExists = defaultPathExists,
  isFile: rawIsFile = defaultIsFile,
  readTextFile: rawReadTextFile = (filePath) => readFileSync(filePath, 'utf8'),
  readDir: rawReadDir = defaultReadDir,
}: DetectComfyInstallsDependencies): ComfyInstallCandidate[] {
  const pathExists = safely(rawPathExists, false);
  const isFile = safely(rawIsFile, false);
  const readTextFile = safely(rawReadTextFile, '');
  const readDir = safely(rawReadDir, []);
  const installs: ComfyInstallCandidate[] = [];
  const seenKeys = new Set<string>();

  const pushCandidate = (draft: CandidateDraft) => {
    const key = `${draft.flavor}:${canonicalPath(draft.root)}:${draft.outputDir ? canonicalPath(draft.outputDir) : ''}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    installs.push(toCandidate(draft, libraryDir, registeredPaths, pathExists));
  };

  // 1. Comfy Desktop: settings.json (shared folders) + installations.json (builds).
  const desktop = desktopFolders(platform, env, homeDir, appDataDir);
  const findDesktopFile = (name: string) =>
    desktop.configDirs.map((dir) => path.join(dir, name)).find((file) => isFile(file)) ?? null;
  const desktopSettingsPath = findDesktopFile('settings.json');
  const desktopInstallsPath = findDesktopFile('installations.json');
  let sharedOutputDir: string | null = null;
  let sharedInputDir: string | null = null;
  let sharedModelsDir: string | null = null;
  let desktopInstallRoot: string | null = null;

  if (desktopSettingsPath) {
    const record = asRecord(safeJsonParse(readTextFile(desktopSettingsPath)));
    if (record) {
      desktopInstallRoot = cleanDir(record.installDir);
      sharedOutputDir = cleanDir(record.outputDir);
      sharedInputDir = cleanDir(record.inputDir);
      // Desktop writes new models into the first of its shared model folders.
      const modelsDirs = Array.isArray(record.modelsDirs) ? record.modelsDirs : [];
      sharedModelsDir =
        modelsDirs.map(cleanDir).find((dir): dir is string => Boolean(dir && pathExists(dir))) ??
        null;
    }
  }
  if (!sharedOutputDir) {
    const fallbackShared = path.join(localAppDataDir, 'Comfy-Desktop', 'ComfyUI-Shared', 'output');
    if (pathExists(fallbackShared)) sharedOutputDir = fallbackShared;
  }
  if (!sharedModelsDir) {
    const fallbackModels = path.join(localAppDataDir, 'Comfy-Desktop', 'ComfyUI-Shared', 'models');
    if (pathExists(fallbackModels)) sharedModelsDir = fallbackModels;
  }
  if (!sharedInputDir) {
    const fallbackInput = path.join(localAppDataDir, 'Comfy-Desktop', 'ComfyUI-Shared', 'input');
    if (pathExists(fallbackInput)) sharedInputDir = fallbackInput;
  }

  const portLocks = readDesktopPortLocks(desktop.stateDir, readDir, readTextFile);
  let foundDesktopInstall = false;
  const installEntries = desktopInstallsPath
    ? safeJsonParse(readTextFile(desktopInstallsPath))
    : null;
  for (const rawEntry of Array.isArray(installEntries) ? installEntries : []) {
    const entry = asRecord(rawEntry);
    if (!entry || entry.sourceId === 'cloud') continue;
    const installPath = cleanDir(entry.installPath);
    if (!installPath) continue;
    foundDesktopInstall = true;
    const comfyRoot = path.join(installPath, 'ComfyUI');
    const buildOutput = path.join(comfyRoot, 'output');
    const buildInput = path.join(comfyRoot, 'input');
    const effectiveOutput =
      sharedOutputDir && pathExists(sharedOutputDir) ? sharedOutputDir : buildOutput;
    const effectiveInput =
      sharedInputDir && pathExists(sharedInputDir) ? sharedInputDir : buildInput;
    const variant = cleanText(entry.variant);
    const version = desktopVersion(entry);
    const name = cleanText(entry.name) ?? 'Comfy Desktop';
    const suffix = [variant, version ? `v${version}` : null].filter(Boolean).join(' · ');
    const launchPort = portFromLaunchArgs(entry.launchArgs);
    pushCandidate({
      id: `desktop:${typeof entry.id === 'string' ? entry.id : installPath}`,
      flavor: 'desktop',
      label: suffix ? `${name} (${suffix})` : name,
      version,
      root: installPath,
      outputDir: effectiveOutput,
      inputDir: pathExists(effectiveInput) ? effectiveInput : null,
      modelsDir:
        sharedModelsDir ??
        (pathExists(path.join(comfyRoot, 'models')) ? path.join(comfyRoot, 'models') : null),
      outputIsShared: effectiveOutput === sharedOutputDir && sharedOutputDir !== null,
      foundIn: desktopInstallsPath,
      portHints: uniquePorts([
        ...(portLocks.get(name) ?? []),
        ...(launchPort ? [launchPort] : []),
        COMFY_DEFAULT_PORT,
      ]),
    });
  }
  if (!foundDesktopInstall && (sharedOutputDir || desktopInstallRoot)) {
    const root = desktopInstallRoot ?? path.dirname(sharedOutputDir ?? desktop.stateDir);
    pushCandidate({
      id: 'desktop:shared',
      flavor: 'desktop',
      label: 'Comfy Desktop',
      version: null,
      root,
      outputDir: sharedOutputDir,
      inputDir: sharedInputDir,
      modelsDir: sharedModelsDir,
      outputIsShared: Boolean(sharedOutputDir),
      foundIn: desktopSettingsPath,
      portHints: uniquePorts([...[...portLocks.values()].flat(), COMFY_DEFAULT_PORT]),
    });
  }

  // 2. Older Electron ComfyUI Desktop: config.json `basePath`, else extra_models_config.yaml.
  const legacyDir = legacyDesktopFolder(platform, env, homeDir, appDataDir);
  const legacyConfigPath = path.join(legacyDir, 'config.json');
  const legacyYamlPath = path.join(legacyDir, 'extra_models_config.yaml');
  let legacyBase: string | null = null;
  let legacyFoundIn: string | null = null;
  if (isFile(legacyConfigPath)) {
    legacyBase = cleanDir(asRecord(safeJsonParse(readTextFile(legacyConfigPath)))?.basePath);
    legacyFoundIn = legacyBase ? legacyConfigPath : null;
  }
  if (!legacyBase && isFile(legacyYamlPath)) {
    legacyBase = readLegacyYamlBasePath(readTextFile(legacyYamlPath));
    legacyFoundIn = legacyBase ? legacyYamlPath : null;
  }
  if (legacyBase && pathExists(legacyBase)) {
    const outputDir = path.join(legacyBase, 'output');
    const inputDir = path.join(legacyBase, 'input');
    const modelsDir = path.join(legacyBase, 'models');
    pushCandidate({
      id: `desktop-legacy:${legacyBase}`,
      flavor: 'desktop-legacy',
      label: 'ComfyUI Desktop',
      version: null,
      root: legacyBase,
      outputDir: pathExists(outputDir) ? outputDir : null,
      inputDir: pathExists(inputDir) ? inputDir : null,
      modelsDir: pathExists(modelsDir) ? modelsDir : null,
      foundIn: legacyFoundIn,
      portHints: [COMFY_DESKTOP_LEGACY_PORT],
    });
  }

  // 3. Bounded scan of common roots (portable / git / COMFY_DIR / ~/ComfyUI)
  const searchParents = [
    env.COMFY_DIR,
    env.COMFYUI_DIR,
    homeDir,
    path.join(homeDir, 'Desktop'),
    path.join(homeDir, 'Downloads'),
    'C:\\AI',
  ].filter((item): item is string => Boolean(item && isAbsolutePlatformPath(item)));

  const candidateRoots = new Set<string>();
  for (const parent of searchParents) {
    const resolved = path.resolve(parent);
    candidateRoots.add(resolved);
    if (pathExists(resolved)) {
      for (const child of readDir(resolved)) {
        if (!child.isDirectory()) continue;
        if (/comfy/i.test(child.name)) {
          candidateRoots.add(path.join(resolved, child.name));
        }
      }
    }
  }
  candidateRoots.add(path.join(homeDir, 'ComfyUI'));
  candidateRoots.add(path.join(homeDir, 'comfy'));

  for (const root of candidateRoots) {
    const layout = readComfyLayout(root, pathExists, isFile);
    // Desktop build and data folders come from Desktop's own files above, not from this scan.
    if (!layout || layout.kind === 'base' || layout.kind === 'build') continue;
    pushCandidate({
      id: `${layout.kind}:${root}`,
      flavor: layout.kind,
      label: layout.kind === 'portable' ? 'ComfyUI Portable' : `ComfyUI (${path.basename(root)})`,
      version: null,
      root,
      outputDir: layout.outputDir,
      inputDir: layout.inputDir,
      modelsDir: layout.modelsDir,
      foundIn: root,
      portHints: [COMFY_DEFAULT_PORT],
    });
  }

  return installs;
}

/**
 * What a folder looks like: a portable build (`python_embeded` + `ComfyUI/main.py`), a git or
 * manual checkout (`main.py` + `comfy/`), a Comfy Desktop build folder (`ComfyUI/main.py`), or a
 * data folder with `output/` (the legacy Desktop base path or Comfy Desktop's shared folder).
 */
function readComfyLayout(
  root: string,
  pathExists: (candidatePath: string) => boolean,
  isFile: (candidatePath: string) => boolean,
): {
  kind: 'portable' | 'git' | 'build' | 'base';
  outputDir: string | null;
  inputDir: string | null;
  modelsDir: string | null;
} | null {
  const existing = (dir: string) => (pathExists(dir) ? dir : null);
  const nested = path.join(root, 'ComfyUI');
  if (isFile(path.join(nested, 'main.py'))) {
    return {
      kind: pathExists(path.join(root, 'python_embeded')) ? 'portable' : 'build',
      outputDir: existing(path.join(nested, 'output')),
      inputDir: existing(path.join(nested, 'input')),
      modelsDir: existing(path.join(nested, 'models')),
    };
  }
  if (
    isFile(path.join(root, 'main.py')) &&
    (isFile(path.join(root, 'comfy', 'cli_args.py')) ||
      pathExists(path.join(root, 'comfy')) ||
      pathExists(path.join(root, 'custom_nodes')))
  ) {
    return {
      kind: 'git',
      outputDir: existing(path.join(root, 'output')),
      inputDir: existing(path.join(root, 'input')),
      modelsDir: existing(path.join(root, 'models')),
    };
  }
  if (pathExists(path.join(root, 'output'))) {
    return {
      kind: 'base',
      outputDir: path.join(root, 'output'),
      inputDir: existing(path.join(root, 'input')),
      modelsDir: existing(path.join(root, 'models')),
    };
  }
  return null;
}

export interface InspectComfyFolderDependencies {
  libraryDir: string;
  registeredPaths?: ReadonlySet<string>;
  pathExists?: (candidatePath: string) => boolean;
  isFile?: (candidatePath: string) => boolean;
}

/**
 * Checks a folder the user typed: it must be absolute, outside the Studio Library, exist, and
 * look like ComfyUI. Its output folder still goes through Output Source registration to import.
 */
export function inspectComfyFolder(
  folder: string,
  {
    libraryDir,
    registeredPaths = new Set<string>(),
    pathExists: rawPathExists = defaultPathExists,
    isFile: rawIsFile = defaultIsFile,
  }: InspectComfyFolderDependencies,
):
  | { ok: true; candidate: ComfyInstallCandidate }
  | { ok: false; problem: ComfyManualFolderProblem } {
  const pathExists = safely(rawPathExists, false);
  const isFile = safely(rawIsFile, false);
  const trimmed = folder.trim();
  if (!isAbsolutePlatformPath(trimmed)) return { ok: false, problem: 'folder_must_be_absolute' };
  const root = path.resolve(trimmed);
  if (isPathInside(path.resolve(libraryDir), root, { allowRoot: true, eitherView: true })) {
    return { ok: false, problem: 'folder_inside_studio_library' };
  }
  if (!pathExists(root)) return { ok: false, problem: 'folder_not_found' };
  const layout = readComfyLayout(root, pathExists, isFile);
  if (!layout) return { ok: false, problem: 'folder_not_comfy' };
  return {
    ok: true,
    candidate: toCandidate(
      {
        id: `manual:${root}`,
        flavor: 'manual',
        label: `ComfyUI (${path.basename(root) || root})`,
        version: null,
        root,
        outputDir: layout.outputDir,
        inputDir: layout.inputDir,
        modelsDir: layout.modelsDir,
        foundIn: root,
      },
      libraryDir,
      registeredPaths,
      pathExists,
    ),
  };
}

/**
 * Accepts `http(s)://host:port[/prefix]` or a bare `host:port`; no credentials, query or
 * fragment, as the Comfy runtime requires.
 */
export function normalizeComfyServerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
  } catch {
    return null;
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return null;
  }
  return url.toString().replace(/\/+$/, '');
}

/** Loopback URLs to probe: each install's own ports first (Desktop before 8188), then the defaults. */
export function comfyProbeUrls(installs: readonly ComfyInstallCandidate[]) {
  return uniquePorts([
    ...installs.flatMap((install) => install.portHints ?? []),
    ...FALLBACK_PORTS,
  ]).map((port) => `http://127.0.0.1:${port}`);
}

/** Read-only `GET /system_stats` on each URL in order; the first ComfyUI that answers wins. */
export async function probeComfyServer(
  urls: readonly string[],
  timeoutMs = 250,
  fetchImpl: typeof fetch = fetch,
): Promise<{ url: string; version: string | null } | null> {
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${url}/system_stats`, { signal: controller.signal });
      if (!response.ok) continue;
      const body = asRecord(await response.json().catch(() => null));
      const system = asRecord(body?.system);
      if (system && ('comfyui_version' in system || 'os' in system)) {
        return { url, version: cleanText(system.comfyui_version) };
      }
    } catch {
      // Nothing answering as ComfyUI at this URL.
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
