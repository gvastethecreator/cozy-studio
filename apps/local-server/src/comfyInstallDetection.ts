import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ComfyInstallCandidate } from '../../../packages/shared/src/outputSources';
import { isPathInside } from './pathContainment';
import { isAbsolutePlatformPath } from './platformHome';

export interface DetectComfyInstallsDependencies {
  libraryDir: string;
  registeredPaths?: ReadonlySet<string>;
  env?: Record<string, string | undefined>;
  homeDir?: string;
  appDataDir?: string;
  localAppDataDir?: string;
  pathExists?: (candidatePath: string) => boolean;
  isFile?: (candidatePath: string) => boolean;
  readTextFile?: (candidatePath: string) => string;
  readDir?: (dirPath: string) => { name: string; isDirectory: () => boolean }[];
}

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

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function cleanDir(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && isAbsolutePlatformPath(trimmed) ? path.resolve(trimmed) : null;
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
  const canonical =
    process.platform === 'win32' ? normalizedOutput.toLowerCase() : normalizedOutput;
  if (registeredPaths.has(canonical)) return 'registered';
  return pathExists(normalizedOutput) ? 'detected' : 'missing';
}

export function detectComfyInstalls({
  libraryDir,
  registeredPaths = new Set<string>(),
  env = process.env,
  homeDir = os.homedir(),
  appDataDir = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming'),
  localAppDataDir = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local'),
  pathExists: rawPathExists = defaultPathExists,
  isFile: rawIsFile = defaultIsFile,
  readTextFile: rawReadTextFile = (filePath) => readFileSync(filePath, 'utf8'),
  readDir: rawReadDir = defaultReadDir,
}: DetectComfyInstallsDependencies): ComfyInstallCandidate[] {
  // A locked or unreadable Comfy file or folder counts as absent, so one bad path never fails
  // the whole Import sources panel.
  const safely =
    <T>(read: (candidatePath: string) => T, fallback: T) =>
    (candidatePath: string) => {
      try {
        return read(candidatePath);
      } catch {
        return fallback;
      }
    };
  const pathExists = safely(rawPathExists, false);
  const isFile = safely(rawIsFile, false);
  const readTextFile = safely(rawReadTextFile, '');
  const readDir = safely(rawReadDir, []);
  const installs: ComfyInstallCandidate[] = [];
  const seenKeys = new Set<string>();

  const pushCandidate = (candidate: Omit<ComfyInstallCandidate, 'outputSourceId' | 'status'>) => {
    const normalizedRoot = path.resolve(candidate.root);
    const normalizedOutput = candidate.outputDir ? path.resolve(candidate.outputDir) : null;
    const key = `${candidate.flavor}:${normalizedRoot.toLowerCase()}:${(normalizedOutput ?? '').toLowerCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    installs.push({
      ...candidate,
      root: normalizedRoot,
      outputDir: normalizedOutput,
      inputDir: candidate.inputDir ? path.resolve(candidate.inputDir) : null,
      outputSourceId: normalizedOutput ? stableSourceId(normalizedOutput) : '',
      status: buildStatus(normalizedOutput, libraryDir, registeredPaths, pathExists),
    });
  };

  // 1. Comfy Desktop (%APPDATA%\Comfy Desktop\{settings,installations}.json)
  const desktopConfigRoot = path.join(appDataDir, 'Comfy Desktop');
  const desktopSettingsPath = path.join(desktopConfigRoot, 'settings.json');
  const desktopInstallsPath = path.join(desktopConfigRoot, 'installations.json');
  let sharedOutputDir: string | null = null;
  let sharedInputDir: string | null = null;
  let desktopInstallRoot: string | null = null;

  if (isFile(desktopSettingsPath)) {
    const parsed = safeJsonParse(readTextFile(desktopSettingsPath));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      desktopInstallRoot = cleanDir(record.installDir);
      sharedOutputDir = cleanDir(record.outputDir);
      sharedInputDir = cleanDir(record.inputDir);
    }
  }
  if (!sharedOutputDir) {
    const fallbackShared = path.join(localAppDataDir, 'Comfy-Desktop', 'ComfyUI-Shared', 'output');
    if (pathExists(fallbackShared)) sharedOutputDir = fallbackShared;
  }
  if (!sharedInputDir) {
    const fallbackInput = path.join(localAppDataDir, 'Comfy-Desktop', 'ComfyUI-Shared', 'input');
    if (pathExists(fallbackInput)) sharedInputDir = fallbackInput;
  }

  let foundDesktopInstall = false;
  if (isFile(desktopInstallsPath)) {
    const parsed = safeJsonParse(readTextFile(desktopInstallsPath));
    if (Array.isArray(parsed)) {
      for (const rawEntry of parsed) {
        if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue;
        const entry = rawEntry as Record<string, unknown>;
        if (entry.sourceId === 'cloud') continue;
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
        const variant =
          typeof entry.variant === 'string' && entry.variant.trim() ? entry.variant.trim() : null;
        const version =
          typeof entry.version === 'string' && entry.version.trim() ? entry.version.trim() : null;
        const name =
          typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : 'Comfy Desktop';
        const suffix = [variant, version ? `v${version}` : null].filter(Boolean).join(' · ');
        pushCandidate({
          id: `desktop:${typeof entry.id === 'string' ? entry.id : installPath}`,
          flavor: 'desktop',
          label: suffix ? `${name} (${suffix})` : name,
          version,
          root: installPath,
          outputDir: effectiveOutput,
          inputDir: pathExists(effectiveInput) ? effectiveInput : null,
          outputIsShared: effectiveOutput === sharedOutputDir && sharedOutputDir !== null,
        });
      }
    }
  }
  if (!foundDesktopInstall && (sharedOutputDir || desktopInstallRoot)) {
    const root = desktopInstallRoot ?? path.dirname(sharedOutputDir ?? desktopConfigRoot);
    pushCandidate({
      id: 'desktop:shared',
      flavor: 'desktop',
      label: 'Comfy Desktop',
      version: null,
      root,
      outputDir: sharedOutputDir,
      inputDir: sharedInputDir,
      outputIsShared: Boolean(sharedOutputDir),
    });
  }

  // 2. Bounded scan of common roots (portable / git / COMFY_DIR / ~/ComfyUI)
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
    const embeddedPython = path.join(root, 'python_embeded');
    const portableComfyMain = path.join(root, 'ComfyUI', 'main.py');
    if (pathExists(embeddedPython) && isFile(portableComfyMain)) {
      const outputDir = path.join(root, 'ComfyUI', 'output');
      const inputDir = path.join(root, 'ComfyUI', 'input');
      pushCandidate({
        id: `portable:${root}`,
        flavor: 'portable',
        label: 'ComfyUI Portable',
        version: null,
        root,
        outputDir: pathExists(outputDir) ? outputDir : null,
        inputDir: pathExists(inputDir) ? inputDir : null,
      });
      continue;
    }

    const gitMain = path.join(root, 'main.py');
    const gitCliArgs = path.join(root, 'comfy', 'cli_args.py');
    const gitCustomNodes = path.join(root, 'custom_nodes');
    if (isFile(gitMain) && (isFile(gitCliArgs) || pathExists(gitCustomNodes))) {
      const outputDir = path.join(root, 'output');
      const inputDir = path.join(root, 'input');
      pushCandidate({
        id: `git:${root}`,
        flavor: 'git',
        label: `ComfyUI (${path.basename(root)})`,
        version: null,
        root,
        outputDir: pathExists(outputDir) ? outputDir : null,
        inputDir: pathExists(inputDir) ? inputDir : null,
      });
    }
  }

  return installs;
}

const DEFAULT_COMFY_PORTS = [8188, 8189, 8190, 8191];

export async function probeRunningComfyServer(
  ports: readonly number[] = DEFAULT_COMFY_PORTS,
  timeoutMs = 250,
): Promise<{ url: string; version?: string | null } | null> {
  for (const port of ports) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/system_stats`, {
        signal: controller.signal,
      });
      if (!response.ok) continue;
      const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      const system =
        body && typeof body.system === 'object' && body.system !== null
          ? (body.system as Record<string, unknown>)
          : null;
      if (system && ('comfyui_version' in system || 'os' in system)) {
        return {
          url: `http://127.0.0.1:${port}`,
          version: typeof system.comfyui_version === 'string' ? system.comfyui_version : null,
        };
      }
    } catch {
      // No ComfyUI instance listening on this loopback port.
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
