import {
  DEFAULT_ANALYSIS_PROVIDER_ID,
  OLLAMA_MODEL_NAME,
  parseAnalysisProviderId,
} from '../../domain/analysis/providers';
import {
  COZY_ASSET_MAX_BYTES,
  COZY_ASSET_SOURCE,
  acceptCozyCatalogBytes,
  type CozyAssetIndexEntry,
  type CozyAssetRecord,
} from '../../domain/integrations/cozyAssets';
import { CozyContractError, normalizeCozyBaseUrl } from '../../domain/integrations/cozy';
import { SessionMode } from '../../types/core';
import { LibraryError } from './errors';
import { assertImageEdge, decodeBase64 } from './images';

export const LIBRARY_BACKUP_VERSION = 2;
export const MAX_RECORD_BYTES = 32 * 1024 * 1024;
export const MAX_BACKUP_BYTES = 384 * 1024 * 1024;
export const MAX_LIBRARY_HTTP_BYTES = MAX_BACKUP_BYTES;
const MAX_PREFERENCE_BYTES = 64 * 1024;
const SECRET_KEY =
  /^(api[-_]?key|token|access[-_]?token|refresh[-_]?token|authorization|gemini[-_]?api[-_]?key|password|secret|bearer)$/i;
const ID_PATTERN = /^[^\p{Cc}\\/]{1,200}$/u;
const MIGRATION_ID = /^browser-[a-f0-9]{64}$/;
const SESSION_MODES = new Set<string>(Object.values(SessionMode));
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export interface LegacyBackupDocument {
  workspaces: unknown[];
  trash: unknown[];
}

export interface VersionedBackup {
  schemaVersion: typeof LIBRARY_BACKUP_VERSION;
  exportedAt: string;
  revision: number;
  workspaces: unknown[];
  trash: unknown[];
  preferences: unknown;
  cozyAssets: VersionedAsset[];
}

export interface VersionedAsset {
  sha256: string;
  byteLength: number;
  mimeType: string;
  bytesBase64: string;
  provenance: CozyAssetRecord['provenance'];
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

function validateMedia(value: unknown): void {
  const media = plainObject(value, 'La imagen de la sesión está malformada.');
  const mimeType = requireString(media.mimeType, 'El tipo de la imagen', 100);
  const data = requireString(
    media.data,
    'Los bytes de la imagen',
    Math.ceil(MAX_RECORD_BYTES / 3) * 4,
  );
  requireString(media.name, 'El nombre de la imagen', 500);
  if (media.type !== 'IMAGE' && media.type !== 'VIDEO') fail('El tipo de medio no es válido.');
  if (media.type === 'VIDEO' || mimeType.startsWith('video/')) return;
  if (!IMAGE_TYPES.has(mimeType)) fail('El tipo de imagen no es válido.');
  const bytes = decodeBase64(data);
  assertImageEdge(bytes, mimeType);
}

export function validateWorkspace(value: unknown): Record<string, unknown> {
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
  if (workspace.syncedAt !== undefined) requireFinite(workspace.syncedAt, 'La fecha del proyecto');
  stringIds(workspace.deletedSessionIds, 'Las sesiones eliminadas');
  stringIds(workspace.revivedSessionIds, 'Las sesiones restauradas');
  if (!Array.isArray(workspace.sessions)) fail('El proyecto no contiene una lista de sesiones.');
  const sessionIds = new Set<string>();
  for (const sessionValue of workspace.sessions) {
    const session = plainObject(sessionValue, 'Una sesión está malformada.');
    const id = requireId(session.id, 'La sesión');
    if (sessionIds.has(id)) fail('El proyecto contiene sesiones duplicadas.');
    sessionIds.add(id);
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
    if (session.media !== undefined) validateMedia(session.media);
    const resultIds = new Set<string>();
    for (const result of session.results) {
      const record = plainObject(result, 'Un resultado de la sesión está malformado.');
      if (record.id !== undefined) {
        const resultId = requireId(record.id, 'El resultado');
        if (resultIds.has(resultId)) fail('La sesión contiene resultados duplicados.');
        resultIds.add(resultId);
      }
    }
  }
  measureJson(workspace, MAX_RECORD_BYTES, 'El proyecto');
  return JSON.parse(JSON.stringify(workspace)) as Record<string, unknown>;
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
  assertNoSecrets(preferences);
  if (preferences.analysisProviderId === 'gemini') {
    preferences.analysisProviderId = DEFAULT_ANALYSIS_PROVIDER_ID;
  }
  delete preferences.defaultAnalysisModel;
  delete preferences.defaultImageModel;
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
  if (preferences.visualBaseUrl !== undefined) {
    const url = requireString(preferences.visualBaseUrl, 'La dirección del servicio', 200);
    if (url && !/^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(url)) {
      fail('La dirección del servicio debe ser local.');
    }
  }
  if (preferences.cozyBaseUrl !== undefined) {
    const url = requireString(preferences.cozyBaseUrl, 'La dirección de Cozy', 200);
    try {
      preferences.cozyBaseUrl = normalizeCozyBaseUrl(url);
    } catch {
      fail('La dirección de Cozy debe ser local.');
    }
  }
  if (preferences.cozyProviderId !== undefined) {
    const providerId = requireString(preferences.cozyProviderId, 'El proveedor de Cozy', 100);
    if (providerId === 'google' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(providerId)) {
      fail('El proveedor de Cozy no es válido.');
    }
  }
  if (preferences.defaultThemeIndex !== undefined) {
    const theme = requireFinite(preferences.defaultThemeIndex, 'El tema');
    if (!Number.isInteger(theme) || theme < 0 || theme > 99) fail('El tema no es válido.');
  }
  for (const key of ['enableHighFidelity', 'reduceMotion', 'enableAntiSlop'] as const) {
    optionalBoolean(preferences[key], 'Las preferencias');
  }
  if (preferences.credits !== undefined) requireFinite(preferences.credits, 'Los créditos');
  if (preferences.cloudConfig !== undefined) {
    const cloud = plainObject(preferences.cloudConfig, 'La configuración de nube está malformada.');
    optionalBoolean(cloud.isEnabled, 'La nube');
    optionalBoolean(cloud.autoSync, 'La nube');
    if (cloud.apiBaseUrl !== undefined)
      requireString(cloud.apiBaseUrl, 'La dirección de nube', 500);
    if (cloud.syncInterval !== undefined) requireFinite(cloud.syncInterval, 'El intervalo de nube');
    if (cloud.apiKey !== undefined && cloud.apiKey !== '')
      fail('Las preferencias no pueden guardar claves ni tokens.');
  }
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

export function migrationIdOrThrow(value: unknown): string {
  if (typeof value !== 'string' || !MIGRATION_ID.test(value))
    fail('El identificador de migración no es válido.');
  return value;
}

export async function validateAssetPayload(
  value: unknown,
  existing: readonly CozyAssetIndexEntry[],
): Promise<CozyAssetRecord> {
  const input = plainObject(value, 'La copia de Cozy está malformada.');
  const provenance = plainObject(input.provenance, 'La procedencia de Cozy está malformada.');
  const bytes = decodeBase64(
    requireString(input.bytesBase64, 'La copia de Cozy', Math.ceil(COZY_ASSET_MAX_BYTES / 3) * 4),
    COZY_ASSET_MAX_BYTES,
    1,
  );
  try {
    const accepted = await acceptCozyCatalogBytes({
      catalogImageId: requireString(provenance.catalogImageId, 'La imagen de Cozy', 200),
      requestId: requireString(provenance.requestId, 'La solicitud de Cozy', 128),
      bytes: new Uint8Array(bytes),
      mimeType: requireString(input.mimeType, 'El tipo de imagen', 80),
      copiedAt: requireString(provenance.copiedAt, 'La fecha de copia', 80),
      existing,
    });
    if (provenance.source !== COZY_ASSET_SOURCE || provenance.sha256 !== accepted.record.sha256) {
      fail('La procedencia de Cozy no coincide con los bytes.');
    }
    if (
      input.sha256 !== accepted.record.sha256 ||
      input.byteLength !== accepted.record.byteLength
    ) {
      fail('La copia de Cozy no coincide con su digest.');
    }
    return accepted.record;
  } catch (error) {
    if (error instanceof LibraryError) throw error;
    if (error instanceof CozyContractError) {
      fail(
        error.message.includes('cuota') ? error.message : 'La copia de Cozy no es válida.',
        error.message.includes('cuota') ? 'too_large' : 'invalid',
      );
    }
    fail('La copia de Cozy no es válida.');
  }
}

export function isLegacyBackupShape(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    record.schemaVersion === undefined &&
    ('workspaces' in record || 'trash' in record) &&
    !('cozyAssets' in record)
  );
}
