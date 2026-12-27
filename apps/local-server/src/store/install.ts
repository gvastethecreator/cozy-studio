import { stylePackCardCheck } from '../stylePackCards';
import { createRequire } from 'node:module';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import studioPackage from '../../../../package.json';
import {
  compareExtensionVersions,
  EXTENSION_MANIFEST_FILE,
  parseExtensionManifest,
} from '../../../../packages/shared/src/extensions';
import type { StoreLayerName } from '../../../../packages/shared/src/store';
import { isRecord } from '../../../../packages/shared/src/types';
import { PACK_SOURCE_FILE, replaceFolder } from '../extensionInstaller';
import type { ExtensionStore } from '../extensionStore';
import { archiveEntries, readEntry } from '../zipEntries';
import { StoreError } from './errors';

const { satisfies } = createRequire(import.meta.url)('semver') as {
  satisfies: (version: string, range: string, options: { includePrerelease: boolean }) => boolean;
};

const MAX_EXPANDED_BYTES = 512 * 1024 * 1024;
const MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const IMAGE = '[a-zA-Z0-9_-][a-zA-Z0-9._-]*\\.(?:webp|png|jpe?g|avif)';
const PACK_FILE = new RegExp(`^(?:[a-z0-9][a-z0-9_-]*\\.json|(?:cards|thumbnails)/(?:${IMAGE})?)$`);
const CARDS_FILE = new RegExp(`^${IMAGE}$`);
/** Names Windows resolves to a device whatever their ending is. */
const DEVICE = /(?:^|\/)(?:con|prn|aux|nul|com\d|lpt\d)\./i;

function reject(message: string): never {
  throw new StoreError('damaged', message);
}

/** Reads a layer into memory: data files and pictures in known places, nothing else. */
function readLayer(archive: Buffer, name: StoreLayerName, budget: { left: number }) {
  const pattern = name === 'pack' ? PACK_FILE : CARDS_FILE;
  const files = new Map<string, Buffer>();
  const seen = new Set<string>();
  for (const entry of archiveEntries(
    archive,
    (file) => pattern.test(file) && !DEVICE.test(file),
    reject,
  ).values()) {
    if (entry.name.endsWith('/')) continue;
    // Two names that differ only in case are one file on Windows and macOS.
    if (seen.has(entry.name.toLowerCase())) reject('Two files share a name.');
    seen.add(entry.name.toLowerCase());
    const limit = entry.name.endsWith('.json') ? MAX_JSON_BYTES : MAX_IMAGE_BYTES;
    if (entry.size === 0) {
      files.set(entry.name, Buffer.alloc(0));
      continue;
    }
    const bytes = readEntry(entry, Math.min(limit, budget.left), reject);
    budget.left -= bytes.byteLength;
    files.set(entry.name, bytes);
  }
  return files;
}

function readJson(files: ReadonlyMap<string, Buffer>, name: string): unknown {
  const bytes = files.get(name);
  if (!bytes) return reject(`The pack has no ${name}.`);
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return reject(`${name} is not valid JSON.`);
  }
}

function checkPack(files: ReadonlyMap<string, Buffer>, expected: { id: string; version: string }) {
  const parsed = parseExtensionManifest(readJson(files, EXTENSION_MANIFEST_FILE));
  if (!parsed.ok) return reject(parsed.issues.join('; '));
  const { manifest } = parsed;
  if (manifest.id !== expected.id || manifest.version !== expected.version)
    return reject('The pack is not the one in the signed release.');
  // A prerelease Studio, such as 1.0.0-beta.1, meets the ranges of its stable version.
  if (!satisfies(studioPackage.version, manifest.studio, { includePrerelease: true }))
    throw new StoreError('incompatible', `This pack needs Studio ${manifest.studio}.`);
  const listed = new Set([EXTENSION_MANIFEST_FILE, ...Object.values(manifest.files)]);
  for (const name of files.keys())
    if (name.endsWith('.json') && !listed.has(name)) reject(`${name} is not part of the pack.`);
  for (const name of listed) readJson(files, name);
  const runtime = readJson(files, manifest.files.runtime);
  if (
    !isRecord(runtime) ||
    runtime.id !== manifest.stylePack.id ||
    !Array.isArray(runtime.presets) ||
    runtime.presets.length !== manifest.stylePack.presetCount
  )
    reject('The styles do not match the pack description.');
  return manifest;
}

const IMAGE_TYPES: Record<string, string> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  avif: 'image/avif',
};

export interface PackContents {
  title: string;
  styles: number;
  styleId: string;
  pictures: { type: string; bytes: Buffer }[];
}

/** What a verified pack holds, with up to `limit` of its sample pictures, without installing it. */
export function readSignedPack(
  archive: Buffer,
  expected: { id: string; version: string },
  limit: number,
): PackContents {
  const files = readLayer(archive, 'pack', { left: MAX_EXPANDED_BYTES });
  const { title, stylePack, files: names } = checkPack(files, expected);
  const preview = names.preview ? readJson(files, names.preview) : null;
  const samples = isRecord(preview) && Array.isArray(preview.samples) ? preview.samples : [];
  const pictures = samples.slice(0, limit).flatMap((sample: unknown) => {
    const image = isRecord(sample) && typeof sample.image === 'string' ? sample.image : '';
    // The large card, when the pack carries it, instead of its thumbnail.
    const name = files.has(`cards/${path.posix.basename(image)}`)
      ? `cards/${path.posix.basename(image)}`
      : image;
    const bytes = files.get(name);
    const type = IMAGE_TYPES[path.posix.extname(name).slice(1).toLowerCase()];
    return bytes && type ? [{ type, bytes }] : [];
  });
  return { title, styles: stylePack.presetCount, styleId: stylePack.id, pictures };
}

/** Runs a write under the write control of Studio, or refuses it. */
export type InstallGuard = <T>(run: () => Promise<T>) => Promise<T>;

/** Where a signed pack came from. Only the same place may replace it later. */
export interface PackSource {
  kind: 'store' | 'gift';
  origin: string;
}

export const occupied = () =>
  new StoreError('occupied', 'Another extension of this Studio already has this identifier.');

/** A newer version is already here. */
class Superseded extends Error {
  constructor(readonly version: string) {
    super('A newer version is already installed.');
  }
}

/**
 * What holds the place of a pack now, read from disk. Studio may replace it only when it is the
 * active style pack in its own folder and the receipt beside it names the same styles and the same
 * source. Neither half proves anything alone, so everything else stays: a code extension, a
 * built-in or linked pack, one of another source, and a folder whose manifest is unreadable.
 */
export async function packInPlace({
  id,
  installDir,
  store,
  source,
  refresh = true,
}: {
  id: string;
  installDir: string;
  store: ExtensionStore;
  source: PackSource;
  /** False for a page that only shows what there is. */
  refresh?: boolean;
}) {
  const { extensions, codeExtensions } = await store.list({ refresh });
  const root = path.join(installDir, id);
  const active = extensions.find(({ manifest }) => manifest.id === id);
  const code = codeExtensions.some(({ manifest }) => manifest.id === id);
  const folder = await lstat(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  // Studio itself writes this file together with the pack, and never takes it from an archive.
  const receipt: unknown = folder?.isDirectory()
    ? await readFile(path.join(root, PACK_SOURCE_FILE), 'utf8')
        .then((text) => JSON.parse(text) as unknown)
        .catch(() => null)
    : null;
  const mine =
    isRecord(receipt) &&
    receipt.kind === source.kind &&
    receipt.origin === source.origin &&
    active !== undefined &&
    path.resolve(active.root) === path.resolve(root) &&
    receipt.styleId === active.manifest.stylePack.id &&
    !code;
  const taken = Boolean(active || folder || code);
  return {
    version: active?.manifest.version ?? null,
    styleId: active?.manifest.stylePack.id ?? null,
    title: active?.manifest.title ?? null,
    taken,
    replaceable: !taken || mine,
  };
}

/**
 * Installs a signed pack whose archives already match their signed sha256. Everything is read and
 * checked in memory, written to a staging folder with all its layers, and swapped in with one
 * rename. The version in use survives every failure. The last look happens when the installer's queue
 * reaches this pack, right before the swap: `confirm` says whether the install is still wanted and
 * allowed, a newer version stays, and so does anything that is not the same pack of the same source.
 * Returns the version in use.
 */
export async function installSignedPack({
  id,
  version,
  layers,
  installDir,
  store,
  source,
  confirm,
}: {
  id: string;
  version: string;
  layers: ReadonlyMap<StoreLayerName, Buffer>;
  installDir: string;
  store: ExtensionStore;
  source: PackSource;
  /** Throws when the reason for this install ended while it waited for its turn. */
  confirm?: () => void | Promise<void>;
}): Promise<{ version: string }> {
  const pack = layers.get('pack');
  if (!pack) return reject('The release has no pack.');
  const budget = { left: MAX_EXPANDED_BYTES };
  const files = readLayer(pack, 'pack', budget);
  const manifest = checkPack(files, { id, version });
  const cards = layers.get('cards');
  if (cards) {
    const names = new Set([...files.keys()].map((name) => name.toLowerCase()));
    for (const [name, bytes] of readLayer(cards, 'cards', budget)) {
      if (names.has(`cards/${name}`.toLowerCase())) reject('Two layers hold the same picture.');
      files.set(`cards/${name}`, bytes);
    }
  }
  const check = stylePackCardCheck((name) => new StoreError('damaged', `Cannot read ${name}.`));
  for (const [name, bytes] of files) {
    if (name.startsWith('cards/') || name.startsWith('thumbnails/')) await check.add(name, bytes);
  }
  await check.flush();
  const styleId = manifest.stylePack.id;
  const root = path.join(installDir, id);
  try {
    await replaceFolder(
      root,
      async (stage) => {
        for (const folder of new Set([...files.keys()].map((name) => path.dirname(name))))
          await mkdir(path.join(stage, folder), { recursive: true });
        for (const [name, bytes] of files) await writeFile(path.join(stage, name), bytes);
        await writeFile(path.join(stage, PACK_SOURCE_FILE), JSON.stringify({ ...source, styleId }));
      },
      {
        beforeSwap: async () => {
          const current = await packInPlace({ id, installDir, store, source });
          await confirm?.();
          if (!current.replaceable || (current.taken && current.styleId !== styleId))
            throw occupied();
          if (current.version && compareExtensionVersions(version, current.version) <= 0)
            throw new Superseded(current.version);
        },
        validateInstalled: async () => {
          const active = (await store.list({ refresh: true })).extensions.find(
            (item) => item.manifest.id === id,
          );
          if (
            !active ||
            path.resolve(active.root) !== path.resolve(root) ||
            active.manifest.version !== version
          )
            reject('Studio could not read the installed pack.');
        },
      },
    );
  } catch (error) {
    if (error instanceof Superseded) return { version: error.version };
    await store.list({ refresh: true }).catch(() => undefined);
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC')
      throw new StoreError('space', 'There is not enough free space.');
    throw error;
  }
  return { version };
}
