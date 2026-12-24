import { createHash } from 'node:crypto';
import { existsSync, type Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { resolveStudioDataRoot } from './config';
import {
  CODE_EXTENSION_CHECKSUMS_FILE,
  readManifestId,
  recoverInterruptedSwaps,
} from './extensionInstaller';
import {
  EXTENSION_LAYERS,
  EXTENSION_MANIFEST_FILE,
  parseExtensionManifest,
  type ExtensionManifest,
  type InvalidExtensionFolder,
} from '../../../packages/shared/src/extensions';
import {
  parseCodeExtensionManifest,
  type CodeExtensionManifest,
} from '../../../packages/shared/src/extensionApi/manifest';

/** One extension found in an Extension Source folder (ADR 0011). */
export interface InstalledExtension {
  manifest: ExtensionManifest;
  root: string;
  source: string;
  /** Optional layers present on disk, such as `cards`. */
  layers: string[];
}

/** A code extension found in an Extension Source folder (ADR 0016); the extension host runs it. */
export interface InstalledCodeExtension {
  manifest: CodeExtensionManifest;
  root: string;
  source: string;
}

export interface ExtensionListing {
  /** Style-pack extensions. */
  extensions: InstalledExtension[];
  codeExtensions: InstalledCodeExtension[];
  /** Folders that looked like extensions but failed validation, with their issues. */
  invalid: InvalidExtensionFolder[];
}

type ParsedManifest =
  | { ok: true; kind: 'style-pack'; manifest: ExtensionManifest }
  | { ok: true; kind: 'code'; manifest: CodeExtensionManifest }
  | { ok: false; issues: string[] };

function parseAnyManifest(raw: unknown): ParsedManifest {
  if (raw && typeof raw === 'object' && (raw as { kind?: unknown }).kind === 'code') {
    const parsed = parseCodeExtensionManifest(raw);
    return parsed.ok ? { ok: true, kind: 'code', manifest: parsed.manifest } : parsed;
  }
  const parsed = parseExtensionManifest(raw);
  return parsed.ok ? { ok: true, kind: 'style-pack', manifest: parsed.manifest } : parsed;
}

/** The manifest of the extension that a folder's name says it holds; null for anything else. */
async function readNamedManifest(folder: string, id: string) {
  const parsed = parseAnyManifest(
    JSON.parse(await readFile(path.join(folder, EXTENSION_MANIFEST_FILE), 'utf8')),
  );
  return parsed.ok && parsed.manifest.id === id ? parsed : null;
}

/** Whether a folder has every file that its own manifest, or its checksum list, names. */
async function isCompleteExtension(folder: string, id: string) {
  try {
    const parsed = await readNamedManifest(folder, id);
    if (!parsed) return false;
    if (parsed.kind === 'style-pack') {
      for (const file of Object.values(parsed.manifest.files))
        JSON.parse(await readFile(path.join(folder, file), 'utf8'));
      return true;
    }
    const { files } = JSON.parse(
      await readFile(path.join(folder, CODE_EXTENSION_CHECKSUMS_FILE), 'utf8'),
    ) as { files: Record<string, string> };
    for (const [name, sha256] of Object.entries(files)) {
      const target = insideRoot(folder, name);
      if (!target) return false;
      if (
        createHash('sha256')
          .update(await readFile(target))
          .digest('hex') !== sha256
      )
        return false;
    }
    return EXTENSION_MANIFEST_FILE in files;
  } catch {
    return false;
  }
}

/** A layer has no manifest: it must have a known name and hold only images with content. */
async function isCompleteLayer(folder: string, name: string) {
  if (!EXTENSION_LAYERS.some((known) => known === name)) return false;
  const files = await readdir(folder, { withFileTypes: true, recursive: true });
  for (const file of files) {
    if (file.isDirectory()) continue;
    if (!file.isFile() || !/\.(webp|png|jpe?g|avif)$/i.test(file.name)) return false;
    if ((await stat(path.join(file.parentPath, file.name))).size === 0) return false;
  }
  return files.some((file) => file.isFile());
}

/** Not a folder that a swap uses while it works. */
const isExtensionFolder = (entry: Dirent) =>
  entry.isDirectory() && !entry.name.includes('.stage-') && !entry.name.includes('.previous-');

/**
 * Restores the interrupted installs of the install folder: extensions, then the style-pack layers.
 * Returns whether a copy had to wait because Studio could not read an installed extension.
 */
async function recoverInstallFolder(source: string) {
  if (!existsSync(source)) return false;
  let waiting = false;
  await recoverInterruptedSwaps(source, async (folder, id) => {
    // Its folder can have another name. Then the extension is not missing, and a second one would
    // stay after an uninstall.
    let unreadable: unknown;
    for (const entry of await readdir(source, { withFileTypes: true })) {
      if (!isExtensionFolder(entry)) continue;
      try {
        if ((await readManifestId(path.join(source, entry.name))) === id) return false;
      } catch (error) {
        unreadable = error;
      }
    }
    // The folder that Studio cannot read may be this extension. Only the stage of the same swap
    // proves that the swap never finished: a finished one has no stage any more.
    const operation = path.basename(folder).slice(`${id}.previous-`.length);
    if (unreadable && !existsSync(path.join(source, `${id}.stage-${operation}`))) {
      waiting = true;
      throw unreadable;
    }
    return isCompleteExtension(folder, id);
  });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const root = path.join(source, entry.name);
    // A folder that is not a style pack under its own name is not the installer's to touch.
    const parsed = await readNamedManifest(root, entry.name).catch(() => null);
    if (parsed?.kind === 'style-pack') await recoverInterruptedSwaps(root, isCompleteLayer, root);
  }
  return waiting;
}

export interface ExtensionStore {
  /** Cached listing; pass refresh after installing or removing an extension. */
  list(options?: { refresh?: boolean }): Promise<ExtensionListing>;
  /** Reads a file inside an extension; null when the extension or file does not exist. */
  readFile(extensionId: string, relativePath: string): Promise<Buffer | null>;
}

const DEFAULT_BUILT_IN_SOURCE = path.join('.local', 'extensions', 'builtin');

/** Folder that receives extensions installed from remote sources. */
export function resolveExtensionInstallDir(
  env: Record<string, string | undefined> = process.env,
  cwd = process.cwd(),
) {
  return env.STUDIO_EXTENSION_INSTALL_DIR
    ? path.resolve(cwd, env.STUDIO_EXTENSION_INSTALL_DIR)
    : path.join(resolveStudioDataRoot(env), 'Extensions');
}

/**
 * Local Extension Sources, in priority order: the install folder first, so an installed version
 * replaces a built-in one, then `STUDIO_EXTENSION_SOURCES` (path-delimited) or the built-in folder.
 */
export function resolveExtensionSources(
  env: Record<string, string | undefined> = process.env,
  cwd = process.cwd(),
) {
  const configured = env.STUDIO_EXTENSION_SOURCES?.split(path.delimiter).filter(Boolean);
  const sources = [
    resolveExtensionInstallDir(env, cwd),
    ...(configured?.length ? configured : [DEFAULT_BUILT_IN_SOURCE]).map((source) =>
      path.resolve(cwd, source),
    ),
  ];
  return [...new Set(sources)];
}

function insideRoot(root: string, relativePath: string) {
  const resolved = path.resolve(root, relativePath);
  return resolved.startsWith(`${path.resolve(root)}${path.sep}`) ? resolved : null;
}

export function createExtensionStore(sources: string[]): ExtensionStore {
  let recovered: Promise<boolean> | null = null;

  async function scan(): Promise<ExtensionListing> {
    // The first source is the install folder, the only one Studio writes to.
    recovered ??= recoverInstallFolder(sources[0]).catch((error) => {
      console.warn('[extensions] Interrupted installs could not be checked', error);
      return false;
    });
    // A copy that had to wait gets another try at the next scan.
    if (await recovered) recovered = null;
    const extensions: InstalledExtension[] = [];
    const codeExtensions: InstalledCodeExtension[] = [];
    const invalid: ExtensionListing['invalid'] = [];
    const seen = new Set<string>();
    const manifests = await Promise.all(
      sources.map(async (source) => {
        if (!existsSync(source)) return [];
        const entries = await readdir(source, { withFileTypes: true });
        return Promise.all(
          entries.filter(isExtensionFolder).map(async (entry) => {
            const root = path.join(source, entry.name);
            const manifestPath = path.join(root, EXTENSION_MANIFEST_FILE);
            if (!existsSync(manifestPath)) return null;
            try {
              const raw: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
              return { root, source, parsed: parseAnyManifest(raw) };
            } catch {
              return {
                root,
                source,
                parsed: { ok: false as const, issues: ['extension.json is not valid JSON'] },
              };
            }
          }),
        );
      }),
    );
    // Promise.all preserves input order: earlier sources still win duplicate ids.
    for (const entries of manifests) {
      for (const entry of entries) {
        if (!entry) continue;
        const { root, source, parsed } = entry;
        if (!parsed.ok) {
          invalid.push({ folder: root, issues: parsed.issues });
          continue;
        }
        if (seen.has(parsed.manifest.id)) continue;
        seen.add(parsed.manifest.id);
        if (parsed.kind === 'code') {
          codeExtensions.push({ manifest: parsed.manifest, root, source });
          continue;
        }
        const layers = EXTENSION_LAYERS.filter((layer) => existsSync(path.join(root, layer)));
        extensions.push({ manifest: parsed.manifest, root, source, layers });
      }
    }
    extensions.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
    codeExtensions.sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
    return { extensions, codeExtensions, invalid };
  }

  let cached: Promise<ExtensionListing> | null = null;
  function list(options: { refresh?: boolean } = {}) {
    if (!cached || options.refresh) cached = scan();
    return cached;
  }

  return {
    list,
    async readFile(extensionId, relativePath) {
      const extension = (await list()).extensions.find((item) => item.manifest.id === extensionId);
      if (!extension) return null;
      const filePath = insideRoot(extension.root, relativePath);
      if (!filePath || !existsSync(filePath) || !(await stat(filePath)).isFile()) return null;
      return readFile(filePath);
    },
  };
}
