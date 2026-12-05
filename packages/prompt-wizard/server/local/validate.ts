import {
  DEFAULT_ANALYSIS_PROVIDER_ID,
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
export const LIBRARY_BACKUP_VERSION = 4;
export const READABLE_BACKUP_VERSIONS: readonly number[] = [2, 3, 4];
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
}

function fail(message: string, code: LibraryError['code'] = 'invalid'): never {
  throw new LibraryError(code, message);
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
    fail(`${label} no se puede guardar.`);
  }
  if (!encoded || encoded.length > limit) fail(`${label} supera el límite local.`, 'too_large');
  walkJson(value, label, { bytes: 0 }, limit);
  return encoded;
}

function walkJson(value: unknown, path: string, budget: { bytes: number }, limit: number): void {
  if (value === null || typeof value === 'boolean') {
    budget.bytes += 4;
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(`${path} no es un número finito.`);
    budget.bytes += 8;
  } else if (typeof value === 'string') {
    if (value.includes('\0')) fail(`${path} contiene un carácter no permitido.`);
    budget.bytes += value.length;
  } else if (Array.isArray(value)) {
    if (value.length > 100_000) fail(`${path} supera el límite local.`, 'too_large');
    value.forEach((item, index) => walkJson(item, `${path}[${index}]`, budget, limit));
  } else if (typeof value === 'object') {
    plainObject(value, `${path} tiene un valor que no se puede guardar.`);
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 5_000) fail(`${path} supera el límite local.`, 'too_large');
    for (const [key, child] of entries) {
      if (child === undefined) continue;
      if (key === '__proto__' || key === 'constructor' || key === 'prototype')
        fail(`${path} contiene una clave no permitida.`);
      budget.bytes += key.length;
      walkJson(child, `${path}.${key}`, budget, limit);
    }
  } else fail(`${path} tiene un valor que no se puede guardar.`);
  if (budget.bytes > limit) fail(`${path} supera el límite local.`, 'too_large');
}

function requireId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !ID_PATTERN.test(value))
    fail(`${label} tiene un identificador inválido.`);
  return value;
}

function requireString(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string' || value.length > max) fail(`${label} no es válido.`);
  return value;
}

function requireFinite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} no es válido.`);
  return value;
}

function optionalBoolean(value: unknown, label: string): void {
  if (value !== undefined && typeof value !== 'boolean') fail(`${label} no es válido.`);
}

function stringIds(value: unknown, label: string): void {
  if (value === undefined) return;
  if (
    !Array.isArray(value) ||
    value.length > 10_000 ||
    value.some((item) => typeof item !== 'string' || !ID_PATTERN.test(item))
  ) {
    fail(`${label} no es válido.`);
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
  const media = { ...plainObject(value, 'La imagen de la sesión está malformada.') };
  delete media.previewUrl;
  delete media.thumbnail;
  delete media.storageUrl;
  if (media.data !== undefined)
    fail('La imagen entra antes en la biblioteca de Cozy; la sesión guarda su id.');
  const mimeType = requireString(media.mimeType, 'El tipo de la imagen', 100);
  requireString(media.name, 'El nombre de la imagen', 500);
  if (media.type !== 'IMAGE') fail('El tipo de medio no es válido.');
  if (!IMAGE_TYPES.has(mimeType)) fail('El tipo de imagen no es válido.');
  // A session image is a Cozy catalog id. `imageId` (bytes kept in `images`) exists only
  // for sessions migrated from v3 without a catalog id.
  if (media.catalogImageId !== undefined)
    requireId(media.catalogImageId, 'La imagen del catálogo de Cozy');
  if (
    media.imageId !== undefined &&
    (typeof media.imageId !== 'string' || !IMAGE_ID_PATTERN.test(media.imageId))
  )
    fail('La imagen de la sesión no tiene un id válido.');
  if (media.catalogImageId === undefined && media.imageId === undefined)
    fail('La imagen de la sesión no tiene un id válido.');
  for (const key of ['width', 'height'] as const) {
    if (media[key] !== undefined && (!Number.isInteger(media[key]) || Number(media[key]) < 1))
      fail('El tamaño de la imagen no es válido.');
  }
  return media;
}

/** One session row. Returns a copy with the stored media reference. */
export function validateSession(value: unknown): Record<string, unknown> {
  const session = { ...plainObject(value, 'Una sesión está malformada.') };
  requireId(session.id, 'La sesión');
  requireString(session.name, 'El nombre de la sesión', 500);
  requireFinite(session.timestamp, 'La fecha de la sesión');
  requireFinite(session.createdAt, 'La fecha de la sesión');
  requireFinite(session.updatedAt, 'La fecha de la sesión');
  requireFinite(session.version, 'La versión de la sesión');
  if (typeof session.mode !== 'string' || !SESSION_MODES.has(session.mode))
    fail('El modo de la sesión no es válido.');
  if (!Array.isArray(session.results) || !Array.isArray(session.batches))
    fail('La sesión está malformada.');
  if (typeof session.isAnalyzed !== 'boolean')
    fail('El estado de análisis de la sesión no es válido.');
  if (session.technicalAnalysis !== null && typeof session.technicalAnalysis !== 'string') {
    fail('El informe técnico de la sesión no es válido.');
  }
  optionalBoolean(session.isDeleted, 'El estado de la sesión');
  optionalBoolean(session.isLocalOnly, 'El estado de la sesión');
  // The agent and the image provider chosen in this session.
  if (session.analysisProviderId !== undefined)
    requireString(session.analysisProviderId, 'El agente de la sesión', 100);
  if (session.imageProviderId !== undefined)
    requireString(session.imageProviderId, 'El proveedor de la sesión', 100);
  if (session.media !== undefined) session.media = validateStoredMedia(session.media);
  const resultIds = new Set<string>();
  for (const result of session.results as unknown[]) {
    const record = plainObject(result, 'Un resultado de la sesión está malformado.');
    if (record.id !== undefined) {
      const resultId = requireId(record.id, 'El resultado');
      if (resultIds.has(resultId)) fail('La sesión contiene resultados duplicados.');
      resultIds.add(resultId);
    }
  }
  if (session.elements !== undefined) {
    if (!Array.isArray(session.elements)) fail('Las piezas de la sesión no son válidas.');
    const elementIds = new Set<string>();
    for (const element of session.elements) {
      const record = plainObject(element, 'Una pieza de la sesión está malformada.');
      const elementId = requireId(record.id, 'La pieza');
      if (elementIds.has(elementId)) fail('La sesión contiene piezas duplicadas.');
      elementIds.add(elementId);
      if (!Array.isArray(record.generations)) fail('Los recibos de la pieza no son válidos.');
    }
  }
  measureJson(session, MAX_RECORD_BYTES, 'La sesión');
  return JSON.parse(JSON.stringify(session)) as Record<string, unknown>;
}

/** The project document: metadata only. Its sessions are rows of their own (`validateSession`). */
export function validateWorkspaceMeta(value: unknown): Record<string, unknown> {
  const workspace = plainObject(value, 'El proyecto está malformado.');
  requireId(workspace.id, 'El proyecto');
  requireString(workspace.name, 'El nombre del proyecto', 500);
  requireString(workspace.description, 'La descripción del proyecto', 8_000);
  requireString(workspace.color, 'El color del proyecto', 32);
  requireFinite(workspace.createdAt, 'La fecha del proyecto');
  requireFinite(workspace.updatedAt, 'La fecha del proyecto');
  requireFinite(workspace.version, 'La versión del proyecto');
  if (!Number.isInteger(workspace.version) || Number(workspace.version) < 0)
    fail('La versión del proyecto no es válida.');
  optionalBoolean(workspace.isDirty, 'El estado del proyecto');
  optionalBoolean(workspace.isDeleted, 'El estado del proyecto');
  optionalBoolean(workspace.inbox, 'La bandeja del proyecto');
  if (workspace.syncedAt !== undefined) requireFinite(workspace.syncedAt, 'La fecha del proyecto');
  stringIds(workspace.deletedSessionIds, 'Las sesiones eliminadas');
  if (workspace.sessions !== undefined && !Array.isArray(workspace.sessions))
    fail('El proyecto no contiene una lista de sesiones.');
  const { sessions: _sessions, revivedSessionIds: _revived, ...meta } = workspace;
  measureJson(meta, MAX_META_BYTES, 'El proyecto');
  return JSON.parse(JSON.stringify(meta)) as Record<string, unknown>;
}

/** A whole project with its sessions, as backups and the trash keep it. */
export function validateWorkspace(value: unknown): Record<string, unknown> {
  const meta = validateWorkspaceMeta(value);
  const sessions = (value as { sessions?: unknown }).sessions;
  if (!Array.isArray(sessions)) fail('El proyecto no contiene una lista de sesiones.');
  const ids = new Set<string>();
  const validated = sessions.map((item) => {
    const session = validateSession(item);
    if (ids.has(String(session.id))) fail('El proyecto contiene sesiones duplicadas.');
    ids.add(String(session.id));
    return session;
  });
  return { ...meta, sessions: validated };
}

export function validateTrash(value: unknown): Record<string, unknown> {
  const item = plainObject(value, 'El elemento de la papelera está malformado.');
  requireId(item.id, 'La papelera');
  if (item.type !== 'WORKSPACE' && item.type !== 'SESSION' && item.type !== 'ASSET') {
    fail('El tipo de papelera no es válido.');
  }
  requireFinite(item.deletedAt, 'La fecha de la papelera');
  if (item.data === undefined) fail('La papelera no contiene el elemento eliminado.');
  for (const key of ['parentId', 'originId', 'workspaceId'] as const) {
    if (item[key] !== undefined) requireId(item[key], 'La papelera');
  }
  measureJson(item, MAX_RECORD_BYTES, 'La papelera');
  return JSON.parse(JSON.stringify(item)) as Record<string, unknown>;
}

function assertNoSecrets(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY.test(key) && typeof child === 'string' && child.length > 0) {
      fail('Las preferencias no pueden guardar claves ni tokens.');
    }
    if (child && typeof child === 'object') assertNoSecrets(child);
  }
}

export function validatePreferences(value: unknown): Record<string, unknown> {
  const preferences = { ...plainObject(value, 'Las preferencias están malformadas.') };
  for (const key of RETIRED_PREFERENCE_KEYS) delete preferences[key];
  assertNoSecrets(preferences);
  if (isRetiredAnalysisProviderId(preferences.analysisProviderId)) {
    preferences.analysisProviderId = DEFAULT_ANALYSIS_PROVIDER_ID;
  }
  if (
    preferences.analysisProviderId !== undefined &&
    !parseAnalysisProviderId(preferences.analysisProviderId)
  ) {
    fail('El cliente de análisis guardado no es válido.');
  }
  if (
    preferences.ollamaModel !== undefined &&
    (typeof preferences.ollamaModel !== 'string' ||
      !OLLAMA_MODEL_NAME.test(preferences.ollamaModel))
  ) {
    fail('El modelo de Ollama guardado no es válido.');
  }
  // `null` is the account default; a patch needs a value to clear an earlier choice.
  if (preferences.claudeModel != null && !isClaudeCodeModel(preferences.claudeModel)) {
    fail('El modelo de Claude Code guardado no es válido.');
  }
  if (preferences.claudeEffort != null && !isClaudeCodeEffort(preferences.claudeEffort)) {
    fail('El esfuerzo de Claude Code guardado no es válido.');
  }
  if (preferences.cozyProviderId !== undefined) {
    const providerId = requireString(preferences.cozyProviderId, 'El proveedor de Cozy', 100);
    if (providerId === 'google' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(providerId)) {
      fail('El proveedor de Cozy no es válido.');
    }
  }
  optionalBoolean(preferences.enableHighFidelity, 'Las preferencias');
  measureJson(preferences, MAX_PREFERENCE_BYTES, 'Las preferencias');
  return JSON.parse(JSON.stringify(preferences)) as Record<string, unknown>;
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
    fail('Formato de backup inválido.');
  }
  const workspaces = data.workspaces ?? [];
  const trash = data.trash ?? [];
  if (!Array.isArray(workspaces) || !Array.isArray(trash)) fail('Formato de backup inválido.');
  for (const items of [workspaces, trash]) {
    const ids = new Set<string>();
    for (const item of items) {
      if (!item || typeof item !== 'object' || Array.isArray(item))
        fail('Formato de backup inválido.');
      const id = (item as { id?: unknown }).id;
      if (typeof id !== 'string' || !id || ids.has(id)) fail('Formato de backup inválido.');
      ids.add(id);
      if (JSON.stringify(item).length > maxRecordBytes)
        fail('El backup supera el límite local.', 'too_large');
    }
  }
  return { workspaces, trash };
}

export function isLegacyBackupShape(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return record.schemaVersion === undefined && ('workspaces' in record || 'trash' in record);
}
