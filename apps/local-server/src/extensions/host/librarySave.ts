import type { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync, unlinkSync } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import type { CatalogImage, JobLibraryContext } from '../../../../../packages/shared/src';
import { catalogImageName } from './catalogBackend';
import { getCatalogImage, registerCatalogImage } from '../../catalog';
import { sameFileVersion, sha256Hex } from '../../contentIdentity';
import { getOutputGeneration } from '../../db/outputGenerations';
import { getWorkspace } from '../../db/workspaces';
import { sniffImageExtension } from '../../metadataEmbedder';
import { captureWorkflowOutput } from '../../outputDestination';
import { isPathInside } from '../../pathContainment';
import { authoringSharp } from '../../sharpAuthoringAdapter';
import { prepareGeneratedOutput } from '../../workerAssetFinalizer';
import { MAX_IMAGE_BYTES } from './imageFiles';
import { ExtensionHostError } from './supervisor';
import { deny, destination } from './workflowOutputCapture';

// `host.library.saveResult` (Extension API 1.20.0): an extension view hands Studio one PNG. Studio
// keeps the bytes, shows its own dialog and writes a normal Catalog Entry only after the user
// answers that dialog. The review is the only grant: bound to the extension, the content hash,
// the workspace and the source image it showed, used once, and short lived.

const MAX_PIXELS = 16 * 1024 * 1024;
const REVIEW_MS = 120_000;
const MAX_REVIEWS = 4;

interface Dependencies {
  getDb: () => Database;
  readLibraryContext: (workspaceId: string) => JobLibraryContext;
  publishEvent: (type: string, image: CatalogImage) => void;
}

interface Review {
  extensionId: string;
  bytes: Buffer;
  sha256: string;
  width: number;
  height: number;
  workspaceId: string;
  sourceImageId: string | null;
  sourceWorkspaceId: string | null;
  title: string | null;
  relation: string | null;
  expires: number;
}

export interface LibrarySaveInput {
  bytes: Uint8Array;
  workspaceId: string;
  sourceImageId: string | null;
  title: string | null;
  /** One short word for how the entry relates to its source ("Cutout"), shown as "{relation} of {source}". */
  relation: string | null;
}

function invalid(message: string): never {
  throw new ExtensionHostError('invalid_arguments', message, 400);
}

export function cleanText(value: unknown, max: number) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') invalid('Send text.');
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (text.length > max) invalid(`Text is limited to ${max} characters.`);
  return text || null;
}

export function createLibrarySave({ getDb, readLibraryContext, publishEvent }: Dependencies) {
  const reviews = new Map<string, Review>();

  function sweep() {
    for (const [id, review] of reviews) if (review.expires <= Date.now()) reviews.delete(id);
  }

  /** The workspace and the live source image, exactly as a review shows them. */
  function scope(db: Database, workspaceId: string, sourceImageId: string | null) {
    const workspace = getWorkspace(workspaceId, db);
    if (!workspace) return deny();
    let source: CatalogImage | null = null;
    if (sourceImageId !== null) {
      source = getCatalogImage(sourceImageId, db);
      if (!source || source.isDeleted) return deny();
    }
    return { workspace, source };
  }

  return {
    async review(extensionId: string, input: LibrarySaveInput) {
      sweep();
      const db = getDb();
      if (reviews.size >= MAX_REVIEWS)
        throw new ExtensionHostError('extension_unavailable', 'Another save is waiting.', 503);
      if (input.bytes.length === 0 || input.bytes.length > MAX_IMAGE_BYTES)
        invalid('Use a PNG up to 32 MiB.');
      // Own the bytes: the caller's buffer can change after this line without effect.
      const bytes = Buffer.from(input.bytes);
      if (sniffImageExtension(bytes) !== '.png') invalid('Use a PNG.');
      const decoder = authoringSharp(bytes, { limitInputPixels: MAX_PIXELS });
      const meta = await decoder.metadata().catch(() => invalid('Use a static PNG.'));
      if (
        meta.format !== 'png' ||
        (meta.pages ?? 1) !== 1 ||
        !meta.width ||
        !meta.height ||
        meta.width > 8192 ||
        meta.height > 8192 ||
        meta.width * meta.height > MAX_PIXELS
      )
        invalid('Use a static PNG up to 8192 pixels a side and 16 million pixels.');
      const thumbnail = await authoringSharp(bytes, { limitInputPixels: MAX_PIXELS })
        .resize({ width: 360, height: 240, fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer()
        .catch(() => invalid('Use a static PNG.'));
      const { workspace, source } = scope(db, input.workspaceId, input.sourceImageId);
      sweep();
      if (reviews.size >= MAX_REVIEWS)
        throw new ExtensionHostError('extension_unavailable', 'Another save is waiting.', 503);
      const reviewId = randomUUID();
      reviews.set(reviewId, {
        extensionId,
        bytes,
        sha256: sha256Hex(bytes),
        width: meta.width,
        height: meta.height,
        workspaceId: workspace.id,
        sourceImageId: source?.id ?? null,
        sourceWorkspaceId: source?.workspaceId ?? null,
        title: input.title,
        relation: input.relation,
        expires: Date.now() + REVIEW_MS,
      });
      return {
        reviewId,
        width: meta.width,
        height: meta.height,
        mimeType: 'image/png' as const,
        bytes: bytes.length,
        title: input.title,
        relation: input.relation,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        source: source
          ? {
              id: source.id,
              name: catalogImageName(source),
              thumbnailUrl: source.thumbnailUrl ?? source.publicUrl ?? null,
            }
          : null,
        thumbnail: 'data:image/png;base64,' + thumbnail.toString('base64'),
      };
    },

    /** The user's answer. A review answers once, whatever the outcome. */
    async answer(extensionId: string, reviewId: string, accept: boolean) {
      sweep();
      const review = reviews.get(reviewId);
      if (!review || review.extensionId !== extensionId) return deny();
      reviews.delete(reviewId);
      if (!accept) return null;
      const db = getDb();
      const stillShown = () => {
        const { source } = scope(db, review.workspaceId, review.sourceImageId);
        // A source that moved to another workspace is not what the dialog showed.
        if (source && source.workspaceId !== review.sourceWorkspaceId) return deny();
        if (sha256Hex(review.bytes) !== review.sha256) return deny();
      };
      stillShown();
      const register = await prepareGeneratedOutput(review.bytes, review.sha256);
      stillShown();
      const context = readLibraryContext(review.workspaceId);
      const { rootPath, libraryId } = destination(db, context);
      const filePath = captureWorkflowOutput(
        context,
        {
          jobId: 'library-save-' + randomUUID(),
          recipeId: null,
          createdAt: new Date(),
          extension: '.png',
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
          await file.writeFile(review.bytes);
        } finally {
          await file.close();
        }
        const written = lstatSync(filePath, { bigint: true });
        if (
          written.dev !== created.dev ||
          written.ino !== created.ino ||
          written.nlink !== 1n ||
          written.size !== BigInt(review.bytes.length)
        )
          return deny();
        const entry = db
          .transaction(() => {
            stillShown();
            const now = destination(db, readLibraryContext(review.workspaceId));
            if (
              now.libraryId !== libraryId ||
              now.rootPath !== rootPath ||
              !sameFileVersion(written, lstatSync(filePath, { bigint: true }))
            )
              return deny();
            const row = register((input) => registerCatalogImage(input, db), {
              libraryId,
              filePath,
              width: review.width,
              height: review.height,
              mimeType: 'image/png',
              workspaceId: review.workspaceId,
              recipeId: null,
              jobId: null,
              // The receipt: core records only that the entry derives from another entry.
              generationConfig: {
                libraryResult: { extensionId },
                ...(review.sourceImageId
                  ? {
                      derivedFrom: {
                        catalogId: review.sourceImageId,
                        ...(review.relation ? { relation: review.relation } : {}),
                      },
                    }
                  : {}),
              },
            });
            if (review.title)
              db.query('UPDATE catalog_images SET title = ? WHERE id = ?').run(
                review.title,
                row.id,
              );
            return getCatalogImage(row.id, db) ?? row;
          })
          .immediate();
        committed = true;
        publishEvent('catalog.created', entry);
        return { catalogId: entry.id };
      } finally {
        if (!committed) {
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
    },
  };
}

export type LibrarySave = ReturnType<typeof createLibrarySave>;
