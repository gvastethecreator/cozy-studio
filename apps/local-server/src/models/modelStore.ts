import { createHash } from 'node:crypto';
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
