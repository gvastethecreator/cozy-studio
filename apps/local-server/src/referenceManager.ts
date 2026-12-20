import { serverText, withServerText } from '../../../packages/shared/src/serverMessages';
import { createHash } from 'node:crypto';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import type { GenerationTaskAssetRef, GenerationTaskSpec } from '../../../packages/shared/src';
import { getDb } from './db/connection';
import { encodePngFromBytes, encodeResizedWebpFromBytes } from './imagePipeline';
import { findStoredInput, putStoredInput, type InputEncoding } from './inputStore';

export interface RawReference {
  name: string;
  dataUrl: string;
  strength: number;
  /** The asset role in the task spec. Masks and control guides are stored lossless. */
  role?: GenerationTaskAssetRef['role'];
}

type ReferenceMimeType = 'image/webp' | 'image/png' | 'image/jpeg';

export interface ProcessedReference<Mime extends ReferenceMimeType = ReferenceMimeType> {
  name: string;
  path: string;
  strength: number;
  mimeType: Mime;
  fileSizeBytes: number;
  width: number | null;
  height: number | null;
  /** SHA-256 of the stored file, and of the bytes the caller sent (Content Identity checks). */
  sha256?: string;
  sourceSha256?: string;
  sourceByteLength?: number;
}

export interface ReferenceResult<Mime extends ReferenceMimeType = ReferenceMimeType> {
  persistedRefs: ProcessedReference<Mime>[];
  augmentedPrompt: string;
}

export interface ReferencePayloadLimits {
  maxCount: number;
  maxBytes: number;
  maxTotalBytes: number;
  maxOutputBytes: number;
}

export const REFERENCE_CONTEXT_MAX_COUNT = 5;
export const REFERENCE_CONTEXT_MAX_EDGE = 2048;
export const REFERENCE_CONTEXT_WEBP_QUALITY = 82;
export const REFERENCE_CONTEXT_MAX_WEBP_BYTES = 4 * 1024 * 1024;

export const DEFAULT_REFERENCE_PAYLOAD_LIMITS: ReferencePayloadLimits = {
  maxCount: REFERENCE_CONTEXT_MAX_COUNT,
  maxBytes: 25 * 1024 * 1024,
  maxTotalBytes: 64 * 1024 * 1024,
  maxOutputBytes: REFERENCE_CONTEXT_MAX_WEBP_BYTES,
};

export class ReferenceProcessingError extends Error {
  constructor(
    public readonly referenceName: string,
    public readonly reason: string,
  ) {
    super(`Invalid reference "${referenceName}": ${reason}`);
    this.name = 'ReferenceError';
  }
}

function decodeDataUrl(reference: RawReference) {
  const match = /^data:(image\/(?:png|jpe?g|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    reference.dataUrl,
  );
  if (!match) {
    throw withServerText(
      new ReferenceProcessingError(reference.name, 'expected image data URL with base64 payload'),
      serverText('reference.url'),
    );
  }
  try {
    const normalized = match[2].replace(/\s+/g, '');
    const bytes = Buffer.from(normalized, 'base64');
    if (bytes.length === 0) {
      throw new Error('empty decoded payload');
    }
    const mimeType = match[1].toLowerCase().replace('image/jpg', 'image/jpeg');
    return { bytes, mimeType };
  } catch {
    throw withServerText(
      new ReferenceProcessingError(reference.name, 'base64 payload could not be decoded'),
      serverText('reference.decode'),
    );
  }
}

export interface DecodedReference {
  reference: RawReference;
  bytes: Buffer;
  mimeType: string;
}

interface NormalizedReference {
  bytes: Uint8Array;
  width: number | null;
  height: number | null;
}

export function prepareReferencesForPersistence(
  references: RawReference[],
  limits: ReferencePayloadLimits = DEFAULT_REFERENCE_PAYLOAD_LIMITS,
): DecodedReference[] {
  if (references.length > limits.maxCount) {
    throw withServerText(
      new ReferenceProcessingError(
        'references',
        `too many references; maximum is ${limits.maxCount}`,
      ),
      serverText('reference.count', { max: limits.maxCount }),
    );
  }

  let totalBytes = 0;
  return references.map((reference) => {
    const decoded = decodeDataUrl(reference);
    const { bytes } = decoded;
    if (bytes.length > limits.maxBytes) {
      throw withServerText(
        new ReferenceProcessingError(reference.name, `reference exceeds ${limits.maxBytes} bytes`),
        serverText('reference.size', { max: limits.maxBytes }),
      );
    }
    totalBytes += bytes.length;
    if (totalBytes > limits.maxTotalBytes) {
      throw withServerText(
        new ReferenceProcessingError(
          reference.name,
          `references exceed ${limits.maxTotalBytes} total bytes`,
        ),
        serverText('reference.total', { max: limits.maxTotalBytes }),
      );
    }
    return { reference, bytes, mimeType: decoded.mimeType };
  });
}

async function normalizeReferenceForContext(
  decoded: DecodedReference,
  limits: ReferencePayloadLimits,
): Promise<NormalizedReference> {
  const attempts = [
    { maxEdge: REFERENCE_CONTEXT_MAX_EDGE, quality: REFERENCE_CONTEXT_WEBP_QUALITY },
    { maxEdge: 1792, quality: 78 },
    { maxEdge: 1536, quality: 74 },
    { maxEdge: 1280, quality: 70 },
  ];

  let smallest: NormalizedReference | null = null;

  for (const attempt of attempts) {
    try {
      const result = await encodeResizedWebpFromBytes(decoded.bytes, {
        maxEdge: attempt.maxEdge,
        quality: attempt.quality,
      });
      const normalized = {
        bytes: result.bytes,
        width: result.width,
        height: result.height,
      };

      if (!smallest || normalized.bytes.length < smallest.bytes.length) {
        smallest = normalized;
      }

      if (normalized.bytes.length <= limits.maxOutputBytes) {
        return normalized;
      }
    } catch {
      throw withServerText(
        new ReferenceProcessingError(
          decoded.reference.name,
          'image could not be converted to WebP context format',
        ),
        serverText('reference.webp'),
      );
    }
  }

  if (smallest && smallest.bytes.length <= limits.maxOutputBytes) {
    return smallest;
  }

  throw withServerText(
    new ReferenceProcessingError(
      decoded.reference.name,
      `converted WebP reference exceeds ${limits.maxOutputBytes} bytes`,
    ),
    serverText('reference.output', { max: limits.maxOutputBytes }),
  );
}

function buildPromptWithReferences(prompt: string, references: ProcessedReference[]) {
  if (references.length === 0) return prompt;
  const referenceBlock = references
    .map(
      (reference, index) =>
        `${index + 1}. Reference image: ${reference.path} (${reference.name}, strength ${reference.strength.toFixed(2)})`,
    )
    .join('\n');
  return `${prompt}

Use these local reference image files as visual context for the requested image. Respect the strength value as the visual influence for each reference:
${referenceBlock}`;
}

/** The encoding an input gets in the Input Store: by role, or the original when the provider needs it. */
export function inputEncodingFor(
  role: GenerationTaskAssetRef['role'] | undefined,
  preserveOriginals = false,
): InputEncoding {
  if (preserveOriginals) return 'original';
  return role === 'mask' || role === 'control' ? 'lossless-png-v1' : 'reference-webp-v1';
}

async function encodeLosslessPng(decoded: DecodedReference, limits: ReferencePayloadLimits) {
  try {
    const encoded = await encodePngFromBytes(decoded.bytes);
    if (encoded.bytes.length > limits.maxBytes) throw new Error('too large');
    return encoded;
  } catch {
    throw withServerText(
      new ReferenceProcessingError(
        decoded.reference.name,
        `image could not be stored as a lossless PNG of up to ${limits.maxBytes} bytes`,
      ),
      serverText('reference.png', { max: limits.maxBytes }),
    );
  }
}

async function readOriginal(decoded: DecodedReference) {
  const mime = decoded.mimeType;
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp')
    throw withServerText(
      new ReferenceProcessingError(
        decoded.reference.name,
        'Nano Banana 3 original references must be PNG, JPEG or WebP',
      ),
      serverText('reference.original'),
    );
  try {
    const { authoringSharp } = await import('./sharpAuthoringAdapter');
    const metadata = await authoringSharp(decoded.bytes, {
      limitInputPixels: 8192 * 8192,
    }).metadata();
    if (`image/${metadata.format}` !== mime || !metadata.width || !metadata.height)
      throw new Error('invalid image');
    const rotated = [5, 6, 7, 8].includes(metadata.orientation ?? 1);
    return {
      bytes: decoded.bytes,
      width: rotated ? metadata.height : metadata.width,
      height: rotated ? metadata.width : metadata.height,
      mimeType: mime,
    };
  } catch {
    throw withServerText(
      new ReferenceProcessingError(
        decoded.reference.name,
        'invalid original image or dimensions exceed the native image limit',
      ),
      serverText('reference.dimensions'),
    );
  }
}

/**
 * The one write path into the Input Store (ADR 0022) for Create, job intake, MCP imports and
 * extensions. Source bytes already stored with this encoding reuse their file without encoding
 * again; new bytes are encoded once and stored by the SHA-256 of the stored bytes.
 */
export async function storeDecodedInput(
  decoded: DecodedReference,
  encoding: InputEncoding,
  libraryDir: string,
  options: { database?: Database; limits?: ReferencePayloadLimits } = {},
) {
  const database = getDb(options.database);
  const limits = options.limits ?? DEFAULT_REFERENCE_PAYLOAD_LIMITS;
  const sourceSha256 = createHash('sha256').update(decoded.bytes).digest('hex');
  const source = { sourceSha256, sourceByteLength: decoded.bytes.length };
  const existing = findStoredInput(database, libraryDir, sourceSha256, encoding);
  if (existing) return { ...existing, ...source };
  const encoded =
    encoding === 'original'
      ? await readOriginal(decoded)
      : encoding === 'lossless-png-v1'
        ? { ...(await encodeLosslessPng(decoded, limits)), mimeType: 'image/png' as const }
        : {
            ...(await normalizeReferenceForContext(decoded, limits)),
            mimeType: 'image/webp' as const,
          };
  const stored = putStoredInput(database, libraryDir, {
    bytes: encoded.bytes,
    mimeType: encoded.mimeType,
    width: encoded.width,
    height: encoded.height,
    sourceSha256,
    encoding,
  });
  return { ...stored, ...source };
}

/**
 * Stores each reference once in the Input Store. Jobs and handoffs that send the same image share
 * the file, which is never rewritten.
 */
export async function processReferences(
  prompt: string,
  references: RawReference[],
  libraryDir: string,
  options?: { preserveOriginals?: boolean; maxCount?: number; database?: Database },
): Promise<ReferenceResult> {
  if (references.length === 0) {
    return { persistedRefs: [], augmentedPrompt: prompt };
  }

  const limits = {
    ...DEFAULT_REFERENCE_PAYLOAD_LIMITS,
    ...(options?.maxCount !== undefined && { maxCount: options.maxCount }),
  };
  const decodedReferences = prepareReferencesForPersistence(references, limits);
  const stored = await Promise.all(
    decodedReferences.map((decoded) =>
      storeDecodedInput(
        decoded,
        inputEncodingFor(decoded.reference.role, options?.preserveOriginals === true),
        libraryDir,
        { database: options?.database, limits },
      ),
    ),
  );

  const persistedRefs = decodedReferences.map(({ reference }, index): ProcessedReference => {
    const input = stored[index]!;
    return {
      name: reference.name || `reference-${index + 1}${path.extname(input.path)}`,
      path: input.path,
      strength: Math.max(0, Math.min(1, Number(reference.strength) || 0)),
      mimeType: input.mimeType as ReferenceMimeType,
      fileSizeBytes: input.byteLength,
      width: input.width,
      height: input.height,
      sha256: input.sha256,
      sourceSha256: input.sourceSha256,
      sourceByteLength: input.sourceByteLength,
    };
  });

  return {
    persistedRefs,
    augmentedPrompt: buildPromptWithReferences(prompt, persistedRefs),
  };
}

export function hydrateSourceSpecAssetPaths(
  sourceSpec: GenerationTaskSpec | null | undefined,
  references: RawReference[],
  persistedRefs: ProcessedReference[],
  libraryDir?: string,
  libraryId?: string,
) {
  if (!sourceSpec || sourceSpec.assets.length === 0) {
    return sourceSpec ?? null;
  }

  const usedReferenceIndexes = new Set<number>();

  const hydratedAssets = sourceSpec.assets.map((asset) => {
    const hydrateLibrarySource = () => hydrateLibrarySourceAsset(asset, libraryDir, libraryId);

    if (!asset.dataUrl) {
      return hydrateLibrarySource();
    }

    for (const [index, rawReference] of references.entries()) {
      if (usedReferenceIndexes.has(index)) continue;
      const persistedRef = persistedRefs[index] ?? null;

      const nameMatches = !asset.name || !rawReference?.name || asset.name === rawReference.name;
      const strengthMatches =
        asset.strength == null ||
        rawReference?.strength == null ||
        Math.abs(asset.strength - rawReference.strength) < 0.000_001;
      const dataUrlMatches =
        !asset.dataUrl || !rawReference?.dataUrl || asset.dataUrl === rawReference.dataUrl;

      if (!nameMatches || !strengthMatches || !dataUrlMatches) {
        continue;
      }

      if (!persistedRef) {
        return asset;
      }

      usedReferenceIndexes.add(index);
      return {
        ...asset,
        dataUrl: undefined,
        localPath: persistedRef.path,
        strength: asset.strength ?? rawReference.strength ?? persistedRef.strength,
      };
    }

    return hydrateLibrarySource();
  });

  return {
    ...sourceSpec,
    assets: hydratedAssets,
  };
}

function resolveLibrarySourceUrlToLocalPath(
  sourceUrl: string | null | undefined,
  libraryDir: string | null | undefined,
  libraryId?: string | null,
) {
  const trimmed = sourceUrl?.trim();
  if (!trimmed || !libraryDir) return null;

  let pathname = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const hostname = url.hostname.toLowerCase();
      if (hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '::1') {
        return null;
      }
      pathname = url.pathname;
    } catch {
      return null;
    }
  }

  if (pathname.startsWith('library/')) {
    pathname = `/${pathname}`;
  }

  if (!pathname.startsWith('/library/')) return null;

  let relativePath: string;
  try {
    relativePath = decodeURIComponent(pathname.slice('/library/'.length));
  } catch {
    return null;
  }

  let normalized = relativePath.replaceAll('\\', '/').replace(/^\/+/, '');
  if (libraryId && normalized.startsWith(`${libraryId}/`)) {
    normalized = normalized.slice(libraryId.length + 1);
  }
  if (!normalized || normalized.includes('\0')) return null;

  const root = path.resolve(libraryDir);
  const candidate = path.resolve(root, ...normalized.split('/'));
  const relativeToRoot = path.relative(root, candidate);
  if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
    return null;
  }

  return candidate;
}

function hydrateLibrarySourceAsset(
  asset: GenerationTaskSpec['assets'][number],
  libraryDir: string | null | undefined,
  libraryId?: string | null,
) {
  if (asset.localPath?.trim()) return asset;

  const localPath = resolveLibrarySourceUrlToLocalPath(asset.sourceUrl, libraryDir, libraryId);
  if (!localPath) return asset;

  return {
    ...asset,
    sourceUrl: undefined,
    localPath,
  };
}
