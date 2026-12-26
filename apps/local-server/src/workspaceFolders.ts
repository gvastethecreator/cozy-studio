import { serverText, type ServerText } from '../../../packages/shared/src/serverMessages';
import { existsSync, rmdirSync } from 'node:fs';
import path from 'node:path';
import type { StudioWorkspace } from '../../../packages/shared/src/workspaceContracts';
import { isDefaultWorkspaceId } from '../../../packages/shared/src/workspaceContracts';
import type { CatalogImage, FolderImage } from './catalog';
import { workspaceOutputSlug, workspaceOutputSlugMap } from './outputOrganization';
import { serializeCatalogFileMoves } from './catalogFileMoves';

/** The Output Folder and workspace slugs while workspace is the first folder level. */
export interface WorkspaceFolderLayout {
  libraryId: string;
  rootPath: string;
  slugs: Map<string, string>;
  /** Collection folder names per workspace id, lower case (ADR 0018). */
  collectionFolders?: Map<string, Set<string>>;
}

export interface WorkspaceFoldersResult {
  matchedCount: number;
  movedCount: number;
  failed: { id: string; message: string }[];
  /** The File Move Log operation to undo; null when nothing moved. */
  operationId?: string | null;
}

/** A rename refused because a file could not move; nothing changed. */
export interface WorkspaceFolderRenameRefusal {
  error: string;
  errorText?: ServerText;
  failed: { id: string; message: string }[];
}

export function freePath(target: string) {
  const parsed = path.parse(target);
  let candidate = target;
  for (let index = 2; existsSync(candidate); index += 1)
    candidate = path.join(parsed.dir, `${parsed.name}-${index}${parsed.ext}`);
  return candidate;
}

export function isInside(folder: string, filePath: string) {
  const relative = path.relative(folder, filePath);
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Removes the empty folders that held `files`, up to and including `top`; others stay. */
function removeEmptyFolders(files: string[], top: string) {
  for (const folder of new Set(files.map((file) => path.dirname(file)))) {
    for (let dir = folder; isInside(top, dir) || dir === top; dir = path.dirname(dir)) {
      try {
        rmdirSync(dir);
      } catch {
        break;
      }
    }
  }
}

/**
 * Where an Output Folder image belongs: `<root>/<workspace slug>/<rest>`. A first folder named
 * after any workspace is replaced, so a moved image leaves its old workspace folder, and a
 * collection folder of that old workspace is dropped with it. Returns null for images outside the
 * Output Folder.
 */
export function workspaceFolderTarget(image: FolderImage, layout: WorkspaceFolderLayout) {
  if (image.isDeleted || image.libraryId !== layout.libraryId) return null;
  const relative = path.relative(layout.rootPath, image.filePath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  const parts = relative.split(/[\\/]/);
  const owners = new Map([...layout.slugs].map(([id, slug]) => [slug.toLowerCase(), id]));
  const owner = parts.length > 1 ? owners.get(parts[0]!.toLowerCase()) : undefined;
  let rest = owner ? parts.slice(1) : parts;
  const workspaceId = image.workspaceId ?? 'default';
  if (
    owner &&
    owner !== workspaceId &&
    rest.length > 1 &&
    layout.collectionFolders?.get(owner)?.has(rest[0]!.toLowerCase())
  )
    rest = rest.slice(1);
  const slug = layout.slugs.get(workspaceId) ?? 'default';
  const target = path.join(layout.rootPath, slug, ...rest);
  if (target.toLowerCase() === image.filePath.toLowerCase()) return null;
  return freePath(target);
}

/**
 * Updates an image with a workspace patch and puts its file in that workspace folder. The file moves
 * first and the row second; a failed row write moves the file back, so a failure leaves the image
 * where it was. Images outside the Output Folder, or without a file, change only their row.
 */
export function moveImageToWorkspace(
  id: string,
  patch: { isFavorite?: boolean; workspaceId: string | null },
  {
    layout,
    getImage,
    updateImage,
    moveFile,
  }: {
    layout: WorkspaceFolderLayout | null;
    getImage: (id: string) => CatalogImage | null;
    updateImage: (
      id: string,
      patch: { isFavorite?: boolean; workspaceId: string | null },
      originalPath: string,
    ) => CatalogImage | null;
    moveFile: (id: string, targetPath: string) => CatalogImage | null;
  },
) {
  const image = getImage(id);
  if (!image) return null;
  const workspaceId = patch.workspaceId ?? 'default';
  // An unknown workspace has no slug; the row write below rejects it before any file moves.
  const target =
    layout &&
    layout.slugs.has(workspaceId) &&
    existsSync(image.filePath) &&
    workspaceFolderTarget({ ...image, workspaceId }, layout);
  if (target) moveFile(id, target);
  try {
    return updateImage(id, patch, image.filePath);
  } catch (error) {
    if (target) moveFile(id, image.filePath);
    throw error;
  }
}

/** Moves every live Output Folder image into its workspace folder, yielding between chunks. */
async function applyWorkspaceFoldersUnlocked(
  layout: WorkspaceFolderLayout,
  images: FolderImage[],
  moveFile: (id: string, targetPath: string) => CatalogImage | null,
): Promise<WorkspaceFoldersResult> {
  const result: WorkspaceFoldersResult = {
    matchedCount: 0,
    movedCount: 0,
    failed: [],
  };
  for (const [index, image] of images.entries()) {
    if (index % 200 === 199) await new Promise((resolve) => setImmediate(resolve));
    const target = workspaceFolderTarget(image, layout);
    if (!target) continue;
    result.matchedCount += 1;
    try {
      if (!existsSync(image.filePath)) throw new Error('The file is missing.');
      moveFile(image.id, target);
      result.movedCount += 1;
    } catch (error) {
      result.failed.push({
        id: image.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return result;
}

/**
 * Moves images behind the file-move queue so Library-wide moves cannot overlap undo or folder
 * moves. The layout and the image list are read inside the queue, when the turn starts: a move
 * that waited behind another never works on paths the first one already moved away.
 */
export function applyWorkspaceFolders(
  readWork: () => { layout: WorkspaceFolderLayout; images: FolderImage[] } | null,
  moveFile: (id: string, targetPath: string) => CatalogImage | null,
): Promise<WorkspaceFoldersResult | null> {
  return serializeCatalogFileMoves(null, () => {
    const work = readWork();
    if (!work) return null;
    return applyWorkspaceFoldersUnlocked(work.layout, work.images, moveFile);
  });
}

/**
 * Renames a workspace together with its Workspace Folder (ADR 0018). While workspace is the first
 * folder level, its Output Folder files move to the new folder as one File Move Log operation; if
 * one cannot move, the moved ones go back and the rename is refused. While the level is off, the
 * stored folder name follows the new name only when the old folder does not exist, so a later
 * "Move images" still finds the files there.
 */
export function renameWorkspaceWithFolder<Patch extends { name?: string }>(
  id: string,
  patch: Patch,
  {
    layout,
    outputRoot,
    listWorkspaces,
    listLiveImages,
    updateWorkspace,
    moveFile,
    createOperation,
    discardOperation,
  }: {
    layout: WorkspaceFolderLayout | null;
    /** The selected Output Folder root, or null when generations stay in the data folder. */
    outputRoot: string | null;
    listWorkspaces: () => StudioWorkspace[];
    listLiveImages: (workspaceId: string) => FolderImage[];
    updateWorkspace: (id: string, patch: Patch & { folderName?: string }) => StudioWorkspace | null;
    moveFile: (id: string, targetPath: string, operationId: string) => unknown;
    createOperation: (workspaceId: string) => string;
    discardOperation: (operationId: string) => void;
  },
): StudioWorkspace | null | WorkspaceFolderRenameRefusal {
  const workspaces = listWorkspaces();
  if (patch.name === undefined || isDefaultWorkspaceId(id) || !workspaces.some((w) => w.id === id))
    return updateWorkspace(id, patch);
  const slugs = workspaceOutputSlugMap(workspaces);
  const oldFolder = slugs.get(id)!;
  const newFolder = workspaceOutputSlug(
    { id, name: patch.name },
    [...slugs].filter(([workspaceId]) => workspaceId !== id).map(([, slug]) => slug),
  );
  // Windows folders ignore case, so a case-only change keeps the folder.
  if (newFolder.toLowerCase() === oldFolder.toLowerCase()) return updateWorkspace(id, patch);
  const root = layout?.rootPath ?? outputRoot;
  const oldDir = root ? path.join(root, oldFolder) : null;
  if (!layout || !oldDir) {
    const keep = oldDir !== null && existsSync(oldDir);
    return updateWorkspace(id, keep ? patch : { ...patch, folderName: newFolder });
  }
  const images = listLiveImages(id).filter(
    (image) =>
      image.libraryId === layout.libraryId &&
      isInside(oldDir, image.filePath) &&
      existsSync(image.filePath),
  );
  const operationId = createOperation(id);
  const newDir = path.join(layout.rootPath, newFolder);
  const moved: { id: string; from: string; to: string }[] = [];
  const putBack = () => {
    const failed: WorkspaceFolderRenameRefusal['failed'] = [];
    for (const move of [...moved].reverse()) {
      try {
        moveFile(move.id, move.from, operationId);
      } catch (error) {
        failed.push({
          id: move.id,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    removeEmptyFolders(
      moved.map((move) => move.to),
      newDir,
    );
    return failed;
  };
  for (const image of images) {
    const target = freePath(path.join(newDir, path.relative(oldDir, image.filePath)));
    try {
      moveFile(image.id, target, operationId);
      moved.push({ id: image.id, from: image.filePath, to: target });
    } catch (error) {
      const failed = [
        { id: image.id, message: error instanceof Error ? error.message : String(error) },
        ...putBack(),
      ];
      return {
        errorText: serverText('maintenance.workspaceFolder'),
        error:
          'A file could not move to the new workspace folder, so the workspace keeps its name. Close the program that uses it and try again.',
        failed,
      };
    }
  }
  const workspace = updateWorkspace(id, { ...patch, folderName: newFolder });
  if (!workspace) {
    putBack();
    return null;
  }
  if (!moved.length) discardOperation(operationId);
  removeEmptyFolders(
    moved.map((move) => move.from),
    oldDir,
  );
  return workspace;
}
