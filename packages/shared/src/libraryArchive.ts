import { z } from 'zod';
import { MAX_CATALOG_TITLE_LENGTH } from './catalogRename';
import { LOCAL_REFERENCE_HEADER } from './promptTransport';
import { validateCatalogTags, validateTagColor } from './catalogTags';
import {
  parseCatalogSmartRule,
  validateCatalogCollectionName,
  validateCollectionEmoji,
} from './catalogCollections';
import { CATALOG_MODEL_FIELDS, isRecord, type CatalogImage } from './types';
import {
  MAX_WORKSPACE_STYLE_REFS,
  normalizeWorkspaceAccent,
  normalizeWorkspaceEmoji,
  type StudioWorkspace,
} from './workspaceContracts';

export const LIBRARY_ARCHIVE_FORMAT = 'cozy-studio.library';
/**
 * Version 2 adds the workspace's linked styles; version 3 adds the workspace accent and emoji;
 * version 4 adds 3D models (`models/<sha256>.glb`, ADR 0023). Import reads every version. Bump the
 * version whenever the strict manifest gains a key, so an older build reports a version mismatch
 * instead of rejecting an unknown key. Version 5 preserves image titles, version 6 folder choices.
 * Export uses the oldest sufficient version since v3.
 */
export const LIBRARY_ARCHIVE_VERSION = 6;
export const LIBRARY_ARCHIVE_TITLE_VERSION = 5;
export const LIBRARY_ARCHIVE_MODEL_VERSION = 4;
export const LIBRARY_ARCHIVE_VERSION_WITHOUT_MODELS = 3;
export const LIBRARY_ARCHIVE_MODEL_PATH = /^models\/[0-9a-f]{64}\.glb$/;
/** The Model Store limit (ADR 0023). */
export const LIBRARY_ARCHIVE_MODEL_MAX_BYTES = 256 * 1024 * 1024;
export const LIBRARY_ARCHIVE_MAX_BYTES = 1024 * 1024 * 1024;
export const LIBRARY_ARCHIVE_IMAGE_PATH = /^images\/[A-Za-z0-9-]{1,64}\.(png|jpg|jpeg|webp|gif)$/;

const privateKey = /path|url|secret|token|password|credential|authorization|api.?key|job.?id/i;
const localLocation = /^(?:[A-Za-z]:[\\/]|[\\/]|file:|data:)/i;

export function portableParameter(value: unknown, depth = 0): unknown {
  if (depth > 10) return undefined;
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string')
    return value.length <= 65_536 && !localLocation.test(value) ? value : undefined;
  if (Array.isArray(value))
    return value.slice(0, 2000).map((item) => portableParameter(item, depth + 1) ?? null);
  if (!isRecord(value)) return undefined;
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, 2000)
      .flatMap(([key, item]) => {
        if (privateKey.test(key) || ['__proto__', 'prototype', 'constructor'].includes(key))
          return [];
        const clean = portableParameter(item, depth + 1);
        return clean === undefined ? [] : [[key, clean]];
      }),
  );
}

export const LOCAL_REFERENCE_PREFIX = `\n\n${LOCAL_REFERENCE_HEADER}\n1. Reference image: `;

// Catalog prompts can include the instructions Studio appended for a local provider.
// A workspace archive must not carry the absolute paths of its inputs.
export function portablePrompt(prompt: string) {
  const start = prompt.lastIndexOf(LOCAL_REFERENCE_PREFIX);
  return start === -1 ? prompt : prompt.slice(0, start);
}

/** Recipe parameters are data, never a portable source-asset reference. */
export function portableGenerationConfig(config: unknown): Record<string, unknown> {
  if (!isRecord(config)) return {};
  const result: Record<string, unknown> = {};
  for (const key of [
    'negativePrompt',
    'recipeId',
    'aspectRatio',
    'imageSize',
    'outputBackground',
    ...CATALOG_MODEL_FIELDS,
    'antigravityReasoningEffort',
    'outputMimeType',
    'executionSpeed',
    'executionReasoningEffort',
    'batchCount',
    'temperature',
    'providerId',
  ]) {
    const value = key === 'negativePrompt' ? config[key] : portableParameter(config[key]);
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      result[key] = value;
  }
  if (isRecord(config.workflowControls)) {
    const controls = portableParameter(config.workflowControls);
    if (isRecord(controls))
      result.workflowControls = Object.fromEntries(
        Object.entries(controls).filter(
          ([, v]) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean',
        ),
      );
  }
  // A previous interaction belongs to the source account.
  if (isRecord(config.googleImageOptions)) {
    const { thinkingLevel, operation } = config.googleImageOptions;
    result.googleImageOptions = {
      ...((thinkingLevel === 'minimal' ||
        thinkingLevel === 'medium' ||
        thinkingLevel === 'high') && { thinkingLevel }),
      ...((operation === 'upscale' || operation === 'svg_layering') && { operation }),
    };
  }
  if (typeof config.prompt === 'string') result.prompt = portablePrompt(config.prompt);
  if (isRecord(config.recipeParams)) result.recipeParams = portableParameter(config.recipeParams);
  if (Array.isArray(config.attachments)) {
    result.attachments = config.attachments
      .slice(0, 100)
      .filter(isRecord)
      .map((attachment) => ({
        name:
          typeof attachment.name === 'string'
            ? (attachment.name.split(/[\\/]/).pop()?.slice(0, 256) ?? '')
            : '',
        ...(attachment.role === 'input' || attachment.role === 'reference'
          ? { role: attachment.role }
          : {}),
        ...(typeof attachment.strength === 'number' && Number.isFinite(attachment.strength)
          ? { strength: attachment.strength }
          : {}),
      }));
  }
  return result;
}

function validated<T>(check: (value: unknown) => T) {
  return z.unknown().transform((value, ctx) => {
    try {
      return check(value);
    } catch (error) {
      ctx.addIssue({
        code: 'custom',
        message: error instanceof Error ? error.message : 'Invalid value',
      });
      return z.NEVER;
    }
  });
}

const id = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
const text = z.string().max(65_536).nullable();
const shortText = z.string().max(256).nullable();
export const libraryArchiveManifest = z
  .strictObject({
    format: z.literal(LIBRARY_ARCHIVE_FORMAT),
    version: z.union([
      z.literal(1),
      z.literal(2),
      z.literal(LIBRARY_ARCHIVE_VERSION_WITHOUT_MODELS),
      z.literal(LIBRARY_ARCHIVE_MODEL_VERSION),
      z.literal(LIBRARY_ARCHIVE_TITLE_VERSION),
      z.literal(LIBRARY_ARCHIVE_VERSION),
    ]),
    exportedAt: z.iso.datetime(),
    studioVersion: z.string().min(1).max(64),
    workspace: z.strictObject({
      name: z.string().trim().min(1).max(128),
      collectionFolders: z.literal(true).optional(),
      sortOrder: z.enum(['newest', 'oldest', 'favorite']),
      accent: z
        .string()
        .max(64)
        .nullable()
        .optional()
        .transform((value) => normalizeWorkspaceAccent(value)),
      emoji: z
        .string()
        .max(64)
        .nullable()
        .optional()
        .transform((value) => normalizeWorkspaceEmoji(value)),
      styleScope: z
        .array(
          z.strictObject({
            packId: z.string().trim().min(1).max(200),
            category: z.string().trim().min(1).max(200).optional(),
            presetId: z.string().trim().min(1).max(200).optional(),
          }),
        )
        .max(MAX_WORKSPACE_STYLE_REFS)
        .optional(),
    }),
    tags: z
      .array(
        z.strictObject({
          name: validated((value) => validateCatalogTags([value])[0]),
          color: validated(validateTagColor),
        }),
      )
      .max(20_000),
    collections: z
      .array(
        z.strictObject({
          name: validated(validateCatalogCollectionName),
          emoji: validated(validateCollectionEmoji),
          imageIds: z.array(id).max(20_000),
          rule: validated(parseCatalogSmartRule).optional(),
        }),
      )
      .max(20_000),
    images: z
      .array(
        z.strictObject({
          id,
          file: z.string().regex(LIBRARY_ARCHIVE_IMAGE_PATH),
          mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
          width: z.number().int().positive().nullable(),
          height: z.number().int().positive().nullable(),
          folderCollection: validated(validateCatalogCollectionName).optional(),
          title: z.string().min(1).max(MAX_CATALOG_TITLE_LENGTH).optional(),
          prompt: text,
          negativePrompt: text,
          aspectRatio: shortText,
          imageSize: shortText,
          recipeId: shortText,
          batchId: shortText,
          tags: validated(validateCatalogTags),
          isFavorite: z.boolean(),
          createdAt: z.iso.datetime(),
          providerId: shortText,
          generationConfig: z.record(z.string(), z.unknown()).transform(portableGenerationConfig),
          model: z
            .strictObject({
              file: z.string().regex(LIBRARY_ARCHIVE_MODEL_PATH),
              sha256: z.string().regex(/^[0-9a-f]{64}$/),
              sizeBytes: z.number().int().positive().max(LIBRARY_ARCHIVE_MODEL_MAX_BYTES),
              format: z.literal('glb'),
            })
            .refine((model) => model.file === `models/${model.sha256}.glb`)
            .optional(),
        }),
      )
      .max(20_000),
    missing: z.array(z.strictObject({ id, reason: z.literal('file_missing') })).max(20_000),
  })
  .superRefine((manifest, ctx) => {
    const unique = (values: string[], label: string) => {
      if (new Set(values).size !== values.length)
        ctx.addIssue({ code: 'custom', message: `Duplicate ${label}` });
    };
    unique(
      [...manifest.images, ...manifest.missing].map((image) => image.id),
      'image id',
    );
    unique(
      manifest.images.map((image) => image.file),
      'image file',
    );
    const fold = (name: string) => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
    unique(
      manifest.tags.map((tag) => tag.name),
      'tag',
    );
    unique(
      manifest.collections.map((collection) => fold(collection.name)),
      'collection',
    );
    const folders = new Map(
      manifest.images.flatMap((image) =>
        image.folderCollection ? [[image.id, image.folderCollection] as const] : [],
      ),
    );
    if (
      manifest.version < LIBRARY_ARCHIVE_VERSION &&
      (manifest.workspace.collectionFolders || folders.size)
    )
      ctx.addIssue({ code: 'custom', message: 'Folder choices need archive version 6.' });
    for (const collection of manifest.collections)
      for (const id of collection.imageIds)
        if (folders.get(id) === collection.name) folders.delete(id);
    if (folders.size)
      ctx.addIssue({ code: 'custom', message: 'An image must belong to its folder collection.' });
    if (
      manifest.version < LIBRARY_ARCHIVE_TITLE_VERSION &&
      manifest.images.some((image) => image.title)
    )
      ctx.addIssue({ code: 'custom', message: 'Image titles need archive version 5.' });
    if (
      manifest.version < LIBRARY_ARCHIVE_MODEL_VERSION &&
      manifest.images.some((image) => image.model)
    )
      ctx.addIssue({ code: 'custom', message: '3D models need archive version 4.' });
    const ids = new Set([...manifest.images, ...manifest.missing].map((image) => image.id));
    if (manifest.collections.some((collection) => collection.rule && collection.imageIds.length)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Smart collections cannot have manual image members.',
      });
    }
    if (
      manifest.collections.some((collection) =>
        collection.imageIds.some((value) => !ids.has(value)),
      )
    )
      ctx.addIssue({ code: 'custom', message: 'Collection refers to an unknown image' });
  });

export interface ArchiveReview {
  omissions: {
    id: string;
    name: string;
    reason: 'unsupported' | 'missing' | 'tooLarge';
  }[];
  confirmOmissions: string;
}

export type LibraryArchiveManifest = z.infer<typeof libraryArchiveManifest>;

/** The metadata a ZIP can carry, also used to protect variants in Duplicate Review. */
export function portableImageMetadata(row: CatalogImage) {
  return {
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    prompt: row.prompt === null ? null : portablePrompt(row.prompt),
    negativePrompt: row.negativePrompt,
    aspectRatio: row.aspectRatio,
    imageSize: row.imageSize,
    recipeId: row.recipeId,
    batchId: row.batchId,
    tags: row.tags,
    isFavorite: row.isFavorite,
    createdAt: row.createdAt,
    providerId: row.providerId ?? null,
    generationConfig: portableGenerationConfig(row.generationConfig),
  };
}

/** Portable keys ignore object key order. Array order, including attachment order, matters. */
export function portableMetadataKey(metadata: Record<string, unknown>) {
  return JSON.stringify(metadata, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
}

export interface LibraryArchiveImportResult {
  workspace: StudioWorkspace;
  imported: number;
  skipped: { file: string; reason: string }[];
  missing: LibraryArchiveManifest['missing'];
  /** Linked style packs that are not installed here; the workspace keeps the others. */
  skippedStylePacks: string[];
  /**
   * Images whose bytes Studio already held (Content Identity). `workspace`: the same bytes and
   * portable metadata, skipped and linked to the kept image (`skipped: true`); `other_workspace`: filed in
   * the new workspace, and `duplicateOf` names the entry elsewhere.
   */
  duplicates?: {
    file: string;
    duplicateOf: string;
    duplicateIn: 'workspace' | 'other_workspace';
    duplicateWorkspaceId?: string;
    skipped?: true;
  }[];
}
