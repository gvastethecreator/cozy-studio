import {
  serverText,
  withServerText,
  type ServerText,
} from '../../../packages/shared/src/serverMessages';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import JSZip from 'jszip';
import {
  EXTENSION_MANIFEST_FILE,
  parseExtensionManifest,
  type ExtensionManifest,
  type ExtensionReleaseAsset,
  type ExtensionReleaseEntry,
  type ExtensionReleaseLayer,
} from '../../../packages/shared/src/extensions';
import {
  isSafeExtensionPath,
  parseCodeExtensionManifest,
  type CodeExtensionManifest,
} from '../../../packages/shared/src/extensionApi/manifest';

export interface ExtensionCompatibilityIssue {
  reason: string;
  reasonText: ServerText;
}

export class ExtensionInstallError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtensionInstallError';
  }
}

function safeEntryPath(root: string, name: string) {
  const target = path.resolve(root, name);
  if (!target.startsWith(`${path.resolve(root)}${path.sep}`))
    throw new ExtensionInstallError(`Archive entry escapes the extension folder: ${name}`);
  return target;
}

function verifyArchive(
  label: string,
  archive: Uint8Array,
  expected: { sha256: string; bytes: number },
) {
  if (archive.byteLength !== expected.bytes)
    throw withServerText(
      new ExtensionInstallError(`${label}: expected ${expected.bytes} bytes`),
      serverText('extension.bytes', { id: label, bytes: expected.bytes }),
    );
  const sha256 = createHash('sha256').update(archive).digest('hex');
  if (sha256 !== expected.sha256)
    throw withServerText(
      new ExtensionInstallError(`${label}: sha256 mismatch`),
      serverText('extension.checksum', { id: label }),
    );
}

/** Which signed source installed a pack (ADR 0025). Studio writes it; an archive cannot bring one. */
export const PACK_SOURCE_FILE = '.cozy-source.json';

/** Also the spellings that Windows takes for the same file: other case, a final dot, a stream. */
const isPackSource = (name: string) =>
  path
    .basename(name)
    .toLowerCase()
    .replace(/:.*$/, '')
    .replace(/[. ]+$/, '') === PACK_SOURCE_FILE;

async function extractZip(zip: JSZip, targetDir: string) {
  for (const file of Object.values(zip.files)) {
    const target = safeEntryPath(targetDir, file.name);
    if (isPackSource(file.name)) continue;
    if (file.dir) {
      await mkdir(target, { recursive: true });
      continue;
    }
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, await file.async('uint8array'));
  }
}

// ponytail: global write queue protects parent/layer swaps; use per-extension queues if throughput matters.
let installWriteQueue = Promise.resolve();

function enqueueWrite(run: () => Promise<void>) {
  const result = installWriteQueue.then(run);
  installWriteQueue = result.catch(() => undefined);
  return result;
}

const LOCK_WAIT_MS = 30_000;
const SQLITE_BUSY = 5;

/**
 * Takes the lock of one target; null while someone else holds it. The lock is a database
 * transaction, so it also excludes other processes and ends with the process that holds it.
 */
async function tryLock(target: string) {
  const folder = path.join(path.dirname(target), '.locks');
  await mkdir(folder, { recursive: true });
  const lock = new DatabaseSync(path.join(folder, `${path.basename(target)}.lock`));
  try {
    lock.exec('PRAGMA busy_timeout = 0; PRAGMA journal_mode = MEMORY; BEGIN EXCLUSIVE');
  } catch (error) {
    lock.close();
    if ((error as { errcode?: number }).errcode === SQLITE_BUSY) return null;
    throw error;
  }
  return () => lock.close();
}

function busy(target: string) {
  const id = path.basename(target);
  return withServerText(
    new ExtensionInstallError(
      `Another Studio may be changing ${id}. Close any other open Studio and try again. If it continues, restart the computer.`,
    ),
    serverText('extension.busy', { id }),
  );
}

function unreadable(id: string, folder: string) {
  return withServerText(
    new ExtensionInstallError(
      `Studio could not read a copy of ${id}, so it removed nothing. Try again. If it continues, check the permissions of ${folder}`,
    ),
    serverText('extension.unreadable', { id, folder }),
  );
}

async function waitForLock(target: string) {
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const unlock = await tryLock(target);
    if (unlock) return unlock;
    if (Date.now() > deadline) throw busy(target);
    await sleep(100);
  }
}

interface ReplaceOptions {
  /** Last look, after the wait for the turn and right before the first rename. It may refuse. */
  beforeSwap?: () => Promise<void>;
  validateInstalled?: () => Promise<void>;
  replaceExisting?: boolean;
  /** The folder whose lock covers this swap: a layer shares the lock of its extension. */
  lockTarget?: string;
}

// A stage name can outlive its directory. Bind the receipt to the exact folder
// created by this swap, before any extraction, and keep it outside the package.
async function stageIdentity(folder: string) {
  const info = await lstat(folder, { bigint: true });
  if (!info.isDirectory() || !info.ino || !info.birthtimeNs) return null;
  return JSON.stringify([
    path.resolve(folder),
    String(info.dev),
    String(info.ino),
    String(info.birthtimeNs),
  ]);
}

async function recordStage(folder: string) {
  const identity = await stageIdentity(folder);
  if (!identity) return false;
  await writeFile(folder + '.owner', identity, { flag: 'wx', flush: true });
  return true;
}

async function plainTree(folder: string): Promise<boolean> {
  for (const entry of await readdir(folder)) {
    const child = path.join(folder, entry);
    const info = await lstat(child);
    if (info.isDirectory() ? !(await plainTree(child)) : !info.isFile() || info.nlink !== 1)
      return false;
  }
  return true;
}

async function discardInterruptedStage(folder: string) {
  const receipt = folder + '.owner';
  const info = await lstat(receipt);
  if (!info.isFile() || info.nlink !== 1 || info.size > 8192) return;
  const recorded = await readFile(receipt, 'utf8');
  if (recorded !== (await stageIdentity(folder)) || path.relative(folder, await realpath(folder)))
    return;
  if (
    !(await plainTree(folder)) ||
    recorded !== (await stageIdentity(folder)) ||
    path.relative(folder, await realpath(folder))
  )
    return;
  await rm(folder, { recursive: true });
  await unlink(receipt);
}

/** Extracts into a staging folder, then swaps it in; the previous folder survives any failure. */
export function replaceFolder(
  finalDir: string,
  fill: (stageDir: string) => Promise<void>,
  {
    beforeSwap,
    validateInstalled,
    replaceExisting = true,
    lockTarget = finalDir,
  }: ReplaceOptions = {},
) {
  return enqueueWrite(async () => {
    const operation = `${process.pid}-${randomUUID()}`;
    const stageDir = `${finalDir}.stage-${operation}`;
    const previousDir = `${finalDir}.previous-${operation}`;
    let created = false;
    let recorded = false;
    let movedPrevious = false;
    let installedStage = false;
    let unlock: (() => void) | undefined;
    try {
      await mkdir(path.dirname(stageDir), { recursive: true });
      await mkdir(stageDir);
      created = true;
      recorded = await recordStage(stageDir);
      await fill(stageDir);
      unlock = await waitForLock(lockTarget);
      await beforeSwap?.();
      if (existsSync(finalDir)) {
        if (!replaceExisting)
          throw withServerText(
            new ExtensionInstallError('This extension is already installed'),
            serverText('extension.installed'),
          );
        await rename(finalDir, previousDir);
        movedPrevious = true;
      }
      await rename(stageDir, finalDir);
      installedStage = true;
      await validateInstalled?.();
    } catch (error) {
      try {
        if (installedStage) await rename(finalDir, stageDir);
        if (movedPrevious) await rename(previousDir, finalDir);
      } finally {
        unlock?.();
        if (created) await rm(stageDir, { recursive: true, force: true });
        if (recorded) await unlink(stageDir + '.owner');
      }
      throw error;
    }
    try {
      if (recorded) await unlink(stageDir + '.owner');
      // It gives up its name first: a copy called previous is always whole, never half deleted.
      if (movedPrevious) await rename(previousDir, stageDir);
      await rm(stageDir, { recursive: true, force: true });
    } catch (error) {
      console.warn('[extensions:install] Previous folder cleanup failed', error);
    } finally {
      unlock();
    }
  });
}

/** The names of `replaceFolder`. The stage of an earlier Studio version has no unique part. */
const PID = '([1-9]\\d*)';
const UNIQUE = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const LEFTOVER = new RegExp(`^(.+)\\.(?:stage-${PID}(?:-${UNIQUE})?|previous-${PID}-${UNIQUE})$`);

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/**
 * Whether the process that made the folder may still be at work on it. Systems use a process id
 * again, but no process outlives a restart: a folder from before the last one is never active.
 */
async function isActive(folder: string, pid: number) {
  if (pid === process.pid || !isRunning(pid)) return false;
  const changed = (await stat(folder).catch(() => null))?.ctimeMs ?? Infinity;
  return changed >= Date.now() - os.uptime() * 1000;
}

/** The stage and previous folders that swaps left in `parent`. */
async function readLeftovers(parent: string) {
  const leftovers = [];
  for (const entry of await readdir(parent, { withFileTypes: true })) {
    const match = entry.isDirectory() ? LEFTOVER.exec(entry.name) : null;
    if (!match) continue;
    const folder = path.join(parent, entry.name);
    leftovers.push({
      folder,
      name: match[1],
      previous: match[3] !== undefined,
      pid: Number(match[2] ?? match[3]),
      active: await isActive(folder, Number(match[2] ?? match[3])),
    });
  }
  return leftovers;
}

/**
 * The id in the manifest of a folder; undefined when it has no manifest or not a valid one. Any
 * other failure is thrown: a file that is only locked for a moment says nothing about the folder.
 */
export async function readManifestId(folder: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path.join(folder, EXTENSION_MANIFEST_FILE), 'utf8'))?.id;
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (error instanceof SyntaxError || ['ENOENT', 'ENOTDIR', 'EISDIR'].includes(code ?? ''))
      return undefined;
    throw error;
  }
}

/** Whether `other` is this same folder, as on a system that ignores case, or no folder at all. */
async function isSameOrMissing(folder: string, other: string) {
  if (folder === other || !existsSync(other)) return true;
  if (!existsSync(folder)) return false;
  const [a, b] = await Promise.all([folder, other].map((one) => stat(one, { bigint: true })));
  return a.dev === b.dev && a.ino === b.ino;
}

/**
 * Finishes the swaps that a crash or a power cut stopped halfway in `parent`: a folder whose final
 * name is missing gets its previous copy back. That needs exactly one previous copy, complete, and
 * no other process at work on it. Only a recorded, abandoned stage may be discarded.
 */
export async function recoverInterruptedSwaps(
  parent: string,
  isComplete: (folder: string, name: string) => Promise<boolean>,
  lockTarget?: string,
) {
  if (path.relative(parent, await realpath(parent))) return;
  const names = new Set((await readLeftovers(parent)).map(({ name }) => name));
  for (const name of names) {
    const finalDir = path.join(parent, name);
    let unlock: (() => void) | null = null;
    try {
      unlock = await tryLock(lockTarget ?? finalDir);
      if (!unlock) continue;
      const leftovers = (await readLeftovers(parent)).filter((leftover) => leftover.name === name);
      const copies = leftovers.filter(({ previous }) => previous);
      if (leftovers.some(({ active }) => active)) continue;
      if (!existsSync(finalDir) && copies.length) {
        if (copies.length > 1 || !(await isComplete(copies[0].folder, name))) {
          console.warn(`[extensions:install] ${name}: no single complete previous copy; all stay`);
          continue;
        }
        await rename(copies[0].folder, finalDir);
        console.warn(`[extensions:install] ${name}: restored after an interrupted install`);
      }
      for (const stage of leftovers) {
        if (stage.previous || isRunning(stage.pid) || !existsSync(stage.folder + '.owner'))
          continue;
        await discardInterruptedStage(stage.folder).catch((error) =>
          console.warn('[extensions:install] Could not verify or remove staging folder', error),
        );
      }
    } catch (error) {
      console.warn(`[extensions:install] ${name}: recovery failed; the copies stay`, error);
    } finally {
      unlock?.();
    }
  }
}

/**
 * Removes an extension that the user uninstalls, with the copies that earlier swaps left behind:
 * otherwise the next start would take one for an interrupted install and bring it back. While
 * another process may be at work on such a copy, or Studio cannot read one, nothing is removed. A
 * folder that is not provably a copy of this extension stays.
 *
 * The installer names the copies after the manifest id. The folder itself can have another name,
 * for example in other case.
 */
export function removeInstalledExtension(root: string, id = path.basename(root)) {
  return enqueueWrite(async () => {
    const target = path.join(path.dirname(root), id);
    const unlock = await waitForLock(target);
    try {
      const isOwn = async (folder: string) => {
        try {
          return (await readManifestId(folder)) === id;
        } catch {
          throw unreadable(id, folder);
        }
      };
      // Somebody replaced the folder after the listing.
      if (existsSync(root) && !(await isOwn(root))) throw busy(target);
      const copies = [];
      // Another folder with the name of the id is another installation, and the copies are its own.
      if (await isSameOrMissing(root, target))
        for (const leftover of await readLeftovers(path.dirname(root)))
          if (leftover.name === id) copies.push({ ...leftover, own: await isOwn(leftover.folder) });
      if (copies.some(({ own, previous, active }) => own && previous && active)) throw busy(target);
      for (const { folder, own, active } of copies) {
        if (active) continue;
        if (own) await rm(folder, { recursive: true, force: true });
        // A stage that got no file yet. `rmdir` keeps a folder that holds anything.
        else await rmdir(folder).catch(() => undefined);
      }
      await rm(root, { recursive: true, force: true });
    } finally {
      unlock();
    }
  });
}

/**
 * Verifies a release archive against its index entry, extracts it into a staging folder and
 * swaps it in (ADR 0011). A failure at any step leaves the installed version untouched.
 */
export async function installExtensionArchive({
  archive,
  entry,
  installDir,
  validateInstalled,
}: {
  archive: Uint8Array;
  entry: ExtensionReleaseEntry;
  installDir: string;
  validateInstalled?: () => Promise<void>;
}): Promise<ExtensionManifest> {
  verifyArchive(entry.id, archive, entry);
  const zip = await JSZip.loadAsync(archive);
  const manifestFile = zip.file(EXTENSION_MANIFEST_FILE);
  if (!manifestFile)
    throw withServerText(
      new ExtensionInstallError(`${entry.id}: archive has no extension.json`),
      serverText('extension.manifest', { id: entry.id }),
    );
  const parsed = parseExtensionManifest(JSON.parse(await manifestFile.async('string')));
  if (!parsed.ok) throw new ExtensionInstallError(`${entry.id}: ${parsed.issues.join('; ')}`);
  if (parsed.manifest.id !== entry.id || parsed.manifest.version !== entry.version)
    throw withServerText(
      new ExtensionInstallError(`${entry.id}: archive does not match the release index`),
      serverText('extension.index', { id: entry.id }),
    );

  await replaceFolder(path.join(installDir, entry.id), (stageDir) => extractZip(zip, stageDir), {
    validateInstalled,
  });
  return parsed.manifest;
}

/** The forward-slash sha256 list inside a code extension archive (ADR 0016 → Trust and signing). */
export const CODE_EXTENSION_CHECKSUMS_FILE = 'sha256sums.json';
const MAX_CODE_EXPANDED_BYTES = 512 * 1024 * 1024;

/** Inflates one entry and stops past `limit`, so forged size metadata cannot bypass it. */
function inflateBounded(file: JSZip.JSZipObject, limit: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    const stream = file.nodeStream();
    stream.on('data', (chunk: Buffer) => {
      bytes += chunk.byteLength;
      if (bytes > limit) {
        stream.pause();
        reject(
          withServerText(
            new ExtensionInstallError('Expanded archive exceeds the size limit'),
            serverText('extension.expanded'),
          ),
        );
      } else chunks.push(chunk);
    });
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.resume();
  });
}

/**
 * Installs a code extension release (ADR 0016): archive size and sha256, safe paths, the manifest,
 * the Studio and API ranges, and every file against the archive's sha256 list. Then one atomic
 * folder swap; the previous version survives any failure. The extension stays off.
 */
export async function installCodeExtensionArchive({
  archive,
  entry,
  installDir,
  isCompatible,
  replaceExisting,
}: {
  archive: Uint8Array;
  entry: ExtensionReleaseEntry;
  installDir: string;
  /** Null when the manifest fits this Studio, else the reason. */
  isCompatible: (manifest: CodeExtensionManifest) => ExtensionCompatibilityIssue | null;
  /** First-run and workflow offers may never replace a user's existing installation. */
  replaceExisting?: boolean;
}): Promise<CodeExtensionManifest> {
  verifyArchive(entry.id, archive, entry);
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(archive);
  } catch {
    throw withServerText(
      new ExtensionInstallError(`${entry.id}: invalid ZIP archive`),
      serverText('extension.zip', { id: entry.id }),
    );
  }
  const entries = Object.values(zip.files);
  if (entries.length > 10_000)
    throw withServerText(
      new ExtensionInstallError(`${entry.id}: too many entries`),
      serverText('extension.entries', { id: entry.id }),
    );
  const files = new Map<string, Uint8Array>();
  let expanded = 0;
  for (const file of entries) {
    const names = [file.name, file.unsafeOriginalName ?? file.name];
    if (!names.every((name) => isSafeExtensionPath(name.replace(/\/$/, ''))))
      throw withServerText(
        new ExtensionInstallError(`${entry.id}: archive entry escapes the extension folder`),
        serverText('extension.escape', { id: entry.id }),
      );
    if (file.unixPermissions && (Number(file.unixPermissions) & 0o170000) === 0o120000)
      throw withServerText(
        new ExtensionInstallError(`${entry.id}: archive cannot contain symbolic links`),
        serverText('extension.links', { id: entry.id }),
      );
    if (file.dir || isPackSource(file.name)) continue;
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- The size cap needs a running total.
    const bytes = await inflateBounded(file, MAX_CODE_EXPANDED_BYTES - expanded);
    expanded += bytes.byteLength;
    files.set(file.name, bytes);
  }
  const read = (name: string) => {
    const bytes = files.get(name);
    if (!bytes)
      throw withServerText(
        new ExtensionInstallError(`${entry.id}: archive has no ${name}`),
        serverText('extension.fileMissing', { id: entry.id, name }),
      );
    try {
      return JSON.parse(Buffer.from(bytes).toString('utf8')) as unknown;
    } catch {
      throw withServerText(
        new ExtensionInstallError(`${entry.id}: ${name} is not valid JSON`),
        serverText('extension.json', { id: entry.id, name }),
      );
    }
  };
  const parsed = parseCodeExtensionManifest(read(EXTENSION_MANIFEST_FILE));
  if (!parsed.ok) throw new ExtensionInstallError(`${entry.id}: ${parsed.issues.join('; ')}`);
  const manifest = parsed.manifest;
  if (manifest.id !== entry.id || manifest.version !== entry.version)
    throw withServerText(
      new ExtensionInstallError(`${entry.id}: archive does not match the release index`),
      serverText('extension.index', { id: entry.id }),
    );
  const offer = entry.workflowOffer;
  if (
    offer &&
    (manifest.title !== entry.title ||
      (entry.labels && JSON.stringify(manifest.labels) !== JSON.stringify(entry.labels)) ||
      JSON.stringify(manifest.code.permissions) !== JSON.stringify(offer.permissions) ||
      JSON.stringify(manifest.code.contributes?.workflows?.map(({ recipeId }) => recipeId)) !==
        JSON.stringify(offer.recipeIds))
  )
    throw withServerText(
      new ExtensionInstallError(`${entry.id}: workflow offer does not match the archive`),
      serverText('extension.offer', { id: entry.id }),
    );
  const incompatible = isCompatible(manifest);
  if (incompatible)
    throw withServerText(
      new ExtensionInstallError(`${manifest.title} ${incompatible.reason}`),
      incompatible.reasonText,
    );
  const sums = read(CODE_EXTENSION_CHECKSUMS_FILE) as { files?: unknown } | null;
  if (!sums || typeof sums.files !== 'object' || sums.files === null || Array.isArray(sums.files))
    throw withServerText(
      new ExtensionInstallError(`${entry.id}: ${CODE_EXTENSION_CHECKSUMS_FILE} needs files`),
      serverText('extension.sums', { id: entry.id }),
    );
  const listed = sums.files as Record<string, unknown>;
  // Keep untrusted names from the checksum file out of translation parameters.
  const entryText = (name: string) => ({
    id: entry.id,
    detailStart: entry.id.length + 2,
    detailEnd: entry.id.length + 2 + name.length,
  });
  for (const [name, bytes] of files) {
    if (name === CODE_EXTENSION_CHECKSUMS_FILE) continue;
    const expected = listed[name];
    if (typeof expected !== 'string')
      throw withServerText(
        new ExtensionInstallError(`${entry.id}: ${name} is not in the sha256 list`),
        serverText('extension.notListed', entryText(name)),
      );
    if (createHash('sha256').update(bytes).digest('hex') !== expected)
      throw withServerText(
        new ExtensionInstallError(`${entry.id}: ${name} does not match its sha256`),
        serverText('extension.badHash', entryText(name)),
      );
  }
  for (const name of Object.keys(listed))
    if (!files.has(name))
      throw withServerText(
        new ExtensionInstallError(`${entry.id}: ${name} is missing`),
        serverText('extension.absent', entryText(name)),
      );

  await replaceFolder(
    path.join(installDir, entry.id),
    async (stageDir) => {
      for (const [name, bytes] of files) {
        const target = safeEntryPath(stageDir, name);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, bytes);
      }
    },
    { replaceExisting },
  );
  return manifest;
}

/** A user-picked ZIP carries no source identity. Its manifest names the local copy only. */
export async function localWorkflowEntry(archive: Uint8Array): Promise<ExtensionReleaseEntry> {
  const zip = await JSZip.loadAsync(archive);
  const file = zip.file(EXTENSION_MANIFEST_FILE);
  if (!file)
    throw withServerText(
      new ExtensionInstallError('Missing extension manifest'),
      serverText('extension.missingManifest'),
    );
  const parsed = parseCodeExtensionManifest(
    JSON.parse(Buffer.from(await inflateBounded(file, 1024 * 1024)).toString('utf8')),
  );
  if (!parsed.ok) throw new ExtensionInstallError(parsed.issues.join('; '));
  const { id, title, version } = parsed.manifest;
  return {
    id,
    title,
    version,
    tag: 'local',
    kind: 'code',
    archive: 'workflow.zip',
    bytes: archive.length,
    sha256: createHash('sha256').update(archive).digest('hex'),
  };
}

/** Installs an optional layer, such as `cards`, into `<extensionRoot>/<layer name>/`. */
export async function installExtensionLayer({
  archive,
  layer,
  extensionRoot,
}: {
  archive: Uint8Array;
  layer: ExtensionReleaseLayer;
  extensionRoot: string;
}) {
  verifyArchive(`${path.basename(extensionRoot)} ${layer.name}`, archive, layer);
  const zip = await JSZip.loadAsync(archive);
  await replaceFolder(
    path.join(extensionRoot, layer.name),
    (stageDir) => extractZip(zip, stageDir),
    { lockTarget: extensionRoot },
  );
}

/** Verifies a preview archive and extracts it into `targetDir`, replacing any earlier copy. */
export async function extractPreviewArchive({
  archive,
  asset,
  targetDir,
}: {
  archive: Uint8Array;
  asset: ExtensionReleaseAsset;
  targetDir: string;
}) {
  verifyArchive(`${path.basename(targetDir)} preview`, archive, asset);
  const zip = await JSZip.loadAsync(archive);
  await replaceFolder(targetDir, (stageDir) => extractZip(zip, stageDir));
}
