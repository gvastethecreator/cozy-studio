import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  realpath,
  rename,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { isSafeExtensionPath } from '../../../../../packages/shared/src/extensionApi/manifest';
import { isPathInside } from '../../pathContainment';
import { sha256Hex } from './files';

const statusFiles = {
  'animation-sequence': 'animation-sequence-run.json',
  'sprite-atlas': 'status.json',
};
export type MigratedWorkflowId = keyof typeof statusFiles;

interface Migration {
  recipeId: MigratedWorkflowId;
  /** Pin a live handover to its Library. An empty source still needs a receipt on re-enable. */
  libraryId?: string;
  sourceDir: string;
  dataDir: string;
  backupDir: string;
  /** Host checks official origin, effective ownership and current grants before any access. */
  isAuthorized: () => boolean;
  /** Match an authorized, live Catalog Entry. A missing resolver never approves a reference. */
  hasCatalogReference?(
    reference: { id: string } | { publicUrl: string },
    workspaceId: string,
  ): boolean;
  workspaceForRun?(runId: string, workspaceId?: string): string | null;
}

interface Pending {
  status: 'pending';
  legacyRuns: number;
  externalAssets: number;
  missingAssets: number;
  unresolvedCatalogRefs: number;
}

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Unsafe or inconsistent workflow run.');
}

async function inspect(file: string) {
  return lstat(file, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
}

async function directory(dir: string) {
  const entry = await inspect(dir);
  if (!entry) return false;
  check(entry.isDirectory() && !entry.isSymbolicLink() && !path.relative(dir, await realpath(dir)));
  return true;
}

function safeName(name: string) {
  check(
    isSafeExtensionPath(name) &&
      !name.includes('/') &&
      !/[. ]$|^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name),
  );
}

// Only discover legacy records. The outputs tree is never a source for the copy.
async function legacyRuns(library: string, recipeId: MigratedWorkflowId) {
  const outputs = path.join(library, 'outputs');
  const legacy = path.join(outputs, recipeId);
  if (!(await directory(outputs)) || !(await directory(legacy))) return 0;
  let count = 0;
  for (const entry of await readdir(legacy, { withFileTypes: true })) {
    check(!entry.isSymbolicLink());
    if (!entry.isDirectory()) continue;
    safeName(entry.name);
    const dir = path.join(legacy, entry.name);
    check(await directory(dir));
    if (await inspect(path.join(dir, statusFiles[recipeId]))) count++;
  }
  return count;
}

async function inventory(root: string) {
  const files: string[] = [];
  const dirs: string[] = [];
  async function walk(relative: string) {
    const folder = path.join(root, relative);
    check(await directory(folder));
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      safeName(entry.name);
      check(!entry.isSymbolicLink());
      const name = relative ? relative + '/' + entry.name : entry.name;
      if (entry.isDirectory()) {
        check(name.split('/').length <= 32);
        dirs.push(name);
        await walk(name);
      } else {
        check(entry.isFile() && relative && !entry.name.endsWith('.tmp'));
        files.push(name);
      }
    }
  }
  await walk('');
  return { dirs: dirs.sort(), files: files.sort() };
}

// Pin the checked file for both hashing and copying. Never load full images into memory.
async function readChecked(file: string, destination?: string, json = false) {
  const before = await inspect(file);
  check(
    before &&
      before.isFile() &&
      before.nlink === 1n &&
      (!json || before.size <= 16n * 1024n * 1024n),
  );
  const input = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await input.stat({ bigint: true });
    check(
      info.isFile() &&
        info.nlink === 1n &&
        info.ino === before.ino &&
        info.dev === before.dev &&
        info.size === before.size &&
        !path.relative(file, await realpath(file)),
    );
    const hash = createHash('sha256');
    const bytes = Number(info.size);
    const buffer = Buffer.alloc(json ? bytes : Math.min(bytes, 256 * 1024));
    const out = destination ? await open(destination, 'wx', 0o600) : null;
    try {
      if (destination) check(!path.relative(destination, await realpath(destination)));
      for (let offset = 0; offset < bytes;) {
        const start = json ? offset : 0;
        const { bytesRead } = await input.read(
          buffer,
          start,
          Math.min(buffer.length, bytes - offset),
          offset,
        );
        check(bytesRead);
        const chunk = buffer.subarray(start, start + bytesRead);
        hash.update(chunk);
        if (out) await out.writeFile(chunk);
        offset += bytesRead;
      }
    } finally {
      await out?.close();
    }
    const after = await input.stat({ bigint: true });
    check(after.size === info.size && after.nlink === 1n && after.ctimeNs === info.ctimeNs);
    return { hash: hash.digest('hex'), bytes, text: json ? buffer.toString('utf8') : '' };
  } finally {
    await input.close();
  }
}

function validStudioUrl(url: string) {
  if (!url.startsWith('/library/')) return false;
  try {
    const relative = decodeURIComponent(url.slice('/library/'.length));
    return (
      isSafeExtensionPath(relative) &&
      url === '/library/' + encodeURIComponent(relative).replaceAll('%2F', '/')
    );
  } catch {
    return false;
  }
}

// The original location may use another OS or a previous Library root. It is metadata only:
// never open a path from a record. A planned external destination is not a finished export.
function portableRun(
  runId: string,
  record: Record<string, unknown>,
  options: Migration,
  pending: Pending,
  files: Set<string>,
) {
  const paths = record.paths as Record<string, unknown>;
  const origin = paths.runDir;
  check(record.id === runId && typeof origin === 'string');
  const api = path.win32.isAbsolute(origin) && !origin.startsWith('/') ? path.win32 : path.posix;
  check(
    api.isAbsolute(origin) &&
      api.basename(origin) === runId &&
      api.basename(api.dirname(origin)) === options.recipeId,
  );
  const animation = options.recipeId === 'animation-sequence';
  const savedWorkspace = typeof record.workspaceId === 'string' ? record.workspaceId : undefined;
  const workspaceId = options.workspaceForRun
    ? options.workspaceForRun(runId, savedWorkspace)
    : savedWorkspace;
  if (options.workspaceForRun && !workspaceId) pending.unresolvedCatalogRefs++;
  if (workspaceId) record.workspaceId = workspaceId;
  check(
    animation
      ? Array.isArray(record.frames) && Array.isArray(record.exports)
      : Array.isArray(record.rows),
  );
  const composed =
    !animation &&
    (record.status === 'composed' ||
      record.status === 'qa_passed' ||
      (Array.isArray(record.rows) && record.rows.some((row) => row.status === 'extracted')));
  const exported =
    animation &&
    (record.status === 'exported' ||
      record.status === 'qa_passed' ||
      (Array.isArray(record.exports) && record.exports.length > 0));
  const requiredFiles = [
    'promptPath',
    'layoutGuidePath',
    'requestPath',
    'framePlanPath',
    'framePath',
    'rawPath',
    'sourcePath',
    'path',
  ];
  const finalFiles = composed ? ['atlasPath', 'manifestPath'] : exported ? ['gifPath'] : [];
  if (record.qa) finalFiles.push('qaReportPath');
  for (const key of finalFiles) {
    if (!paths[key]) pending.missingAssets++;
    requiredFiles.push(key);
  }
  const local = (value: string) => {
    const relative = api.relative(origin, value).split(api.sep).join('/');
    return api.isAbsolute(value) && isSafeExtensionPath(relative) ? runId + '/' + relative : null;
  };
  check(
    typeof paths.statusPath === 'string' &&
      local(paths.statusPath) === runId + '/' + statusFiles[options.recipeId],
  );
  return function portable(key: string, value: unknown) {
    if (key === 'outputContext') return undefined;
    if (key === 'runDir') return 'runs/' + runId;
    if (value === null) return value;
    if (key === 'catalogImageId' || key === 'publicUrl') {
      check(typeof value === 'string');
      const valid =
        workspaceId &&
        (key === 'catalogImageId'
          ? Boolean(
              isSafeExtensionPath(value) &&
              !value.includes('/') &&
              options.hasCatalogReference?.({ id: value }, workspaceId),
            )
          : validStudioUrl(value) &&
            options.hasCatalogReference?.({ publicUrl: value }, workspaceId));
      if (!valid) pending.unresolvedCatalogRefs++;
    } else if (/Path$|Dir$|^path$/.test(key)) {
      check(typeof value === 'string');
      const relative = local(value);
      if (!relative) {
        if (
          (!animation && !composed && (key === 'atlasPath' || key === 'manifestPath')) ||
          (animation && !exported && (key === 'gifPath' || key === 'exportsDir'))
        )
          return undefined;
        pending.externalAssets++;
        return undefined;
      }
      if (requiredFiles.includes(key) && !files.has(relative)) pending.missingAssets++;
      return 'runs/' + relative;
    }
    return value;
  };
}

type Tree = Awaited<ReturnType<typeof inventory>>;
type Document = { hash: string; updated?: string };

async function planCopy(options: Migration, tree: Tree, pending: Pending) {
  const documents = new Map<string, Document>();
  const files = new Set(tree.files);
  const runs = tree.dirs.filter((name) => !name.includes('/'));
  let remaining = 64 * 1024 * 1024;
  async function load(name: string) {
    check(options.isAuthorized() && files.has(name));
    const input = await readChecked(path.join(options.sourceDir, name), undefined, true);
    remaining -= input.bytes;
    check(remaining >= 0);
    documents.set(name, { hash: input.hash });
    return JSON.parse(input.text);
  }
  const serializers = new Map<string, ReturnType<typeof portableRun>>();
  for (const id of runs) {
    const name = id + '/' + statusFiles[options.recipeId];
    check(/^[a-zA-Z0-9_.-]+$/.test(id));
    const record = await load(name);
    // An interrupted upgrade can leave an active frame or row even when the queue is empty.
    // Waiting for another frame or a manual import alone does not mean a job is running.
    const items = options.recipeId === 'animation-sequence' ? record.frames : record.rows;
    check(Array.isArray(items));
    const active = (item: { status?: string }) =>
      item.status === 'generating' || item.status === 'correcting';
    if (active(record) || items.some(active)) return null;
    const portable = portableRun(id, record, options, pending, files);
    serializers.set(id, portable);
    documents.get(name)!.updated = JSON.stringify(record, portable, 2) + '\n';
  }
  for (const name of tree.files) {
    if (!name.toLowerCase().endsWith('.json') || documents.has(name)) continue;
    const record = await load(name);
    const updated = JSON.stringify(record, serializers.get(name.split('/')[0]), 2);
    if (updated !== JSON.stringify(record, null, 2)) documents.get(name)!.updated = updated + '\n';
  }
  return { documents, runs: runs.length };
}

// A second, independent pass over the written tree must match all file hashes, sizes and names,
// including empty subdirectories. Rebased documents have their own expected digest.
async function snapshot(
  root: string,
  tree: Tree,
  options: Migration,
  destination?: string,
  documents?: Map<string, Document>,
  rewrite = false,
) {
  const hash = createHash('sha256').update(JSON.stringify(tree.dirs));
  let bytes = 0;
  if (destination) {
    for (const dir of tree.dirs) {
      check(options.isAuthorized());
      await mkdir(path.join(destination, dir));
    }
  }
  for (const file of tree.files) {
    check(options.isAuthorized());
    const target = destination && path.join(destination, file);
    const document = documents?.get(file);
    const updated = rewrite && document?.updated;
    const source = await readChecked(path.join(root, file), updated ? undefined : target);
    if (document) check(document.hash === source.hash);
    if (updated && target) {
      await writeFile(target, updated, { flag: 'wx', mode: 0o600 });
      source.bytes = Buffer.byteLength(updated);
      source.hash = sha256Hex(updated);
    }
    bytes += source.bytes;
    hash.update(JSON.stringify([file, source.bytes, source.hash]));
  }
  return { files: tree.files.length, bytes, hash: hash.digest('hex') };
}

const marker = '.studio-migration.json';

// Check the nearest existing parent before creating any missing directory. Refuse a junction
// even if a later validation of the destination itself would catch it.
async function prepareRoot(dir: string) {
  if (await directory(dir)) return;
  const parent = path.dirname(dir);
  check(parent !== dir);
  await prepareRoot(parent);
  await mkdir(dir);
  check(await directory(dir));
}

async function migrate(options: Migration) {
  const { sourceDir, dataDir, backupDir, recipeId, isAuthorized } = options;
  check(isAuthorized() && Object.hasOwn(statusFiles, recipeId));
  const library = path.resolve(sourceDir, '../../..');
  check(path.join(library, '.studio', 'state', recipeId) === sourceDir);
  const roots = [sourceDir, dataDir, backupDir];
  for (const root of roots) {
    check(path.isAbsolute(root));
    for (const other of roots) {
      if (root !== other) check(!isPathInside(root, other, { allowRoot: true, eitherView: true }));
    }
  }
  check(new Set(roots).size === roots.length);
  const target = path.join(dataDir, 'runs');
  const inventorySource = async () =>
    (await directory(sourceDir)) ? inventory(sourceDir) : { files: [], dirs: [] };
  if (await directory(target)) {
    const receipt = await readChecked(path.join(target, marker), undefined, true);
    const { recipe, backup, libraryId, original } = JSON.parse(receipt.text);
    check(
      recipe === recipeId &&
        libraryId === options.libraryId &&
        typeof backup === 'string' &&
        backup.startsWith(recipeId + '-'),
    );
    safeName(backup);
    const saved = path.join(backupDir, backup);
    check((await readChecked(path.join(saved, marker))).hash === receipt.hash);
    // Matching receipts alone do not prove the recovery files are still intact.
    const raw = path.join(saved, 'original');
    check((await snapshot(raw, await inventory(raw), options)).hash === original.hash);
    // The extension can edit its own tree. Never replace it on reactivation.
    if (
      (await legacyRuns(library, recipeId)) ||
      (await snapshot(sourceDir, await inventorySource(), options)).hash !== original.hash
    )
      return { status: 'conflict' as const };
    return null;
  }

  const pending: Pending = {
    status: 'pending',
    legacyRuns: await legacyRuns(library, recipeId),
    externalAssets: 0,
    missingAssets: 0,
    unresolvedCatalogRefs: 0,
  };
  const tree = await inventorySource();
  const plan = await planCopy(options, tree, pending);
  if (!plan) return { status: 'active' as const };
  const { documents, runs } = plan;
  if (
    pending.legacyRuns ||
    pending.externalAssets ||
    pending.missingAssets ||
    pending.unresolvedCatalogRefs
  )
    return pending;
  if (!runs && !options.libraryId) return null;

  check(isAuthorized());
  await prepareRoot(backupDir);
  const backup = await mkdtemp(path.join(backupDir, recipeId + '-'));
  const raw = path.join(backup, 'original');
  await mkdir(raw);
  const original = await snapshot(sourceDir, tree, options, raw, documents);
  check((await snapshot(raw, await inventory(raw), options)).hash === original.hash);

  check(isAuthorized());
  // Never expose a partial tree under ExtensionData, including on revocation or failed checks.
  const stage = path.join(backup, 'staging');
  await mkdir(stage);
  const copy = await snapshot(raw, tree, options, stage, documents, true);
  check((await snapshot(stage, await inventory(stage), options)).hash === copy.hash);
  check((await snapshot(sourceDir, await inventorySource(), options)).hash === original.hash);
  check(!(await legacyRuns(library, recipeId)));
  const receipt = JSON.stringify({
    recipe: recipeId,
    libraryId: options.libraryId,
    backup: path.basename(backup),
    runs,
    original,
    copy,
  });
  for (const dir of [backup, stage]) {
    check(isAuthorized());
    await writeFile(path.join(dir, marker), receipt, { flag: 'wx', mode: 0o600 });
  }
  await prepareRoot(dataDir);
  check(!(await inspect(target)) && isAuthorized());
  await rename(stage, target);
  return { status: 'copied' as const, runs, files: copy.files, bytes: copy.bytes };
}

/** ADR 0019. Verify the run handover before enabling the extension. */
export async function migrateWorkflowRuns(options: Migration) {
  try {
    return await migrate(options);
  } catch {
    // Filesystem errors contain absolute user paths.
    throw new Error(
      'Workflow run migration could not be verified. Check the original runs and backup, then retry.',
    );
  }
}
