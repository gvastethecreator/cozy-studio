import type { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync, unlinkSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import type { CatalogImage, Job, JobLibraryContext } from '../../../../../packages/shared/src';
import type { ExtensionImageFile } from '../../../../../packages/shared/src/extensionApi/images';
import { getCatalogImage, registerCatalogImage } from '../../catalog';
import { sameFileVersion } from '../../contentIdentity';
import { getJob } from '../../db/jobs';
import { getOutputGeneration } from '../../db/outputGenerations';
import { getWorkspace } from '../../db/workspaces';
import { getLibrary } from '../../libraries';
import { captureWorkflowOutput } from '../../outputDestination';
import { isPathInside } from '../../pathContainment';
import { prepareGeneratedOutput } from '../../workerAssetFinalizer';
import { authoringSharp } from '../../sharpAuthoringAdapter';
import { sha256Hex } from './files';
import { MAX_IMAGE_BYTES, readImageFile } from './imageFiles';
import { ExtensionHostError } from './supervisor';
import { ownerOf, type RunOwner } from './workflowRuns';

interface Dependencies {
  getDb: () => Database;
  readLibraryContext: (workspaceId: string) => JobLibraryContext;
  publishEvent: (type: string, image: CatalogImage) => void;
}

// Supplied by the host after consuming a single-use user action, never deserialized from IPC.
interface Grant {
  job: Job;
  owner: RunOwner;
  dataDir: string;
  isCurrent: () => boolean;
}

interface Output {
  dataDir: string;
  image: ExtensionImageFile;
  workspaceId: string | null;
  digest: string;
  expires: number;
  isCurrent: () => boolean;
}

export function deny(): never {
  throw new ExtensionHostError(
    'permission_denied',
    'This workflow output is not available for capture.',
    403,
  );
}

function verifiedJob(db: Database, { job, owner, isCurrent }: Grant) {
  if (!isCurrent()) return deny();
  const current = getJob(job.id, db);
  const active = current && ownerOf(current);
  if (
    !current ||
    !active ||
    current.status !== 'completed' ||
    current.finalization?.state !== 'completed' ||
    !current.finalization.catalogId ||
    current.finalization.catalogId !== job.finalization?.catalogId ||
    current.attempt !== job.attempt ||
    active.extensionId !== owner.extensionId ||
    active.ownerKey !== owner.ownerKey ||
    active.recipeId !== owner.recipeId ||
    active.runId !== owner.runId ||
    active.workspaceId !== owner.workspaceId ||
    !getWorkspace(active.workspaceId, db)
  )
    return deny();
  const source = getCatalogImage(current.finalization.catalogId, db);
  if (
    !source ||
    source.isDeleted ||
    source.jobId !== current.id ||
    source.workspaceId !== active.workspaceId
  )
    return deny();
  return current;
}

function previous(db: Database, identity: string, workspaceId: string) {
  const receipt = db
    .query('SELECT catalog_id FROM workflow_output_captures WHERE identity_sha256 = ?')
    .get(identity) as { catalog_id: string } | null;
  if (!receipt) return null;
  const entry = getCatalogImage(receipt.catalog_id, db);
  // A rename keeps the receipt. A move out of scope or an archive never grants read or restore.
  if (!entry || entry.workspaceId !== workspaceId || entry.isDeleted || !entry.sourceExists)
    return deny();
  return { catalogId: entry.id };
}

/** The Library root a host-saved output may use, checked again at each write. */
export function destination(db: Database, context: JobLibraryContext) {
  const library = getLibrary(context.libraryId, db);
  if (
    !library?.isDefault ||
    // A repaired row can end in a separator; it names the same folder.
    path.relative(library.path, context.rootPath) !== '' ||
    !isPathInside(library.path, path.join(library.path, '.studio', 'state', 'output-reservations'))
  )
    return deny();
  if (!context.output) {
    const rootPath = path.join(library.path, 'outputs');
    if (!isPathInside(library.path, rootPath)) return deny();
    return { rootPath, libraryId: library.id };
  }
  const output = getLibrary(context.output.libraryId, db);
  if (output?.kind !== 'output' || path.relative(output.path, context.output.rootPath) !== '')
    return deny();
  return context.output;
}

/** Only a host-encoded file from this still-live child can be selected for an action. The
 * in-memory registry is deliberately short lived. The committed receipt lives in SQLite. */
export function createWorkflowOutputCapture({
  getDb,
  readLibraryContext,
  publishEvent,
}: Dependencies) {
  const outputs = new Map<string, Output>();
  const pending = new Map<string, Promise<{ catalogId: string }>>();

  function record(
    dataDir: string,
    isCurrent: () => boolean,
    image: ExtensionImageFile,
    digest: string,
    workspaceId: string | null,
  ) {
    if (!isCurrent()) return;
    if (outputs.size >= 128) outputs.delete(outputs.keys().next().value!);
    outputs.set(image.file, {
      dataDir,
      isCurrent,
      image: { ...image },
      workspaceId,
      digest,
      expires: Date.now() + 15 * 60_000,
    });
  }

  function registered(dataDir: string, file: unknown) {
    if (typeof file !== 'string') return null;
    const output = outputs.get(file);
    if (
      !output ||
      output.dataDir !== dataDir ||
      output.expires <= Date.now() ||
      !output.isCurrent()
    )
      return null;
    return output;
  }

  // A local input has no Catalog scope. A host-generated filename with expired, changed or
  // unknown provenance can still be processed, but the result cannot be offered for capture.
  function outputScope(dataDir: string, file: string, digest: string) {
    const output = registered(dataDir, file);
    if (!output) return /^image-[\da-f-]{36}\.(png|webp|gif|jpeg)$/i.test(file) ? undefined : null;
    return output.digest === digest ? output.workspaceId : undefined;
  }

  function inWorkspace(output: Output, workspaceId: string) {
    return output.workspaceId === null || output.workspaceId === workspaceId;
  }

  async function save(grant: Grant, output: Output, identity: string) {
    const { owner, dataDir } = grant;
    const { image } = output;
    const db = getDb();
    const validate = () => {
      if (getDb() !== db || registered(dataDir, image.file) !== output) return deny();
      return verifiedJob(db, grant);
    };
    const job = validate();
    const bytes = await readImageFile(dataDir, image.file, MAX_IMAGE_BYTES);
    const register = await prepareGeneratedOutput(bytes, output.digest);
    validate();
    const existing = previous(db, identity, owner.workspaceId);
    if (existing) return existing;

    const context = readLibraryContext(owner.workspaceId);
    const { rootPath, libraryId } = destination(db, context);
    const filePath = captureWorkflowOutput(
      context,
      {
        jobId: 'capture-' + randomUUID(),
        recipeId: owner.recipeId,
        createdAt: new Date(),
        extension: path.extname(image.file),
      },
      (key) => getOutputGeneration(key, db),
    );
    mkdirSync(path.dirname(filePath), { recursive: true });
    if (!isPathInside(rootPath, filePath)) return deny();

    const file = await open(filePath, 'wx', 0o600);
    const created = await file.stat({ bigint: true });
    let committed = false;
    try {
      try {
        if (!isPathInside(rootPath, filePath) || path.relative(filePath, realpathSync(filePath)))
          return deny();
        await file.writeFile(bytes);
      } finally {
        await file.close();
      }
      const written = lstatSync(filePath, { bigint: true });
      if (
        written.dev !== created.dev ||
        written.ino !== created.ino ||
        written.nlink !== 1n ||
        written.size !== BigInt(bytes.length)
      )
        return deny();
      const result = db
        .transaction(() => {
          validate();
          const destinationNow = destination(db, readLibraryContext(owner.workspaceId));
          if (
            destinationNow.libraryId !== libraryId ||
            destinationNow.rootPath !== rootPath ||
            !isPathInside(rootPath, filePath) ||
            !sameFileVersion(written, lstatSync(filePath, { bigint: true }))
          )
            return deny();
          const prior = previous(db, identity, owner.workspaceId);
          if (prior) return prior;
          const entry = register((input) => registerCatalogImage(input, db), {
            libraryId,
            filePath,
            width: image.width,
            height: image.height,
            mimeType: image.mimeType,
            workspaceId: owner.workspaceId,
            recipeId: owner.recipeId,
            jobId: null,
            generationConfig: {
              workflowCapture: { sourceJobId: job.id, attempt: job.attempt ?? 1 },
            },
          });
          db.query(
            'INSERT INTO workflow_output_captures(identity_sha256,catalog_id) VALUES (?,?)',
          ).run(identity, entry.id);
          return entry;
        })
        .immediate();
      if ('catalogId' in result) return result;
      committed = true;
      publishEvent('catalog.created', result);
      return { catalogId: result.id };
    } finally {
      if (!committed) {
        // Roll back only our own exclusive creation. Never unlink another existing file.
        const current = lstatSync(filePath, { bigint: true, throwIfNoEntry: false });
        if (
          current &&
          current.dev === created.dev &&
          current.ino === created.ino &&
          current.nlink === 1n &&
          isPathInside(rootPath, filePath)
        )
          unlinkSync(filePath);
      }
    }
  }

  async function capture(grant: Grant, input: unknown) {
    if (
      !input ||
      typeof input !== 'object' ||
      !Object.hasOwn(input, 'file') ||
      !('file' in input) ||
      Object.keys(input).length !== 1
    )
      throw new ExtensionHostError('invalid_arguments', 'Choose one workflow output.', 400);
    const { job, owner, dataDir } = grant;
    const output = registered(dataDir, input.file);
    if (!output || !grant.isCurrent() || !inWorkspace(output, owner.workspaceId)) return deny();
    const identity = sha256Hex(
      JSON.stringify([
        owner.extensionId,
        owner.ownerKey,
        owner.workspaceId,
        owner.recipeId,
        owner.runId,
        job.id,
        job.attempt ?? 1,
        output.digest,
      ]),
    );
    try {
      // Serialize identical requests. Each action must pass its own authority and byte checks.
      while (pending.has(identity)) await pending.get(identity)?.catch(() => {});
      if (pending.size >= 2)
        throw new ExtensionHostError(
          'extension_unavailable',
          'Another output is being saved.',
          503,
        );
      const task = save(grant, output, identity);
      pending.set(identity, task);
      try {
        return await task;
      } finally {
        pending.delete(identity);
      }
    } catch (error) {
      if (error instanceof ExtensionHostError) throw error;
      throw new ExtensionHostError(
        'extension_failed',
        'The workflow output could not be saved.',
        409,
      );
    }
  }
  return {
    record,
    outputScope,
    /** The first frame of the exact registered output, never an extension-supplied URL. */
    async preview(grant: Grant, file: string) {
      const db = getDb();
      const output = registered(grant.dataDir, file);
      if (!output || !inWorkspace(output, grant.owner.workspaceId)) return deny();
      verifiedJob(db, grant);
      const bytes = await readImageFile(grant.dataDir, file, MAX_IMAGE_BYTES);
      if (sha256Hex(bytes) !== output.digest) return deny();
      const thumbnail = await authoringSharp(bytes, { limitInputPixels: 16 * 1024 * 1024 })
        .resize({ width: 360, height: 240, fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
      if (db !== getDb() || registered(grant.dataDir, file) !== output) return deny();
      verifiedJob(db, grant);
      const { width, height, mimeType } = output.image;
      const workspace = getWorkspace(grant.owner.workspaceId, db);
      if (!workspace) return deny();
      return {
        width,
        height,
        mimeType,
        workspaceName: workspace.name,
        thumbnail: 'data:image/png;base64,' + thumbnail.toString('base64'),
      };
    },
    isRegistered(dataDir: string, file: unknown, workspaceId: string) {
      const output = registered(dataDir, file);
      return !!output && inWorkspace(output, workspaceId);
    },
    capture,
  };
}

export type WorkflowOutputCapture = ReturnType<typeof createWorkflowOutputCapture>;
