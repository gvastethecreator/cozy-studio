import {
  DEFAULT_ANALYSIS_PROVIDER_ID,
  isChatOnlyProvider,
  isClaudeCodeEffort,
  isClaudeCodeModel,
  isRetiredAnalysisProviderId,
  OLLAMA_MODEL_NAME,
  parseAnalysisProviderId,
} from '../../domain/analysis/providers';
import { DEFAULT_VIDEO_GENERATOR_ID } from '../../domain/video/generators';
import {
  AnalysisPreset,
  LEGACY_VIDEO_DIRECTOR_FORMAT,
  PromptFormat,
  RETIRED_VIDEO_PRESETS,
} from '../../types/ai';
import { SessionMode } from '../../types/core';
import { LibraryError } from './errors';

/**
 * Version 4: a session image is a Cozy catalog id (`media.catalogImageId`); the backup carries only
 * the bytes v3 sessions kept (`media.imageId`, in `images`). Versions 2 and 3 are still restored:
 * their inline images move to `images` on the way in.
 */
/** Version 5 adds chats and savedPrompts. */
export const LIBRARY_BACKUP_VERSION = 5;
export const READABLE_BACKUP_VERSIONS: readonly number[] = [2, 3, 4, 5];
/** One session row or trash item. Images are not inside, so this is a guard, not a budget. */
export const MAX_RECORD_BYTES = 32 * 1024 * 1024;
const MAX_META_BYTES = 1024 * 1024;
export const MAX_BACKUP_BYTES = 384 * 1024 * 1024;
export const MAX_LIBRARY_HTTP_BYTES = MAX_BACKUP_BYTES;
const MAX_PREFERENCE_BYTES = 64 * 1024;
const SECRET_KEY =
  /^(api[-_]?key|token|access[-_]?token|refresh[-_]?token|authorization|gemini[-_]?api[-_]?key|password|secret|bearer)$/i;
const ID_PATTERN = /^[^\p{Cc}\\/]{1,200}$/u;
const SESSION_MODES = new Set<string>(Object.values(SessionMode));
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/**
 * Preferences of removed features (Monster cloud, own themes, Cozy URL, the companion URL) and
 * switches nothing read (`reduceMotion`, `enableAntiSlop`). They are dropped on read.
 */
export const RETIRED_PREFERENCE_KEYS = [
  'cloudConfig',
  'defaultThemeIndex',
  'cozyBaseUrl',
  'credits',
  'defaultAnalysisModel',
  'defaultImageModel',
  'visualBaseUrl',
  'reduceMotion',
  'enableAntiSlop',
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Library schema 3. `Video Director` becomes `Video` with the prose family (Veo 3.1, the default
 * generator); the four video presets become General; a plain `contentVideo` string moves to
 * `legacyVideoText` (read only, the UI asks to analyze again); Extractor leftovers
 * (`spatialData`, `visualAnalysis.textures`) are dropped. Returns a copy.
 */
export function normalizeRetiredVideoData(
  session: Record<string, unknown>,
): Record<string, unknown> {
  const { spatialData: _spatialData, ...next } = session;
  if (isRecord(next.inspectorState)) {
    const { motionIntensity: _motionIntensity, ...inspector } = next.inspectorState;
    if (Array.isArray(inspector.formats)) {
      const hadDirector = inspector.formats.includes(LEGACY_VIDEO_DIRECTOR_FORMAT);
      inspector.formats = [
        ...new Set(
          inspector.formats.map((format) =>
            format === LEGACY_VIDEO_DIRECTOR_FORMAT ? PromptFormat.VIDEO : format,
          ),
        ),
      ];
      if (hadDirector && !isRecord(inspector.video)) {
        inspector.video = { generatorId: DEFAULT_VIDEO_GENERATOR_ID };
      }
    }
    if ((RETIRED_VIDEO_PRESETS as readonly unknown[]).includes(inspector.preset)) {
      inspector.preset = AnalysisPreset.GENERAL;
    }
    next.inspectorState = inspector;
  }
  if (Array.isArray(next.results)) {
    next.results = next.results.map((value) => {
      if (!isRecord(value)) return value;
      const result = { ...value };
      if (isRecord(result.origin) && result.origin.format === LEGACY_VIDEO_DIRECTOR_FORMAT) {
        result.origin = { ...result.origin, format: PromptFormat.VIDEO };
      }
      if (typeof result.contentVideo === 'string') {
        if (result.contentVideo.trim()) result.legacyVideoText = result.contentVideo;
        delete result.contentVideo;
      }
      return result;
    });
  }
  if (isRecord(next.visualAnalysis) && 'textures' in next.visualAnalysis) {
    const { textures: _textures, ...visualAnalysis } = next.visualAnalysis;
    next.visualAnalysis = visualAnalysis;
  }
  return next;
}

export interface LegacyBackupDocument {
  workspaces: unknown[];
  trash: unknown[];
}

/** An image of a version 4 backup: its id (SHA-256 of the bytes) and the bytes in base64. */
export interface BackupImage {
  id: string;
  mimeType: string;
  data: string;
}

export interface VersionedBackup {
  schemaVersion: typeof LIBRARY_BACKUP_VERSION;
  exportedAt: string;
  revision: number;
  workspaces: unknown[];
  trash: unknown[];
  images: BackupImage[];
  preferences: unknown;
  chats: unknown[];
  savedPrompts: unknown[];
}

function fail(message: string, code: LibraryError['code'] = 'invalid'): never {
  throw new LibraryError(code, 'payload', { detail: message });
}

export function plainObject(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(message);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) fail(message);
  return value as Record<string, unknown>;
}

function measureJson(value: unknown, limit: number, label: string): string {
  let encoded: string;
  try {
    encoded = JSON.stringify(value);
  } catch {
    fail(`${label} cannot be saved.`);
  }
  if (!encoded || encoded.length > limit) fail(`${label} is over the local limit.`, 'too_large');
  walkJson(value, label, { bytes: 0 }, limit);
  return encoded;
}

function walkJson(value: unknown, path: string, budget: { bytes: number }, limit: number): void {
  if (value === null || typeof value === 'boolean') {
    budget.bytes += 4;
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(`${path} is not a finite number.`);
    budget.bytes += 8;
  } else if (typeof value === 'string') {
    if (value.includes('\0')) fail(`${path} contains a forbidden character.`);
    budget.bytes += value.length;
  } else if (Array.isArray(value)) {
    if (value.length > 100_000) fail(`${path} is over the local limit.`, 'too_large');
    value.forEach((item, index) => walkJson(item, `${path}[${index}]`, budget, limit));
  } else if (typeof value === 'object') {
    plainObject(value, `${path} has a value that cannot be saved.`);
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 5_000) fail(`${path} is over the local limit.`, 'too_large');
    for (const [key, child] of entries) {
      if (child === undefined) continue;
      if (key === '__proto__' || key === 'constructor' || key === 'prototype')
        fail(`${path} contains a forbidden key.`);
      budget.bytes += key.length;
      walkJson(child, `${path}.${key}`, budget, limit);
    }
  } else fail(`${path} has a value that cannot be saved.`);
  if (budget.bytes > limit) fail(`${path} is over the local limit.`, 'too_large');
}

function requireId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) fail(`${label} has an invalid id.`);
  return value;
}

function requireString(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || value.length > max) fail(`${label} is not valid.`);
  return value;
}

function requireFinite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} is not valid.`);
  return value;
}

function optionalBoolean(value: unknown, label: string): void {
  if (value !== undefined && typeof value !== 'boolean') fail(`${label} is not valid.`);
}

function stringIds(value: unknown, label: string): void {
  if (value === undefined) return;
  if (
    !Array.isArray(value) ||
    value.length > 10_000 ||
    value.some((item) => typeof item !== 'string' || !ID_PATTERN.test(item))
  ) {
    fail(`${label} is not valid.`);
  }
}

/** An image id is the SHA-256 of its bytes, in lowercase hex. */
export const IMAGE_ID_PATTERN = /^[0-9a-f]{64}$/;

export function isImageMimeType(value: unknown): value is string {
  return typeof value === 'string' && IMAGE_TYPES.has(value);
}

/**
 * Stored media is a reference: a Cozy catalog id, or `imageId` for bytes a v3 session kept. The
 * view (`previewUrl`, `thumbnail`) is derived and dropped here; bytes (`data`) are never stored.
 */
function validateStoredMedia(value: unknown): Record<string, unknown> {
  const media = { ...plainObject(value, 'The session image is malformed.') };
  delete media.previewUrl;
  delete media.thumbnail;
  delete media.storageUrl;
  if (media.data !== undefined)
    fail("The image goes into Cozy's library first; the session stores its id.");
  const mimeType = requireString(media.mimeType, 'The image type', 100);
  requireString(media.name, 'The image name', 500);
  if (media.type !== 'IMAGE') fail('El tipo de medio is not valid.');
  if (!IMAGE_TYPES.has(mimeType)) fail('The image type is not valid.');
  // A session image is a Cozy catalog id. `imageId` (bytes kept in `images`) exists only
  // for sessions migrated from v3 without a catalog id.
  if (media.catalogImageId !== undefined) requireId(media.catalogImageId, 'The Cozy catalog image');
  if (
    media.imageId !== undefined &&
    (typeof media.imageId !== 'string' || !IMAGE_ID_PATTERN.test(media.imageId))
  )
    fail('The session image has no valid id.');
  if (media.catalogImageId === undefined && media.imageId === undefined)
    fail('The session image has no valid id.');
  for (const key of ['width', 'height'] as const) {
    if (media[key] !== undefined && (!Number.isInteger(media[key]) || Number(media[key]) < 1))
      fail('The image size is not valid.');
  }
  return media;
}

/** One session row. Returns a copy with the stored media reference. */
export function validateSession(value: unknown): Record<string, unknown> {
  const session = { ...plainObject(value, 'A session is malformed.') };
  requireId(session.id, 'The session');
  requireString(session.name, 'The session name', 500);
  requireFinite(session.timestamp, 'The session date');
  requireFinite(session.createdAt, 'The session date');
  requireFinite(session.updatedAt, 'The session date');
  requireFinite(session.version, 'The session version');
  if (typeof session.mode !== 'string' || !SESSION_MODES.has(session.mode))
    fail('The session mode is not valid.');
  if (!Array.isArray(session.results) || !Array.isArray(session.batches))
    fail('The session is malformed.');
  if (typeof session.isAnalyzed !== 'boolean') fail('The session analysis state is not valid.');
  if (session.technicalAnalysis !== null && typeof session.technicalAnalysis !== 'string') {
    fail('The session technical report is not valid.');
  }
  optionalBoolean(session.isDeleted, 'The session state');
  optionalBoolean(session.isLocalOnly, 'The session state');
  // The agent and the image provider chosen in this session.
  if (session.analysisProviderId !== undefined)
    requireString(session.analysisProviderId, 'The session agent', 100);
  if (session.imageProviderId !== undefined)
    requireString(session.imageProviderId, 'The session provider', 100);
  if (session.media !== undefined) session.media = validateStoredMedia(session.media);
  const resultIds = new Set<string>();
  for (const result of session.results as unknown[]) {
    const record = plainObject(result, 'A session result is malformed.');
    if (record.id !== undefined) {
      const resultId = requireId(record.id, 'El resultado');
      if (resultIds.has(resultId)) fail('The session contains duplicate results.');
      resultIds.add(resultId);
    }
  }
  if (session.elements !== undefined) {
    if (!Array.isArray(session.elements)) fail('The session pieces are not valid.');
    const elementIds = new Set<string>();
    for (const element of session.elements) {
      const record = plainObject(element, 'A session piece is malformed.');
      const elementId = requireId(record.id, 'La pieza');
      if (elementIds.has(elementId)) fail('The session contains duplicate pieces.');
      elementIds.add(elementId);
      if (!Array.isArray(record.generations)) fail('The piece receipts are not valid.');
    }
  }
  measureJson(session, MAX_RECORD_BYTES, 'The session');
  return structuredClone(session) as Record<string, unknown>;
}

/** The project document: metadata only. Its sessions are rows of their own (`validateSession`). */
export function validateWorkspaceMeta(value: unknown): Record<string, unknown> {
  const workspace = plainObject(value, 'The project is malformed.');
  requireId(workspace.id, 'The project');
  requireString(workspace.name, 'The project name', 500);
  requireString(workspace.description, 'The project description', 8_000);
  requireString(workspace.color, 'The project color', 32);
  requireFinite(workspace.createdAt, 'The project date');
  requireFinite(workspace.updatedAt, 'The project date');
  requireFinite(workspace.version, 'The project version');
  if (!Number.isInteger(workspace.version) || Number(workspace.version) < 0)
    fail('The project version is not valid.');
  optionalBoolean(workspace.isDirty, 'The project state');
  optionalBoolean(workspace.isDeleted, 'The project state');
  optionalBoolean(workspace.inbox, 'The project tray');
  if (workspace.syncedAt !== undefined) requireFinite(workspace.syncedAt, 'The project date');
  stringIds(workspace.deletedSessionIds, 'Las sesiones eliminadas');
  if (workspace.sessions !== undefined && !Array.isArray(workspace.sessions))
    fail('The project has no session list.');
  const { sessions: _sessions, revivedSessionIds: _revived, ...meta } = workspace;
  measureJson(meta, MAX_META_BYTES, 'The project');
  return structuredClone(meta) as Record<string, unknown>;
}

/** A whole project with its sessions, as backups and the trash keep it. */
export function validateWorkspace(value: unknown): Record<string, unknown> {
  const meta = validateWorkspaceMeta(value);
  const sessions = (value as { sessions?: unknown }).sessions;
  if (!Array.isArray(sessions)) fail('The project has no session list.');
  const ids = new Set<string>();
  const validated = sessions.map((item) => {
    const session = validateSession(item);
    if (ids.has(String(session.id))) fail('The project contains duplicate sessions.');
    ids.add(String(session.id));
    return session;
  });
  return { ...meta, sessions: validated };
}

export function validateTrash(value: unknown): Record<string, unknown> {
  const item = plainObject(value, 'The trash item is malformed.');
  requireId(item.id, 'La papelera');
  if (item.type !== 'WORKSPACE' && item.type !== 'SESSION') {
    fail('The trash type is not valid.');
  }
  requireFinite(item.deletedAt, 'The trash date');
  if (item.data === undefined) fail('The trash does not contain the deleted item.');
  for (const key of ['parentId', 'originId', 'workspaceId'] as const) {
    if (item[key] !== undefined) requireId(item[key], 'La papelera');
  }
  measureJson(item, MAX_RECORD_BYTES, 'La papelera');
  return structuredClone(item) as Record<string, unknown>;
}

function assertNoSecrets(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY.test(key) && typeof child === 'string' && child.length > 0) {
      fail('Preferences cannot store keys or tokens.');
    }
    if (child && typeof child === 'object') assertNoSecrets(child);
  }
}

export function validatePreferences(value: unknown): Record<string, unknown> {
  const preferences = { ...plainObject(value, 'The preferences are malformed.') };
  for (const key of RETIRED_PREFERENCE_KEYS) delete preferences[key];
  assertNoSecrets(preferences);
  if (isRetiredAnalysisProviderId(preferences.analysisProviderId)) {
    preferences.analysisProviderId = DEFAULT_ANALYSIS_PROVIDER_ID;
  }
  if (
    preferences.analysisProviderId !== undefined &&
    (!parseAnalysisProviderId(preferences.analysisProviderId) ||
      isChatOnlyProvider(preferences.analysisProviderId))
  ) {
    fail('The saved analysis client is not valid.');
  }
  if (
    preferences.chatProviderId !== undefined &&
    (!parseAnalysisProviderId(preferences.chatProviderId) ||
      preferences.chatProviderId === 'manual')
  ) {
    fail('The saved chat agent is not valid.');
  }
  if (
    preferences.ollamaModel !== undefined &&
    (typeof preferences.ollamaModel !== 'string' ||
      !OLLAMA_MODEL_NAME.test(preferences.ollamaModel))
  ) {
    fail('The saved Ollama model is not valid.');
  }
  // `null` is the account default; a patch needs a value to clear an earlier choice.
  if (preferences.claudeModel != null && !isClaudeCodeModel(preferences.claudeModel)) {
    fail('The saved Claude Code model is not valid.');
  }
  if (preferences.claudeEffort != null && !isClaudeCodeEffort(preferences.claudeEffort)) {
    fail('The saved Claude Code effort is not valid.');
  }
  if (preferences.claudeChatModel != null && !isClaudeCodeModel(preferences.claudeChatModel)) {
    fail('The saved Claude Code chat model is not valid.');
  }
  if (preferences.claudeChatEffort != null && !isClaudeCodeEffort(preferences.claudeChatEffort)) {
    fail('The saved Claude Code chat effort is not valid.');
  }
  if (preferences.cozyProviderId !== undefined) {
    const providerId = requireString(preferences.cozyProviderId, 'The Cozy provider', 100);
    if (providerId === 'google' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(providerId)) {
      fail('The Cozy provider is not valid.');
    }
  }
  optionalBoolean(preferences.enableHighFidelity, 'Las preferencias');
  measureJson(preferences, MAX_PREFERENCE_BYTES, 'Las preferencias');
  return structuredClone(preferences) as Record<string, unknown>;
}

export function parseLegacyBackup(
  json: string,
  maxRecordBytes = MAX_RECORD_BYTES,
): LegacyBackupDocument {
  let data: { workspaces?: unknown; trash?: unknown };
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    data = parsed as { workspaces?: unknown; trash?: unknown };
  } catch {
    fail('The backup format is not valid.');
  }
  const workspaces = data.workspaces ?? [];
  const trash = data.trash ?? [];
  if (!Array.isArray(workspaces) || !Array.isArray(trash)) fail('The backup format is not valid.');
  for (const items of [workspaces, trash]) {
    const ids = new Set<string>();
    for (const item of items) {
      if (!item || typeof item !== 'object' || Array.isArray(item))
        fail('The backup format is not valid.');
      const id = (item as { id?: unknown }).id;
      if (typeof id !== 'string' || !id || ids.has(id)) fail('The backup format is not valid.');
      ids.add(id);
      if (JSON.stringify(item).length > maxRecordBytes)
        fail('The backup is over the local limit.', 'too_large');
    }
  }
  return { workspaces, trash };
}

export function isLegacyBackupShape(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return record.schemaVersion === undefined && ('workspaces' in record || 'trash' in record);
}
