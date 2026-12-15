import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * The raw Character Lab sheets are authoring input and are not part of the repository.
 * The build scripts also WRITE into this folder (sheets in mannequin-v1-512 when missing,
 * frames in option-icons-v1/frames-512), so it must be writable.
 * Recorded paths keep the logical prefix below so rebuilt manifests stay byte-identical.
 */
export const CHARACTER_LAB_SOURCES_LOGICAL = 'assets/recipes/character-lab/sources';

export function resolveCharacterLabSourcesDir(): string {
  const argv = process.argv.slice(2);
  const flagIndex = argv.findIndex((arg) => arg === '--sources' || arg.startsWith('--sources='));
  let value: string | undefined;
  if (flagIndex >= 0) {
    const arg = argv[flagIndex];
    value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[flagIndex + 1];
  }
  value ??= process.env.CHARACTER_LAB_SOURCES_DIR;
  if (!value) {
    throw new Error(
      'Character Lab sources folder is not set. Pass --sources <dir> or set CHARACTER_LAB_SOURCES_DIR to the folder that holds mannequin-v1-512 and option-icons-v1.',
    );
  }
  const resolved = path.resolve(value);
  if (!existsSync(resolved)) {
    throw new Error(`Character Lab sources folder does not exist: ${resolved}`);
  }
  return resolved;
}

/** True when filePath is the sources folder or lies inside it, on any drive. */
export function isInsideSourcesDir(sourcesDir: string, filePath: string): boolean {
  const relative = path.relative(sourcesDir, filePath);
  if (relative === '') return true;
  if (path.isAbsolute(relative)) return false;
  return relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

/** Maps a recorded repo-relative path to its real file; sources resolve to the external folder. */
export function resolveRecordedPath(
  repoRoot: string,
  sourcesDir: string,
  recorded: string,
): string {
  const prefix = `${CHARACTER_LAB_SOURCES_LOGICAL}/`;
  return recorded.startsWith(prefix)
    ? path.join(sourcesDir, recorded.slice(prefix.length))
    : path.join(repoRoot, recorded);
}

/** Maps a real file under the sources folder to its recorded repo-relative path. */
export function recordSourcePath(sourcesDir: string, filePath: string): string {
  return `${CHARACTER_LAB_SOURCES_LOGICAL}/${path
    .relative(sourcesDir, filePath)
    .replaceAll(path.sep, '/')}`;
}
