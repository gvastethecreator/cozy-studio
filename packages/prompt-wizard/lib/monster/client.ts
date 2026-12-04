import { monsterFetch } from './http';
import { MonsterResponse } from './types';

/**
 * Monster Cloud Proto API Client (SDK) - STEP 2/10 (Updated for Step 8)
 * Encapsula la lógica de los endpoints Proto siguiendo las reglas de integración.
 */

// --- SISTEMA Y DIAGNÓSTICOS ---

/** Obtiene información básica del proyecto y configuración global. */
export async function projectInfoGet(force?: boolean): Promise<MonsterResponse> {
  const query: Record<string, string> = {};
  if (force !== undefined) query.force = String(force);
  return monsterFetch('/api/proto/project-info', { method: 'GET', query, context: 'System Info' });
}

/** Verifica la salud de los servicios conectados (firestore, storage). */
export async function healthGet(
  params: { checks?: string; verbose?: boolean } = {},
): Promise<MonsterResponse> {
  const query: Record<string, string> = {};
  if (params.checks) query.checks = params.checks;
  if (params.verbose !== undefined) query.verbose = String(params.verbose);
  return monsterFetch('/api/proto/health', { method: 'GET', query, context: 'Diagnostic Health' });
}

/** Obtiene estadísticas de uso, almacenamiento y colecciones. */
export async function statsGet(params: { include?: string } = {}): Promise<MonsterResponse> {
  const query: Record<string, string> = {};
  if (params.include) query.include = params.include;
  return monsterFetch('/api/proto/stats', { method: 'GET', query, context: 'Usage Stats' });
}

// --- EVENTOS ---

/** Lista eventos de auditoría o errores registrados en la nube. */
export async function eventsList(
  params: { type?: string; limit?: number } = {},
): Promise<MonsterResponse> {
  const query: Record<string, string> = {};
  if (params.type) query.type = params.type;
  if (params.limit) query.limit = String(params.limit);
  return monsterFetch('/api/proto/events', { method: 'GET', query, context: 'Events Fetch' });
}

/** Registra un evento personalizado en el log remoto. */
export async function eventCreate(payload: { type: string; data: any }): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/event', {
    method: 'POST',
    body: payload,
    context: 'Event Logging',
  });
}

// --- DATOS (FIRESTORE INTERFACE) ---

/** Crea o actualiza un documento en una colección específica. */
export async function dataUpsert(payload: {
  collection: string;
  docId?: string;
  data: any;
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/data', { method: 'POST', body: payload, context: 'Data Upsert' });
}

/** Recupera documentos o un documento único mediante filtros. */
export async function dataGet(params: {
  collection: string;
  docId?: string;
  where?: string;
  orderBy?: string;
  orderDir?: 'asc' | 'desc';
  limit?: number;
  startAfter?: string;
}): Promise<MonsterResponse> {
  const query: Record<string, string> = { collection: params.collection };
  if (params.docId) query.docId = params.docId;
  if (params.where) query.where = params.where;
  if (params.orderBy) query.orderBy = params.orderBy;
  if (params.orderDir) query.orderDir = params.orderDir;
  if (params.limit) query.limit = String(params.limit);
  if (params.startAfter) query.startAfter = params.startAfter;

  return monsterFetch('/api/proto/data', { method: 'GET', query, context: 'Data Query' });
}

/** Elimina permanentemente un documento del servidor. */
export async function dataDelete(payload: {
  collection: string;
  docId: string;
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/data', {
    method: 'DELETE',
    body: payload,
    context: 'Data Removal',
  });
}

/** Ejecuta múltiples operaciones de datos en un solo lote. */
export async function dataBatch(payload: { operations: any[] }): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/data-batch', {
    method: 'POST',
    body: payload,
    context: 'Data Batch',
  });
}

/**
 * Realiza una búsqueda de texto en las colecciones especificadas.
 * Step 8: Cambiado a endpoint /api/proto/search
 */
export async function dataSearch(params: {
  query: string;
  collections: string[];
  fields: string[];
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/search', {
    method: 'POST',
    body: params,
    context: 'Advanced Search',
  });
}

/**
 * Realiza una búsqueda semántica (vectorial) en una colección.
 * Step 8: Endpoint /api/proto/semantic-search
 */
export async function semanticSearch(params: {
  query: string;
  collection: string;
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/semantic-search', {
    method: 'POST',
    body: params,
    context: 'Neural Discovery',
  });
}

/** Exporta una muestra de documentos de una colección. */
export async function dataExport(params: {
  collection: string;
  limit?: number;
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/data-export', {
    method: 'POST',
    body: params,
    context: 'Data Export',
  });
}

/** Lista las colecciones disponibles en el proyecto. */
export async function collectionsList(
  params: { includeCounts?: boolean; includeStats?: boolean } = {},
): Promise<MonsterResponse> {
  const query: Record<string, string> = {};
  if (params.includeCounts !== undefined) query.includeCounts = String(params.includeCounts);
  if (params.includeStats !== undefined) query.includeStats = String(params.includeStats);
  return monsterFetch('/api/proto/collections', { method: 'GET', query, context: 'Discovery Hub' });
}

// --- ALMACENAMIENTO E IMÁGENES ---

/** Sube una imagen en formato Base64 (Límite 4.5MB). */
export async function imageUpload(payload: {
  imageBase64: string;
  filename: string;
  folder?: string;
  makePublic?: boolean;
  convertToWebp?: boolean;
  webpQuality?: number;
  metadata?: any;
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/image', {
    method: 'POST',
    body: payload,
    context: 'Direct Image Upload',
  });
}

/** Obtiene metadatos de una imagen. */
export async function imageGet(params: {
  filename: string;
  folder: string;
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/image', {
    method: 'GET',
    query: params,
    context: 'Image Metadata',
  });
}

/** Actualiza metadatos o acceso de una imagen. */
export async function imagePatch(payload: {
  filename: string;
  folder: string;
  makePublic?: boolean;
  metadata?: any;
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/image', {
    method: 'PATCH',
    body: payload,
    context: 'Image Patch',
  });
}

/** Solicita una URL firmada de escritura para archivos pesados. */
export async function signedUrlWrite(payload: {
  filename: string;
  folder: string;
  contentType: string;
  expiresInSec?: number;
  method?: 'PUT' | 'POST';
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/signed-url', {
    method: 'POST',
    body: payload,
    context: 'Signed URL Request',
  });
}

/** Finaliza el proceso de subida mediante URL firmada, generando el enlace público. */
export async function signedUrlFinalize(payload: {
  filename: string;
  folder: string;
  makePublic?: boolean;
  metadata?: any;
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/signed-url-finalize', {
    method: 'POST',
    body: payload,
    context: 'Upload Finalize',
  });
}

/** Obtiene una URL firmada de lectura para activos privados. */
export async function signedUrlRead(params: {
  filename: string;
  folder: string;
  expiresInSec?: number;
}): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/signed-url-read', {
    method: 'POST',
    body: params,
    context: 'Private Link Request',
  });
}

/** Ejecuta una rutina de limpieza de archivos huérfanos. */
export async function storageCleanup(params: { dryRun?: boolean }): Promise<MonsterResponse> {
  return monsterFetch('/api/proto/storage-cleanup', {
    method: 'POST',
    body: params,
    context: 'Storage Cleanup',
  });
}
