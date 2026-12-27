import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  readdirSync,
  lstatSync,
  rmdirSync,
} from 'node:fs';
import path from 'node:path';
import { getSettings } from './config';
import { encodeResizedWebpFromPath } from './imagePipeline';
import { resolveLibraryPathFromRoot } from './library';

const DEFAULT_THUMBNAIL_MAX_EDGE = 512;
const MIN_THUMBNAIL_MAX_EDGE = 48;
const MAX_THUMBNAIL_MAX_EDGE = 1024;
const DEFAULT_ASSET_CACHE_SECONDS = 60 * 60;
const DEFAULT_THUMBNAIL_CACHE_SECONDS = 24 * 60 * 60;

const thumbnailGenerationByPath = new Map<string, Promise<string>>();

function normalizeRelativePath(relativePath: string) {
  return relativePath.replaceAll('\\', '/').replace(/^\/+/, '');
}

export function resolveThumbnailMaxEdge(rawValue?: number | string | null) {
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_THUMBNAIL_MAX_EDGE;
  }

  return Math.max(MIN_THUMBNAIL_MAX_EDGE, Math.min(MAX_THUMBNAIL_MAX_EDGE, Math.round(parsed)));
}

function isThumbnailAssetPath(filePath: string, libraryDir: string = getSettings().libraryDir) {
  const relativePath = normalizeRelativePath(path.relative(libraryDir, filePath));
  return (
    relativePath.startsWith('.studio/thumbnails/') ||
    relativePath.startsWith('outputs/thumbnails/') ||
    relativePath.startsWith('outputs/.trash/thumbnails/')
  );
}

type ThumbnailOptions = {
  libraryDir?: string;
  maxEdge?: number | string | null;
  catalogThumbnail?: string | null;
};

export function resolveLibraryThumbnailPath(
  sourceFilePath: string,
  options: ThumbnailOptions = {},
) {
  const libraryDir = options.libraryDir ?? getSettings().libraryDir;
  const relativePath = normalizeRelativePath(path.relative(libraryDir, sourceFilePath));
  const maxEdge = resolveThumbnailMaxEdge(options.maxEdge);
  const stat = statSync(sourceFilePath);
  const cacheKey = createHash('sha1')
    .update(`${relativePath}:${stat.size}:${Math.floor(stat.mtimeMs)}:${maxEdge}`)
    .digest('hex')
    .slice(0, 12);

  const file = `${cacheKey}.${maxEdge}.webp`;
  const owner = options.catalogThumbnail;
  // Derived sizes follow the stored thumbnail even after a rename changes the source path.
  if (
    owner &&
    path.dirname(owner) === resolveLibraryPathFromRoot(libraryDir, 'thumbnails') &&
    path.basename(owner) !== file
  ) {
    const dir = owner + '.sizes';
    if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error('Invalid thumbnail directory.');
    return path.join(dir, file);
  }
  return resolveLibraryPathFromRoot(libraryDir, 'thumbnails', file);
}

/** Only the cache files created alongside this entry's thumbnail. */
export function removeThumbnailSizes(thumbnail: string) {
  if (!isThumbnailAssetPath(thumbnail)) return;
  const dir = thumbnail + '.sizes';
  const stat = lstatSync(dir, { throwIfNoEntry: false });
  if (!stat?.isDirectory() || stat.isSymbolicLink()) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && /^[a-f0-9]{12}\.\d+\.webp$/.test(entry.name))
      rmSync(path.join(dir, entry.name), { force: true });
  }
  if (!readdirSync(dir).length) rmdirSync(dir);
}

export async function ensureThumbnailVariant(
  sourceFilePath: string,
  options: ThumbnailOptions = {},
) {
  const libraryDir = options.libraryDir ?? getSettings().libraryDir;
  const maxEdge = resolveThumbnailMaxEdge(options.maxEdge);

  if (isThumbnailAssetPath(sourceFilePath, libraryDir)) {
    return sourceFilePath;
  }

  const thumbnailPath = resolveLibraryThumbnailPath(sourceFilePath, {
    catalogThumbnail: options.catalogThumbnail,
    libraryDir,
    maxEdge,
  });

  if (existsSync(thumbnailPath)) {
    return thumbnailPath;
  }

  const pendingGeneration = thumbnailGenerationByPath.get(thumbnailPath);
  if (pendingGeneration) {
    return pendingGeneration;
  }

  const generation = (async () => {
    mkdirSync(path.dirname(thumbnailPath), { recursive: true });
    // Sizes made before they were grouped by owner sit beside the stored thumbnails. Move, never redo.
    // The default size is skipped: that file can be another entry's stored thumbnail.
    const earlier = resolveLibraryPathFromRoot(
      libraryDir,
      'thumbnails',
      path.basename(thumbnailPath),
    );
    if (
      earlier !== thumbnailPath &&
      maxEdge !== DEFAULT_THUMBNAIL_MAX_EDGE &&
      existsSync(earlier)
    ) {
      try {
        renameSync(earlier, thumbnailPath);
        return thumbnailPath;
      } catch {
        // In use on Windows: make a new one.
      }
    }
    const partial = `${thumbnailPath}.${randomUUID()}.partial`;
    try {
      await encodeResizedWebpFromPath(sourceFilePath, partial, {
        maxEdge,
        quality: 82,
      });
      renameSync(partial, thumbnailPath);
    } catch (error) {
      rmSync(partial, { force: true });
      throw error;
    }
    return thumbnailPath;
  })();

  thumbnailGenerationByPath.set(thumbnailPath, generation);

  try {
    return await generation;
  } finally {
    thumbnailGenerationByPath.delete(thumbnailPath);
  }
}

function resolveLibraryAssetContentType(filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.svg':
      return 'image/svg+xml; charset=utf-8';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.avif':
      return 'image/avif';
    default:
      return 'application/octet-stream';
  }
}

export function buildLibraryAssetHeaders(
  filePath: string,
  options: { cacheSeconds?: number } = {},
) {
  const stats = statSync(filePath);
  const cacheSeconds = options.cacheSeconds ?? DEFAULT_ASSET_CACHE_SECONDS;
  const contentType = resolveLibraryAssetContentType(filePath);

  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': `private, max-age=${cacheSeconds}, stale-while-revalidate=86400`,
    'Content-Length': String(stats.size),
    'Last-Modified': stats.mtime.toUTCString(),
    ETag: `W/"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`,
  };
  if (contentType.startsWith('image/svg+xml')) {
    // An SVG opened in its own tab is a document, not a passive <img>.
    headers['Content-Security-Policy'] =
      "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:";
  }
  return headers;
}

export function resolveAssetCacheSeconds(variant?: string | null) {
  return variant === 'thumb' ? DEFAULT_THUMBNAIL_CACHE_SECONDS : DEFAULT_ASSET_CACHE_SECONDS;
}
