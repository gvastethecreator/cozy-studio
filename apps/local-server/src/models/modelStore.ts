import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { resolveLibraryPath, resolveLibraryPathFromRoot } from '../library';
import { placeManagedFile } from '../managedFile';

/** `.studio/models/<sha256>.glb` in the Studio Data Folder: written once, never moved (ADR 0023). */
export function modelStoreDir(libraryDir: string) {
  return resolveLibraryPathFromRoot(libraryDir, 'models');
}

export function modelStorePath(libraryDir: string, sha256: string) {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('A Model Store file needs a SHA-256 name.');
  return path.join(modelStoreDir(libraryDir), `${sha256}.glb`);
}

/** Keep a provider result until the worker finalizes its preview, including after a restart. */
export function stageModelResult(libraryDir: string, jobId: string, bytes: Uint8Array) {
  const dir = resolveLibraryPathFromRoot(libraryDir, 'state', 'model-results');
  mkdirSync(dir, { recursive: true });
  const sourcePath = path.join(dir, `${jobId}.glb`);
  writeFileSync(sourcePath, bytes);
  return { previewIndex: 0, sourcePath };
}

/** Write checked GLB bytes into the store, or find the same bytes already there. */
export function storeModel(libraryDir: string, bytes: Uint8Array) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const filePath = modelStorePath(libraryDir, sha256);
  placeManagedFile(filePath, bytes);
  return { sha256, filePath, sizeBytes: bytes.length };
}

/** The store file in the current Studio Data Folder. Rows hold no path, so a moved folder works. */
export function currentModelStorePath(sha256: string) {
  return modelStorePath(resolveLibraryPath(), sha256);
}
