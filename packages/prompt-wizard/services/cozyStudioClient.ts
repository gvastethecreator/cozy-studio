import {
  COZY_ASSET_MAX_BYTES,
  acceptCozyCatalogBytes,
  type CozyAssetCopy,
  type CozyAssetIndexEntry,
} from '../domain/integrations/cozyAssets';
import {
  COZY_BATCH_STATUSES,
  COZY_DEFAULT_BASE_URL,
  COZY_JOB_STATUSES,
  CozyContractError,
  cozyEnum,
  cozyId,
  cozyRecord,
  cozyString,
  normalizeCozyBaseUrl,
  parseCozyGenerateRequest,
  serializeCozyGenerateRequest,
  type CozyBatch,
  type CozyCatalogImage,
  type CozyCatalogPage,
  type CozyErrorCode,
  type CozyGenerateRequest,
  type CozyImportedReference,
  type CozyJob,
  type CozyMcpAccess,
  type CozyProvider,
  type CozyStatus,
} from '../domain/integrations/cozy';
import { decodeImageBytes, imageDigest } from '../domain/analysis/exchange';

export class CozyStudioClientError extends Error {
  constructor(
    readonly code: CozyErrorCode,
    message: string,
    readonly httpStatus?: number,
    readonly mcpAccess?: CozyMcpAccess,
  ) {
    super(message);
    this.name = 'CozyStudioClientError';
  }
}

interface CozyStudioClientOptions {
  baseUrl?: string;
  fetchImplementation?: typeof fetch;
  timeoutMs?: number;
  maxResponseBytes?: number;
}

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new CozyContractError();
  return value;
}

function integer(value: unknown, min: number, max: number): number {
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) {
    throw new CozyContractError();
  }
  return Number(value);
}

function parseJob(value: unknown): CozyJob {
  const input = cozyRecord(value);
  return {
    id: cozyId(input.id),
    status: cozyEnum(input.status, COZY_JOB_STATUSES),
    ...(input.batchId == null ? {} : { batchId: cozyId(input.batchId) }),
    ...(input.providerId == null ? {} : { providerId: cozyId(input.providerId, 100) }),
  };
}

function parseBatch(value: unknown, expectedId: string): CozyBatch {
  const input = cozyRecord(value);
  const id = cozyId(input.id);
  const workspaceId = cozyId(input.workspaceId);
  const requestedCount = integer(input.requestedCount, 1, 16);
  if (id !== expectedId || !Array.isArray(input.jobs) || input.jobs.length !== requestedCount) {
    throw new CozyContractError();
  }
  const jobs = input.jobs.map(parseJob);
  if (
    new Set(jobs.map((job) => job.id)).size !== jobs.length ||
    jobs.some((job) => job.batchId !== id)
  ) {
    throw new CozyContractError();
  }
  return {
    id,
    workspaceId,
    status: cozyEnum(input.status, COZY_BATCH_STATUSES),
    requestedCount,
    jobs,
  };
}

/** No provider secrets, login, arbitrary HTTP endpoint, polling loop or automatic fallback. */
export class CozyStudioClient {
  readonly baseUrl: string;
  private readonly fetchImplementation: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly requestsById = new Map<string, string>();

  constructor(options: CozyStudioClientOptions = {}) {
    try {
      this.baseUrl = normalizeCozyBaseUrl(options.baseUrl ?? COZY_DEFAULT_BASE_URL);
    } catch {
      throw new CozyStudioClientError(
        'invalid_url',
        'Usá una URL local como http://127.0.0.1:17223.',
      );
    }
    this.fetchImplementation = options.fetchImplementation ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxResponseBytes = options.maxResponseBytes ?? 4 * 1024 * 1024;
    if (
      !Number.isFinite(this.timeoutMs) ||
      this.timeoutMs <= 0 ||
      !Number.isInteger(this.maxResponseBytes) ||
      this.maxResponseBytes <= 0
    )
      throw new CozyStudioClientError('invalid_request', 'Los límites del cliente no son válidos.');
  }

  async status(signal?: AbortSignal): Promise<CozyStatus> {
    const payload = await this.call('studio_status', {}, signal);
    return this.responseContract(() => {
      const input = cozyRecord(payload);
      return {
        ok: boolean(cozyRecord(input.health).ok),
        mcpAccess: cozyEnum(input.mcpAccess, ['off', 'read', 'organize', 'write']),
      };
    });
  }

  async providers(signal?: AbortSignal): Promise<readonly CozyProvider[]> {
    const payload = await this.call('studio_providers', {}, signal);
    return this.responseContract(() => {
      const input = cozyRecord(payload);
      if (!Array.isArray(input.providers) || input.providers.length > 100)
        throw new CozyContractError();
      const providers = input.providers.map((value) => {
        const provider = cozyRecord(value);
        return {
          providerId: cozyId(provider.providerId, 100),
          label: cozyString(provider.label, 200),
          hasAdapter: boolean(provider.hasAdapter),
          canExecute: boolean(provider.canExecute),
        };
      });
      if (new Set(providers.map((provider) => provider.providerId)).size !== providers.length) {
        throw new CozyContractError();
      }
      // Google image generation stays out of Prompt Wizard. Every other id Cozy reports is selectable.
      return providers.filter((provider) => provider.providerId !== 'google');
    });
  }

  async importReference(
    image: { mimeType: string; base64: string },
    signal?: AbortSignal,
  ): Promise<CozyImportedReference> {
    let byteLength: number;
    let sha256: string;
    try {
      cozyEnum(image.mimeType, ['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
      byteLength = decodeImageBytes(image.base64).byteLength;
      if (byteLength > COZY_ASSET_MAX_BYTES) throw new CozyContractError();
      sha256 = await imageDigest(image.base64);
    } catch {
      throw new CozyStudioClientError(
        'invalid_request',
        'La referencia debe ser una imagen válida de hasta 8 MiB.',
      );
    }
    signal?.throwIfAborted();
    // Content identity makes an interrupted import recoverable without another receipt.
    const requestId = `reference-${sha256}`;
    const payload = await this.call(
      'studio_import_reference',
      {
        requestId,
        name: `Referencia ${sha256.slice(0, 12)}`,
        mimeType: image.mimeType,
        base64: image.base64,
        sha256,
      },
      signal,
    );
    return this.responseContract(() => {
      const value = cozyRecord(payload);
      if (
        value.requestId !== requestId ||
        value.sha256 !== sha256 ||
        value.mimeType !== image.mimeType ||
        value.byteLength !== byteLength
      )
        throw new CozyContractError();
      return Object.freeze({
        requestId,
        sha256,
        mimeType: image.mimeType,
        byteLength,
        catalogImageId: cozyId(value.catalogImageId),
      });
    });
  }

  async generate(request: CozyGenerateRequest, signal?: AbortSignal): Promise<CozyBatch> {
    let captured: CozyGenerateRequest;
    let body: string;
    try {
      captured = parseCozyGenerateRequest(request);
      body = serializeCozyGenerateRequest(captured);
    } catch {
      throw new CozyStudioClientError(
        'invalid_request',
        'La solicitud de imagen no cumple el contrato de Cozy.',
      );
    }
    if (captured.providerId === 'google') {
      throw new CozyStudioClientError(
        'invalid_request',
        'Este proveedor ya no está habilitado en Prompt Wizard.',
      );
    }
    const previous = this.requestsById.get(captured.requestId);
    if (previous !== undefined && previous !== body) {
      throw new CozyStudioClientError(
        'conflict',
        'Este identificador ya corresponde a otra solicitud. Actualizá su estado.',
      );
    }
    this.requestsById.set(captured.requestId, body);
    const payload = await this.request(body, signal);
    return this.responseContract(() => {
      const batch = parseBatch(payload, captured.requestId);
      if (
        batch.requestedCount !== captured.count ||
        batch.jobs.some((job) => job.providerId !== captured.providerId)
      )
        throw new CozyContractError();
      return batch;
    });
  }

  async batch(batchId: string, signal?: AbortSignal): Promise<CozyBatch> {
    this.inputId(batchId);
    const payload = await this.call('studio_batch', { batchId }, signal);
    return this.responseContract(() => parseBatch(payload, batchId));
  }

  async job(jobId: string, signal?: AbortSignal): Promise<CozyJob> {
    this.inputId(jobId);
    const payload = await this.call('studio_job', { jobId }, signal);
    return this.responseContract(() => {
      const job = parseJob(payload);
      if (job.id !== jobId) throw new CozyContractError();
      return job;
    });
  }

  async cancel(jobId: string, signal?: AbortSignal): Promise<CozyJob> {
    this.inputId(jobId);
    const payload = await this.call('studio_cancel', { jobId }, signal);
    return this.responseContract(() => {
      const job = parseJob(payload);
      if (job.id !== jobId) throw new CozyContractError();
      return job;
    });
  }

  async catalog(
    query: {
      workspaceId: string;
      batchId?: string;
      jobId?: string;
      limit?: number;
      offset?: number;
    },
    signal?: AbortSignal,
  ): Promise<CozyCatalogPage> {
    if (!query.workspaceId || (!query.batchId && !query.jobId)) {
      throw new CozyStudioClientError(
        'invalid_request',
        'Consultá el catálogo de un workspace de Cozy por una solicitud o trabajo concreto.',
      );
    }
    this.inputId(query.workspaceId);
    if (query.batchId) this.inputId(query.batchId);
    if (query.jobId) this.inputId(query.jobId);
    const limit = query.limit ?? 100;
    const offset = query.offset ?? 0;
    try {
      integer(limit, 1, 100);
      integer(offset, 0, Number.MAX_SAFE_INTEGER);
    } catch {
      throw new CozyStudioClientError('invalid_request', 'La página de resultados no es válida.');
    }
    const payload = await this.call(
      'studio_catalog',
      {
        workspace_id: query.workspaceId,
        ...(query.batchId ? { batch_id: query.batchId } : {}),
        ...(query.jobId ? { job_id: query.jobId } : {}),
        limit,
        offset,
      },
      signal,
    );
    return this.responseContract(() => {
      const input = cozyRecord(payload);
      if (!Array.isArray(input.images) || input.images.length > limit)
        throw new CozyContractError();
      const images: CozyCatalogImage[] = input.images.map((value) => {
        const image = cozyRecord(value);
        const batchId = image.batchId == null ? null : cozyId(image.batchId);
        const jobId = image.jobId == null ? null : cozyId(image.jobId);
        if (
          (query.batchId && batchId !== query.batchId) ||
          (query.jobId && jobId !== query.jobId)
        ) {
          throw new CozyContractError();
        }
        if (image.isDeleted === true || image.sourceExists === false) throw new CozyContractError();
        return {
          id: cozyId(image.id),
          publicUrl: this.assetUrl(image.publicUrl),
          thumbnailUrl: image.thumbnailUrl == null ? null : this.assetUrl(image.thumbnailUrl),
          batchId,
          jobId,
        };
      });
      if (new Set(images.map((image) => image.id)).size !== images.length)
        throw new CozyContractError();
      return {
        images,
        total: integer(input.total, images.length, Number.MAX_SAFE_INTEGER),
        hasMore: boolean(input.hasMore),
      };
    });
  }

  async copyCatalogImage(
    image: CozyCatalogImage,
    requestId: string,
    existing: readonly CozyAssetIndexEntry[] = [],
    options: { copiedAt?: string; quotaBytes?: number; signal?: AbortSignal } = {},
  ): Promise<CozyAssetCopy> {
    let url: string;
    try {
      url = this.assetUrl(image.publicUrl);
      cozyId(image.id);
    } catch {
      throw new CozyStudioClientError(
        'invalid_request',
        'La imagen no pertenece al catálogo local de Cozy.',
      );
    }
    const response = await this.fetchAsset(url, options.signal);
    const mimeType =
      response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
    const bytes = await this.readBytes(response, COZY_ASSET_MAX_BYTES);
    try {
      return await acceptCozyCatalogBytes({
        catalogImageId: image.id,
        requestId,
        bytes,
        mimeType,
        copiedAt: options.copiedAt ?? new Date().toISOString(),
        existing,
        ...(options.quotaBytes === undefined ? {} : { quotaBytes: options.quotaBytes }),
      });
    } catch (error) {
      if (error instanceof CozyContractError && error.message.includes('cuota')) {
        throw new CozyStudioClientError('payload_too_large', error.message);
      }
      throw new CozyStudioClientError(
        'invalid_request',
        'No se pudo conservar la imagen del catálogo de Cozy.',
      );
    }
  }

  private assetUrl(value: unknown): string {
    const url = new URL(cozyString(value, 4096), this.baseUrl);
    if (
      url.origin !== this.baseUrl ||
      url.username ||
      url.password ||
      url.hash ||
      !url.pathname.startsWith('/library/')
    )
      throw new CozyContractError();
    return url.href;
  }

  private inputId(value: string) {
    try {
      cozyId(value);
    } catch {
      throw new CozyStudioClientError('invalid_request', 'El identificador de Cozy no es válido.');
    }
  }

  private responseContract<T>(parse: () => T): T {
    try {
      return parse();
    } catch {
      throw new CozyStudioClientError(
        'invalid_response',
        'Cozy devolvió una respuesta incompatible. Conservá la solicitud y actualizá su estado.',
      );
    }
  }

  private call(name: string, args: object, signal?: AbortSignal) {
    return this.request(JSON.stringify({ name, arguments: args }), signal);
  }

  private async request(body: string, externalSignal?: AbortSignal): Promise<unknown> {
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    if (externalSignal?.aborted) abort();
    else externalSignal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    try {
      controller.signal.throwIfAborted();
      const response = await this.fetchImplementation(`${this.baseUrl}/api/mcp/call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
      controller.signal.throwIfAborted();
      if (response.redirected || (response.status >= 300 && response.status < 400)) {
        throw new CozyStudioClientError(
          'invalid_response',
          'El gateway de Cozy no puede redirigir solicitudes.',
        );
      }
      if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        if (!response.ok) throw this.remoteError(response.status);
        throw new CozyStudioClientError(
          'invalid_response',
          'No se encontró un gateway de Cozy compatible en esta dirección.',
        );
      }
      const payload = await this.readJson(response, controller.signal);
      controller.signal.throwIfAborted();
      const record = this.responseContract(() => cozyRecord(payload));
      if (!response.ok || record.isError === true || record.error != null) {
        throw this.remoteError(response.status, record);
      }
      return payload;
    } catch (error) {
      if (controller.signal.aborted) {
        throw new CozyStudioClientError(
          timedOut ? 'timeout' : 'cancelled',
          timedOut
            ? 'Cozy no respondió a tiempo. La solicitud se conserva; actualizá o reintentá la misma solicitud.'
            : 'Se interrumpió la consulta. Si se estaba enviando una imagen, la solicitud puede haber sido aceptada.',
        );
      }
      if (error instanceof CozyStudioClientError) throw error;
      throw new CozyStudioClientError(
        'unavailable',
        'No se pudo conectar con Cozy Studio. Abrilo en este equipo y revisá la dirección local.',
      );
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', abort);
    }
  }

  private remoteError(status: number, input?: Record<string, unknown>): CozyStudioClientError {
    const access = ['off', 'read', 'organize', 'write'].includes(String(input?.access))
      ? (input?.access as CozyMcpAccess)
      : undefined;
    if (status === 403 || access === 'off' || access === 'read' || access === 'organize') {
      return new CozyStudioClientError(
        'access_denied',
        'Cozy rechazó el acceso. Revisá Agent access (MCP) en sus ajustes.',
        status,
        access,
      );
    }
    if (status === 409)
      return new CozyStudioClientError(
        'conflict',
        'Cozy conserva otra solicitud con ese identificador o el trabajo requiere revisión. Actualizá su estado en Cozy.',
        status,
      );
    if (status === 404)
      return new CozyStudioClientError(
        'not_found',
        'Cozy no encontró la solicitud o el gateway. Revisá la instalación y la dirección.',
        status,
      );
    if (status === 400)
      return new CozyStudioClientError(
        'invalid_request',
        'Cozy no aceptó la solicitud. Revisá la prompt, las opciones y el proveedor en Cozy.',
        status,
      );
    // Do not expose or persist arbitrary server error bodies, which may contain provider details.
    return new CozyStudioClientError(
      'http_error',
      `Cozy devolvió un error${status >= 400 ? ` HTTP ${status}` : ''}. Revisá su estado antes de volver a generar.`,
      status,
    );
  }

  private async fetchAsset(url: string, externalSignal?: AbortSignal): Promise<Response> {
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    if (externalSignal?.aborted) abort();
    else externalSignal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    try {
      controller.signal.throwIfAborted();
      const response = await this.fetchImplementation(url, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
      controller.signal.throwIfAborted();
      if (!response.ok || response.redirected) throw this.remoteError(response.status);
      return response;
    } catch (error) {
      if (controller.signal.aborted) {
        throw new CozyStudioClientError(
          timedOut ? 'timeout' : 'cancelled',
          timedOut
            ? 'Cozy no respondió a tiempo. La solicitud se conserva; actualizá o reintentá la misma solicitud.'
            : 'Se interrumpió la copia de la imagen.',
        );
      }
      if (error instanceof CozyStudioClientError) throw error;
      throw new CozyStudioClientError(
        'unavailable',
        'No se pudo leer la imagen del catálogo local de Cozy.',
      );
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', abort);
    }
  }

  private async readBytes(response: Response, limit: number): Promise<Uint8Array> {
    const size = response.headers.get('content-length');
    if (size !== null && (!/^\d+$/.test(size) || Number(size) > limit)) {
      void response.body?.cancel().catch(() => undefined);
      throw new CozyStudioClientError(
        'payload_too_large',
        'La imagen de Cozy supera el límite admitido.',
      );
    }
    const reader = response.body?.getReader();
    if (!reader)
      throw new CozyStudioClientError('invalid_response', 'Cozy devolvió una imagen vacía.');
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > limit) {
          void reader.cancel().catch(() => undefined);
          throw new CozyStudioClientError(
            'payload_too_large',
            'La imagen de Cozy supera el límite admitido.',
          );
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (total < 1)
      throw new CozyStudioClientError('invalid_response', 'Cozy devolvió una imagen vacía.');
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }

  private async readJson(response: Response, signal: AbortSignal): Promise<unknown> {
    const size = response.headers.get('content-length');
    if (size !== null && (!/^\d+$/.test(size) || Number(size) > this.maxResponseBytes)) {
      void response.body?.cancel().catch(() => undefined);
      throw new CozyStudioClientError(
        'payload_too_large',
        'La respuesta de Cozy supera el límite admitido.',
      );
    }
    const reader = response.body?.getReader();
    if (!reader)
      throw new CozyStudioClientError('invalid_response', 'Cozy devolvió una respuesta vacía.');
    const cancel = () => {
      void reader.cancel().catch(() => undefined);
    };
    signal.addEventListener('abort', cancel, { once: true });
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        signal.throwIfAborted();
        if (done) break;
        total += value.byteLength;
        if (total > this.maxResponseBytes) {
          cancel();
          throw new CozyStudioClientError(
            'payload_too_large',
            'La respuesta de Cozy supera el límite admitido.',
          );
        }
        chunks.push(value);
      }
    } finally {
      signal.removeEventListener('abort', cancel);
      reader.releaseLock();
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      throw new CozyStudioClientError('invalid_response', 'Cozy devolvió JSON inválido.');
    }
  }
}
