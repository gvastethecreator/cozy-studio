import { accessSync, constants, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getSettings } from './config';
import type { JobLibraryContext } from '../../../packages/shared/src';

export const LIBRARY_FOLDERS = [
  '.studio',
  '.studio/references',
  '.studio/inputs',
  '.studio/masks',
  '.studio/transcripts',
  '.studio/state',
  '.studio/logs',
  '.studio/logs/history',
  '.studio/.trash',
  '.studio/.trash/transcripts',
  'outputs',
  'outputs/external',
  '.studio/thumbnails',
  'outputs/exports',
  '.studio/.trash/assets',
  '.studio/.trash/thumbnails',
] as const;

const LOGICAL_LIBRARY_PATHS: Record<string, string[]> = {
  'library.sqlite': ['.studio', 'studio.sqlite'],
  'studio.sqlite': ['.studio', 'studio.sqlite'],
  assets: ['outputs'],
  thumbnails: ['.studio', 'thumbnails'],
  exports: ['outputs', 'exports'],
  references: ['.studio', 'references'],
  inputs: ['.studio', 'inputs'],
  models: ['.studio', 'models'],
  masks: ['.studio', 'masks'],
  transcripts: ['.studio', 'transcripts'],
  state: ['.studio', 'state'],
  logs: ['.studio', 'logs'],
  'logs/history': ['.studio', 'logs', 'history'],
  '.trash': ['.studio', '.trash'],
  '.trash/assets': ['.studio', '.trash', 'assets'],
  '.trash/thumbnails': ['.studio', '.trash', 'thumbnails'],
  '.trash/transcripts': ['.studio', '.trash', 'transcripts'],
};

function normalizeSegments(segments: string[]) {
  return segments.join('/').replaceAll('\\', '/').replace(/^\/+/, '');
}

export function resolveLibraryPathFromRoot(libraryDir: string, ...segments: string[]) {
  if (segments.length === 0) return libraryDir;

  const logicalPath = normalizeSegments(segments);
  const [first, ...rest] = logicalPath.split('/');
  const mappedFirst = LOGICAL_LIBRARY_PATHS[first];
  const mappedExact = LOGICAL_LIBRARY_PATHS[logicalPath];

  if (mappedExact) return path.join(libraryDir, ...mappedExact);
  if (mappedFirst) return path.join(libraryDir, ...mappedFirst, ...rest);

  return path.join(libraryDir, ...segments);
}

export function resolveLibraryPath(...segments: string[]) {
  return resolveLibraryPathFromRoot(getSettings().libraryDir, ...segments);
}

export function ensureLibrary() {
  const { libraryDir } = getSettings();
  mkdirSync(libraryDir, { recursive: true });
  for (const folder of LIBRARY_FOLDERS) {
    mkdirSync(path.join(libraryDir, folder), { recursive: true });
  }

  const readmePath = path.join(libraryDir, 'README.txt');
  if (!existsSync(readmePath)) {
    writeFileSync(
      readmePath,
      [
        'Cozy Studio workspace.',
        '.studio stores local state, settings, SQLite, logs, input images, and transcripts.',
        'outputs stores generated images and user-facing exports.',
        '',
      ].join('\n'),
      'utf8',
    );
  }
}

export function inspectLibrary() {
  const { libraryDir } = getSettings();
  const readmePath = path.join(libraryDir, 'README.txt');
  const exists = existsSync(libraryDir);
  let writable = false;

  if (exists) {
    try {
      accessSync(libraryDir, constants.W_OK);
      writable = true;
    } catch {
      writable = false;
    }
  }

  const missingFolders = LIBRARY_FOLDERS.filter(
    (folder) => !existsSync(path.join(libraryDir, folder)),
  );

  return {
    exists,
    writable,
    readmePresent: existsSync(readmePath),
    missingFolders,
  };
}

export function toPublicAssetUrl(filePath: string, libraryContext?: JobLibraryContext | null) {
  const rootPath = libraryContext?.rootPath ?? getSettings().libraryDir;
  const relative = path.relative(rootPath, filePath).replaceAll(path.sep, '/');
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Cannot create a Studio Library URL for a path outside its root.');
  }
  const libraryPrefix = libraryContext?.libraryId
    ? `${encodeURIComponent(libraryContext.libraryId)}/`
    : '';
  return `/library/${libraryPrefix}${encodeURIComponent(relative).replaceAll('%2F', '/')}`;
}

export function resolvePublicLibraryPath(relativePath: string) {
  const { libraryDir } = getSettings();
  const normalized = relativePath.replaceAll('\\', '/').replace(/^\/+/, '');
  return path.join(libraryDir, ...normalized.split('/'));
}
