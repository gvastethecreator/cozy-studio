import {
  serverText,
  withServerText,
  type ServerText,
} from '../../../packages/shared/src/serverMessages';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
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

async function extractZip(zip: JSZip, targetDir: string) {
  for (const file of Object.values(zip.files)) {
    const target = safeEntryPath(targetDir, file.name);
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

/** Extracts into a staging folder, then swaps it in; the previous folder survives any failure. */
function replaceFolder(
  finalDir: string,
  fill: (stageDir: string) => Promise<void>,
  validateInstalled?: () => Promise<void>,
  replaceExisting = true,
) {
  const result = installWriteQueue.then(async () => {
    const stageDir = `${finalDir}.stage-${process.pid}`;
    const previousDir = `${finalDir}.previous-${process.pid}-${randomUUID()}`;
    let movedPrevious = false;
    let installedStage = false;
    await rm(stageDir, { recursive: true, force: true });
    try {
      await mkdir(stageDir, { recursive: true });
      await fill(stageDir);
      await mkdir(path.dirname(finalDir), { recursive: true });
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
        if (installedStage) await rm(finalDir, { recursive: true, force: true });
        if (movedPrevious) await rename(previousDir, finalDir);
      } finally {
        await rm(stageDir, { recursive: true, force: true });
      }
      throw error;
    }
    await rm(previousDir, { recursive: true, force: true }).catch((error) => {
      console.warn('[extensions:install] Previous folder cleanup failed', error);
    });
  });
  installWriteQueue = result.catch(() => undefined);
  return result;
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

  await replaceFolder(
    path.join(installDir, entry.id),
    (stageDir) => extractZip(zip, stageDir),
    validateInstalled,
  );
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
    if (file.dir) continue;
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
    undefined,
    replaceExisting,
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
  await replaceFolder(path.join(extensionRoot, layer.name), (stageDir) =>
    extractZip(zip, stageDir),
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
