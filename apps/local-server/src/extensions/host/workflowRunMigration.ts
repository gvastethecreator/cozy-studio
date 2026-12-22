import type { Database } from 'bun:sqlite';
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
import { cleanOutputPathPart } from '../../../../../packages/shared/src/outputLayout';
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
  db: Database;
  outputRoots?: string[];
  language?: 'en' | 'es';
}

interface Pending {
  status: 'pending';
  legacyRuns: number;
  externalAssets: number;
  missingAssets: number;
  unresolvedCatalogRefs: number;
  blockedRuns: {
    older: string[];
    external: string[];
    missing: string[];
    invalid: string[];
  };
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
  if (!(await directory(outputs)) || !(await directory(legacy))) return [];
  const ids: string[] = [];
  for (const entry of await readdir(legacy, { withFileTypes: true })) {
    check(!entry.isSymbolicLink());
    if (!entry.isDirectory()) continue;
    safeName(entry.name);
    const dir = path.join(legacy, entry.name);
    check(await directory(dir));
    if (await inspect(path.join(dir, statusFiles[recipeId]))) ids.push(entry.name);
  }
  return ids;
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
async function readChecked(file: string, destination?: string, json = false, limit = Infinity) {
  const before = await inspect(file);
  check(
    before &&
      before.isFile() &&
      before.nlink === 1n &&
      before.size <= limit &&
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
    // The bounded image reads also check the format and end marker on this same handle.
    const header = Buffer.alloc(Number.isFinite(limit) && !json ? 24 : 0);
    const footer = Buffer.alloc(header.length ? 12 : 0);
    if (footer.length) {
      check(bytes > header.length);
      check(
        (await input.read(footer, 0, footer.length, bytes - footer.length)).bytesRead ===
          footer.length,
      );
    }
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
        if (offset < header.length) chunk.copy(header, offset);

        hash.update(chunk);
        if (out) await out.writeFile(chunk);
        offset += bytesRead;
      }
    } finally {
      await out?.close();
    }
    const after = await input.stat({ bigint: true });
    check(after.size === info.size && after.nlink === 1n && after.ctimeNs === info.ctimeNs);
    return {
      hash: hash.digest('hex'),
      bytes,
      header,
      footer,
      text: json ? buffer.toString('utf8') : '',
    };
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

function resolveRunCatalog(
  runId: string,
  record: Record<string, unknown>,
  options: Migration,
  pending: Pending,
  missingRuns: Set<string>,
) {
  // Only the checked JSON is inspected. Catalog locations are evidence, never paths to open.
  const { db, recipeId } = options;
  const animation = recipeId === 'animation-sequence';
  const saved = typeof record.workspaceId === 'string' && record.workspaceId;
  const jobs = saved
    ? []
    : (db
        .query(`SELECT DISTINCT workspace_id FROM jobs
          WHERE recipe_id = ? AND json_valid(source_spec_json)
          AND json_type(source_spec_json,'$.metadata.extensionRun') IS NULL
          AND json_extract(source_spec_json,'$.recipeParams.runId') = ? LIMIT 2`)
        .all(recipeId, runId) as { workspace_id: string }[]);
  const original = saved || (jobs.length === 1 && jobs[0].workspace_id);
  const workspaces = new Set<string>();
  const items = new Set((animation ? record.frames : record.rows) as unknown[]);
  const exists = (id: string) => db.query('SELECT 1 FROM workspaces WHERE id = ?').get(id);
  const draft = !animation && !saved && !jobs.length && record.status === 'prepared';

  function resolveReferences(value: unknown) {
    if (!value || typeof value !== 'object') return;
    const entry = value as Record<string, unknown>;
    for (const [key, ref] of Object.entries(entry)) {
      if (key === 'outputContext' || ref === null) continue;
      if (key !== 'catalogImageId' && key !== 'publicUrl') {
        resolveReferences(ref);
        continue;
      }
      check(typeof ref === 'string');
      const byId = key === 'catalogImageId';
      if (!(byId ? isSafeExtensionPath(ref) && !ref.includes('/') : validStudioUrl(ref))) {
        pending.unresolvedCatalogRefs++;
        pending.blockedRuns.invalid.push(runId);
        continue;
      }
      const image = db
        .query(`SELECT i.workspace_id FROM catalog_images i
        JOIN libraries l ON l.id = i.library_id
        WHERE (l.is_default = 1 OR l.kind = 'output') AND i.is_deleted = 0
        AND i.${byId ? 'id' : 'public_url'} = ? LIMIT 1`)
        .get(ref) as { workspace_id: string | null } | null;
      if (image) {
        workspaces.add(image.workspace_id ?? 'default');
        continue;
      }
      missingRuns.add(runId);
      if (items.has(entry)) {
        entry[key] = null;
        record.status = 'blocked';
        entry.status = 'blocked';
        const es = options.language === 'es';
        entry.blocked = {
          status: 'blocked',
          reasonKind: animation ? 'source_missing' : 'unknown',
          userMessage: es ? 'Falta la imagen en la Biblioteca.' : 'The Library image is missing.',
          suggestion: es
            ? 'Restaura la imagen o adjunta otra.'
            : 'Restore the image or attach another one.',
        };
      }
    }
  }

  return (document: unknown) => {
    resolveReferences(document);
    // The status file comes last, after all companion documents contributed their references.
    if (document !== record) return;
    const [shared] = workspaces;
    record.workspaceId =
      original && exists(original)
        ? original
        : !draft && !missingRuns.has(runId) && workspaces.size === 1 && exists(shared)
          ? shared
          : 'default';
    if (draft && record.status === 'prepared') record.status = 'draft';
  };
}

type Output = { source: string; hash: string; limit: number };

// Check from the volume root down, before opening even a reservation. A junction can
// redirect a parent back into the same output tree and still be unsafe.
async function checkParents(file: string) {
  const root = path.parse(file).root;
  let dir = root;
  for (const part of path.dirname(file).slice(root.length).split(path.sep).filter(Boolean)) {
    dir = path.join(dir, part);
    check(await directory(dir));
  }
}

async function finishedOutput(options: Migration, id: string, file: unknown, ext: string) {
  check(typeof file === 'string' && path.isAbsolute(file) && path.resolve(file) === file);
  const name = path.basename(file, ext);
  // reserveOutputPath can append a collision number after the 120-character stem.
  const stem = name.length > 120 ? name.replace(/-[1-9]\d{0,3}$/, '') : name;
  check(file.endsWith(ext) && stem && cleanOutputPathPart(stem, '') === stem);
  const state = path.dirname(options.sourceDir);
  const roots = [path.resolve(state, '../../outputs'), ...(options.outputRoots ?? [])];
  check(
    roots.some(
      (root) =>
        path.isAbsolute(root) &&
        isSafeExtensionPath(path.relative(root, file).split(path.sep).join('/')),
    ),
  );
  for (const part of file.slice(path.parse(file).root.length).split(path.sep)) safeName(part);
  // Both old writers reserved the exact name (including custom templates and collision
  // suffixes) for this run. Never trust outputContext or guess a replacement by basename.
  const reservation = path.join(
    state,
    'output-reservations',
    sha256Hex(file.toLowerCase()) + '.json',
  );
  check(options.isAuthorized());
  await checkParents(reservation);
  const saved = JSON.parse((await readChecked(reservation, undefined, true, 16 * 1024)).text);
  check(saved.jobId === id && saved.path === file);
  const json = ext === '.json';
  const limit = (json ? 1 : 32) * 1024 * 1024;
  await checkParents(file);
  check(options.isAuthorized());
  const { hash, bytes, text, header, footer } = await readChecked(file, undefined, json, limit);
  return { output: { source: file, hash, limit }, bytes, text, header, footer };
}

// Only the status document owns finished outputs. Companion documents and all other
// references still go through the ordinary run-local check.
async function portableRun(
  runId: string,
  record: Record<string, unknown>,
  options: Migration,
  pending: Pending,
  files: Set<string>,
  outputs: Map<string, Output>,
  missingRuns: Set<string>,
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
  const missingFile = () => {
    pending.missingAssets++;
    pending.blockedRuns.missing.push(runId);
  };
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
  const local = (value: string) => {
    const relative = api.relative(origin, value).split(api.sep).join('/');
    return api.isAbsolute(value) && isSafeExtensionPath(relative) ? runId + '/' + relative : null;
  };
  check(
    typeof paths.statusPath === 'string' &&
      local(paths.statusPath) === runId + '/' + statusFiles[options.recipeId],
  );
  const finalFiles = composed ? ['atlasPath', 'manifestPath'] : exported ? ['gifPath'] : [];
  const external =
    finalFiles.length > 0 &&
    finalFiles.every((key) => typeof paths[key] === 'string' && !local(paths[key]));
  let omitted = false;
  if (external) {
    const add = (name: string, output: Output) => {
      const relative = runId + '/exports/' + name;
      check(!files.has(relative));
      files.add(relative);
      outputs.set(relative, output);
      return api.join(origin, 'exports', name);
    };
    const gif = Array.isArray(record.exports) && record.exports.length === 1 && record.exports[0];
    if (animation) {
      check(
        gif &&
          gif.format === 'gif' &&
          gif.path === paths.gifPath &&
          paths.exportsDir === api.dirname(gif.path),
      );
    }
    // A missing or unusable derivative is recoverable. A destination collision, a
    // changed source during copy or lost authorization must still abort publication.
    const validate = async () => {
      if (animation) {
        const dimensions = (record.contract as { dimensions: { width: number; height: number } })
          .dimensions;
        const image = await finishedOutput(options, runId, paths.gifPath, '.gif');
        check(
          image.header.subarray(0, 6).toString('latin1') === 'GIF89a' &&
            image.footer.at(-1) === 0x3b &&
            image.bytes === gif.fileSizeBytes &&
            image.header.readUInt16LE(6) === dimensions.width &&
            image.header.readUInt16LE(8) === dimensions.height,
        );
        return { gif: image.output };
      }
      const image = await finishedOutput(options, runId, paths.atlasPath, '.png');
      check(image.header.subarray(0, 16).toString('hex') === '89504e470d0a1a0a0000000d49484452');
      check(image.footer.toString('hex') === '0000000049454e44ae426082');
      const manifest = await finishedOutput(options, runId, paths.manifestPath, '.json');
      const data = JSON.parse(manifest.text);
      check(
        data.version === 1 &&
          data.mode === 'generated_art' &&
          Array.isArray(data.frame_layout) &&
          Array.isArray(record.rows) &&
          data.frame_layout.length === record.rows.length &&
          record.rows.every(
            (row, i) =>
              data.frame_layout[i].id === row.id &&
              data.frame_layout[i].frames.length === row.frames,
          ) &&
          data.atlas.file === path.basename(image.output.source) &&
          data.atlas.width === image.header.readUInt32BE(16) &&
          data.atlas.height === image.header.readUInt32BE(20),
      );
      return { atlas: image.output, manifest: manifest.output };
    };
    const deleted = options.db.query(
      'SELECT 1 FROM catalog_images WHERE is_deleted = 1 AND file_path = ? LIMIT 1',
    );
    const result = finalFiles.some((key) => deleted.get(paths[key] as string))
      ? null
      : await validate().catch(() => null);
    check(options.isAuthorized());
    if (result?.gif) {
      paths.gifPath = gif.path = add('animation.gif', result.gif);
      paths.exportsDir = api.join(origin, 'exports');
      gif.publicUrl = null;
    } else if (result?.atlas) {
      paths.atlasPath = add('atlas.png', result.atlas);
      paths.manifestPath = add('manifest.json', result.manifest);
    } else {
      omitted = true;
      for (const key of finalFiles) delete paths[key];
      if (animation) {
        delete paths.exportsDir;
        record.exports = [];
      } else {
        record.visualReview = { status: 'pending', acceptedAt: null };
      }
      record.qa = null;
      if (
        record.status === 'exported' ||
        record.status === 'composed' ||
        record.status === 'qa_passed'
      )
        record.status = animation ? 'ready_for_review' : 'ready_to_extract';
      finalFiles.length = 0;
    }
  }
  if (record.qa) finalFiles.push('qaReportPath');
  for (const key of finalFiles) {
    if (!paths[key]) missingFile();
    requiredFiles.push(key);
  }
  const resolveReferences = resolveRunCatalog(runId, record, options, pending, missingRuns);
  return function serialize(document: unknown) {
    resolveReferences(document);
    if (document === record && omitted) missingRuns.add(runId);
    return JSON.stringify(document, portable, 2);
  };
  function portable(this: unknown, key: string, value: unknown) {
    if (this === paths && key === 'outputContext') return undefined;
    if (key === 'runDir' && value === origin) return 'runs/' + runId;
    if (value === null) return value;
    if (/Path$|Dir$|^path$/.test(key)) {
      check(typeof value === 'string');
      const relative = local(value);
      if (!relative) {
        if (
          this === paths &&
          ((!animation && !composed && (key === 'atlasPath' || key === 'manifestPath')) ||
            (animation && !exported && (key === 'gifPath' || key === 'exportsDir')))
        )
          return undefined;
        pending.externalAssets++;
        pending.blockedRuns.external.push(runId);
        return undefined;
      }
      if (requiredFiles.includes(key) && !files.has(relative)) missingFile();
      return 'runs/' + relative;
    }
    return value;
  }
}

type Tree = Awaited<ReturnType<typeof inventory>>;
type Document = { hash: string; updated?: string };

async function planCopy(options: Migration, tree: Tree, pending: Pending) {
  const outputs = new Map<string, Output>();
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
  const missingRuns = new Set<string>();
  const companions = new Map(runs.map((id) => [id, [] as string[]]));
  for (const name of tree.files) {
    const id = name.split('/')[0];
    if (name.toLowerCase().endsWith('.json') && name !== id + '/' + statusFiles[options.recipeId])
      companions.get(id)!.push(name);
  }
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
    if (active(record) || items.some(active)) return { active: id };
    const portable = await portableRun(id, record, options, pending, files, outputs, missingRuns);
    for (const file of companions.get(id)!) {
      const document = await load(file);
      const original = JSON.stringify(document, null, 2);
      const updated = portable(document);
      if (updated !== original) documents.get(file)!.updated = updated + '\n';
    }
    documents.get(name)!.updated = portable(record) + '\n';
  }
  return { outputs, documents, runs: runs.length, missingRuns: [...missingRuns] };
}

// A second, independent pass over the written tree must match all file hashes, sizes and names,
// including empty subdirectories. Rebased documents have their own expected digest.
async function snapshot(
  root: string,
  tree: Tree,
  options: Migration,
  destination?: string,
  documents?: Map<string, Document>,
  outputs?: Map<string, Output>,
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
    const updated = outputs && document?.updated;
    const output = outputs?.get(file);
    if (output) {
      await checkParents(output.source);
      check(options.isAuthorized());
    }
    const source = await readChecked(
      output?.source ?? path.join(root, file),
      updated ? undefined : target,
      false,
      output?.limit,
    );
    if (output) check(source.hash === output.hash);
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
      (await legacyRuns(library, recipeId)).length ||
      (await snapshot(sourceDir, await inventorySource(), options)).hash !== original.hash
    )
      return { status: 'conflict' as const };
    return null;
  }

  const older = await legacyRuns(library, recipeId);
  const pending: Pending = {
    status: 'pending',
    legacyRuns: older.length,
    blockedRuns: { older, external: [], missing: [], invalid: [] },
    externalAssets: 0,
    missingAssets: 0,
    unresolvedCatalogRefs: 0,
  };
  const tree = await inventorySource();
  const plan = await planCopy(options, tree, pending);
  if (plan.active !== undefined) return { status: 'active' as const, runId: plan.active };
  const { documents, runs, missingRuns } = plan;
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
  const dirs = new Set(tree.dirs);
  for (const name of plan.outputs.keys()) dirs.add(path.posix.dirname(name));
  const expanded = {
    dirs: [...dirs].sort(),
    files: [...tree.files, ...plan.outputs.keys()].sort(),
  };
  const copy = await snapshot(raw, expanded, options, stage, documents, plan.outputs);
  check((await snapshot(stage, await inventory(stage), options)).hash === copy.hash);
  check((await snapshot(sourceDir, await inventorySource(), options)).hash === original.hash);
  check(!(await legacyRuns(library, recipeId)).length);
  const receipt = JSON.stringify({
    recipe: recipeId,
    libraryId: options.libraryId,
    backup: path.basename(backup),
    runs,
    missingRuns,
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
  return { status: 'copied' as const, runs, missingRuns, files: copy.files, bytes: copy.bytes };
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
