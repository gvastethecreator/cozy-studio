import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import { getDb } from './db/connection';
import type { ExtensionHost } from './extensions/host/extensionHost';
import { getCatalogImage, moveCatalogImageFile, type CatalogImage } from './catalog';
import {
  createFileMoveOperation,
  discardEmptyFileMoveOperation,
  recordTitleChange,
  serializeImageFileMoves,
  undoFileMoveOperation,
} from './catalogFileMoves';
import {
  MAX_CATALOG_NAME_SUGGESTIONS,
  MAX_CATALOG_RENAME_PATH,
  MAX_CATALOG_RENAME_STEM,
  MAX_CATALOG_TITLE_LENGTH,
  cleanCatalogFileStem,
  renderCatalogRenameTemplate,
  type CatalogRenameFacts,
  type CatalogRenameInput,
  type CatalogRenamePreview,
  type CatalogRenameResult,
  type CatalogRenameRow,
  type CatalogRenameUndoResult,
} from '../../../packages/shared/src/catalogRename';

/**
 * Library image renames (ADR 0018). A preview plans every name and returns a token; apply plans
 * again and refuses a plan that no longer matches. Each file moves through the File Move Log under
 * one `rename` operation, which also logs the titles, so one undo puts both back.
 */

interface PlannedRename {
  row: CatalogRenameRow;
  /** Null only for a skipped id that names no image. */
  image: CatalogImage | null;
  targetPath: string | null;
}

const MODEL_KEYS = [
  'codexImageModel',
  'reportedImageModel',
  'googleImageModel',
  'antigravityModel',
  'executionModel',
  'model',
];

function readString(config: Record<string, unknown> | null, key: string) {
  const value = config?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readFacts(image: CatalogImage, database: Database): CatalogRenameFacts {
  const workspace = database
    .query('SELECT name FROM workspaces WHERE id = ?')
    .get(image.workspaceId ?? 'default') as { name: string | null } | null;
  const collection = database
    .query(
      `SELECT collection.name FROM catalog_collection_images member
       CROSS JOIN catalog_collections collection ON collection.id = member.collection_id
       WHERE member.image_id = ? AND collection.rule_json IS NULL
       ORDER BY member.added_at, collection.name LIMIT 1`,
    )
    .get(image.id) as { name: string } | null;
  const config = image.generationConfig;
  const recipeParams = config?.recipeParams as Record<string, unknown> | undefined;
  const recipe = image.recipeId;
  return {
    name: path.parse(image.filePath).name,
    createdAt: image.createdAt,
    workspace: workspace?.name ?? null,
    collection: collection?.name ?? null,
    tags: image.tags,
    prompt: image.prompt,
    style: readString(recipeParams ?? null, 'presetName'),
    provider: image.providerId ?? null,
    model: MODEL_KEYS.map((key) => readString(config, key)).find(Boolean) ?? null,
    workflow: recipe && !['styles', 'default'].includes(recipe) ? recipe : null,
    width: image.width,
    height: image.height,
    aspect: image.aspectRatio,
    id: image.id,
  };
}

function hasRunningJob(image: CatalogImage, database: Database) {
  if (!image.jobId) return false;
  return Boolean(
    database
      .query("SELECT 1 FROM jobs WHERE id = ? AND status IN ('queued', 'running')")
      .get(image.jobId),
  );
}

/** Lowercase file names per folder; Windows and macOS compare names without case. */
function folderNames(cache: Map<string, Set<string>>, folder: string) {
  let names = cache.get(folder);
  if (!names) {
    try {
      names = new Set(readdirSync(folder).map((name) => name.toLowerCase()));
    } catch {
      names = new Set();
    }
    cache.set(folder, names);
  }
  return names;
}

function skipReason(image: CatalogImage | null, database: Database): CatalogRenameRow['reason'] {
  if (!image) return 'not_found';
  if (image.isDeleted) return 'trashed';
  // Inputs are the references jobs were made from; they keep the name they arrived with.
  if (image.origin === 'input') return 'input';
  if (!existsSync(image.filePath)) return 'missing_file';
  if (hasRunningJob(image, database)) return 'job_running';
  return undefined;
}

function planRenames(input: CatalogRenameInput, database: Database): PlannedRename[] {
  const folders = new Map<string, Set<string>>();
  const planned: PlannedRename[] = [];
  let index = 0;
  for (const imageId of input.imageIds) {
    const image = getCatalogImage(imageId, database);
    const from = image ? path.basename(image.filePath) : '';
    const skip = (reason: CatalogRenameRow['reason']) => {
      planned.push({
        row: { imageId, from, to: null, title: null, status: 'skipped', reason },
        image,
        targetPath: null,
      });
    };
    const reason = skipReason(image, database);
    if (reason || !image) {
      skip(reason);
      continue;
    }

    const given = input.names?.[imageId];
    const stem = input.template
      ? renderCatalogRenameTemplate(input.template, readFacts(image, database), index)
      : given
        ? cleanCatalogFileStem(given)
        : '';
    if (!stem) {
      skip('no_name');
      continue;
    }
    index += 1;
    const title = (input.template ? stem : given!.trim().normalize('NFC')).slice(
      0,
      MAX_CATALOG_TITLE_LENGTH,
    );
    const folder = path.dirname(image.filePath);
    const ext = path.extname(image.filePath);
    const currentStem = path.basename(image.filePath, ext);
    const taken = folderNames(folders, folder);
    let to = `${stem}${ext}`;
    let suffixed = false;
    if (stem !== currentStem) {
      const own = from.toLowerCase();
      for (let n = 2; taken.has(to.toLowerCase()) && to.toLowerCase() !== own; n += 1) {
        const suffix = `-${n}`;
        to = `${stem.slice(0, MAX_CATALOG_RENAME_STEM - suffix.length)}${suffix}${ext}`;
        suffixed = true;
      }
    }
    const targetPath = path.join(folder, to);
    if (targetPath.length > MAX_CATALOG_RENAME_PATH) {
      index -= 1;
      skip('path_too_long');
      continue;
    }
    if (to !== from) {
      taken.add(to.toLowerCase());
    }
    // Without a title the card reads the file name, so that name as the title is no change.
    const changes = to !== from || title !== (image.title ?? currentStem);
    planned.push({
      row: {
        imageId,
        from,
        ...(image.title && { fromTitle: image.title }),
        to,
        title,
        status: changes ? 'rename' : 'unchanged',
        ...(suffixed && { suffixed }),
      },
      image,
      targetPath: to !== from ? targetPath : null,
    });
  }
  return planned;
}

function planToken(planned: PlannedRename[]) {
  const hash = createHash('sha256');
  for (const { row, image } of planned)
    hash.update(JSON.stringify([row, image?.filePath ?? null, image?.title ?? null]));
  return hash.digest('hex').slice(0, 24);
}

function summarize(planned: PlannedRename[]): CatalogRenamePreview {
  const rows = planned.map((entry) => entry.row);
  const count = (status: CatalogRenameRow['status']) =>
    rows.filter((row) => row.status === status).length;
  return {
    rows,
    renameCount: count('rename'),
    unchangedCount: count('unchanged'),
    skippedCount: count('skipped'),
    suffixedCount: rows.filter((row) => row.suffixed).length,
    planToken: planToken(planned),
  };
}

export function previewCatalogRename(input: CatalogRenameInput, db?: Database) {
  return summarize(planRenames(input, getDb(db)));
}

function failureMessage(error: unknown) {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES')
    return 'Another program is using the file.';
  return error instanceof Error ? error.message : 'The file could not be renamed.';
}

/**
 * Renames along the plan the preview showed. A Library change since the preview returns
 * `plan_stale` with the new preview, and nothing is renamed.
 */
export function applyCatalogRename(
  input: CatalogRenameInput,
  expectedToken: string,
  {
    db,
    moveFile = moveCatalogImageFile,
  }: { db?: Database; moveFile?: typeof moveCatalogImageFile } = {},
) {
  const database = getDb(db);
  return serializeImageFileMoves(input.imageIds, database, () =>
    applyCatalogRenameUnlocked(input, expectedToken, database, moveFile),
  );
}

function applyCatalogRenameUnlocked(
  input: CatalogRenameInput,
  expectedToken: string,
  database: Database,
  moveFile: typeof moveCatalogImageFile,
): CatalogRenameResult | { error: 'plan_stale'; preview: CatalogRenamePreview } {
  const planned = planRenames(input, database);
  const preview = summarize(planned);
  if (preview.planToken !== expectedToken) return { error: 'plan_stale', preview };
  const workspaces = new Set(planned.map(({ image }) => image?.workspaceId ?? 'default'));
  const operationId = createFileMoveOperation(
    'rename',
    workspaces.size === 1 ? [...workspaces][0]! : null,
    database,
  );
  const result: CatalogRenameResult = { operationId, renamedCount: 0, skipped: [], failed: [] };
  for (const { row, image, targetPath } of planned) {
    if (row.status === 'skipped') {
      result.skipped.push({ imageId: row.imageId, reason: row.reason! });
      continue;
    }
    if (row.status === 'unchanged' || !image) continue;
    try {
      if (targetPath) {
        if (row.to!.toLowerCase() === row.from.toLowerCase()) {
          // A case-only rename goes through a free name: the file system sees one name.
          const parsed = path.parse(image.filePath);
          const temporary = path.join(
            parsed.dir,
            `${parsed.name}.rename-${randomUUID().slice(0, 8)}${parsed.ext}`,
          );
          moveFile(image.id, temporary, { db: database, operationId });
          try {
            moveFile(image.id, targetPath, { db: database, operationId });
          } catch (error) {
            moveFile(image.id, image.filePath, { db: database, operationId });
            throw error;
          }
        } else moveFile(image.id, targetPath, { db: database, operationId });
      }
      recordTitleChange(
        { operationId, imageId: image.id, fromTitle: image.title ?? null, toTitle: row.title },
        database,
      );
      result.renamedCount += 1;
    } catch (error) {
      result.failed.push({ imageId: row.imageId, error: failureMessage(error) });
    }
  }
  discardEmptyFileMoveOperation(operationId, database);
  if (!result.renamedCount) result.operationId = null;
  return result;
}

/** Puts back the file names and titles of one rename. */
export async function undoCatalogRename(
  operationId: string,
  options: { db?: Database; moveFile?: typeof moveCatalogImageFile } = {},
): Promise<CatalogRenameUndoResult | { error: 'unknown_operation' | 'already_undone' }> {
  const database = getDb(options.db);
  const moveFile = options.moveFile ?? moveCatalogImageFile;
  const operation = database
    .query('SELECT kind FROM catalog_file_move_operations WHERE id = ?')
    .get(operationId) as { kind: string } | null;
  if (operation?.kind !== 'rename') return { error: 'unknown_operation' };
  const result = await undoFileMoveOperation(operationId, {
    moveFile: (id, targetPath, undoId) =>
      moveFile(id, targetPath, { db: database, operationId: undoId }),
    db: database,
  });
  if ('error' in result)
    return { error: result.error === 'already_undone' ? 'already_undone' : 'unknown_operation' };
  return {
    movedCount: result.movedCount,
    titleCount: result.titleCount ?? 0,
    skipped: result.skipped,
  };
}

/**
 * Names from the first enabled extension that contributes `imageNames` (Extension API 1.2.0),
 * such as a local vision model. Null when none is enabled. Unknown ids and empty names drop out.
 */
export async function suggestCatalogImageNames(
  host: Pick<ExtensionHost, 'list' | 'callTool'>,
  imageIds: string[],
) {
  const { extensions } = await host.list();
  const owner = extensions.find(
    (extension) => extension.state === 'enabled' && extension.imageNames,
  );
  if (!owner?.imageNames) return null;
  const asked = imageIds.slice(0, MAX_CATALOG_NAME_SUGGESTIONS);
  const value = (await host.callTool(owner.imageNames, { imageIds: asked })) as {
    names?: unknown;
  } | null;
  const names: Record<string, string> = {};
  for (const item of Array.isArray(value?.names) ? value.names : []) {
    const { imageId, name } = (item ?? {}) as { imageId?: unknown; name?: unknown };
    if (typeof imageId !== 'string' || !asked.includes(imageId) || typeof name !== 'string')
      continue;
    const trimmed = name.trim().slice(0, MAX_CATALOG_TITLE_LENGTH);
    if (trimmed) names[imageId] = trimmed;
  }
  return { extensionId: owner.id, names };
}
