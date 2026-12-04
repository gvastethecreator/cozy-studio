import {
  visualTransportIsAutomatic,
  type VisualAnalysisRequest,
} from '../domain/analysis/contracts';
import { requestPromptWizard } from '../../../services/studio-api/promptWizard';
import { StudioApiError } from '../../../services/studio-api/http';

let connection: string | undefined;
let connectionAttempt = 0;

export function hasVisualConnection(): boolean {
  return Boolean(connection);
}
export function disconnectVisualClient(): void {
  connection = undefined;
  connectionAttempt += 1;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('vpa-local-disconnected'));
}

async function readResponse(
  response: Response,
  maxBytes = 4 * 1024 * 1024,
): Promise<Record<string, unknown>> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('El servicio local devolvió una respuesta vacía.');
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maxBytes) throw new Error('La respuesta excede el límite del servicio local.');
      text += decoder.decode(part.value, { stream: true });
    }
    text += decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  let body: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    body = value as Record<string, unknown>;
  } catch {
    throw new Error('El servicio local no devolvió un informe JSON válido.');
  }
  if (!response.ok) {
    const message =
      typeof body.message === 'string' && body.message.length <= 500
        ? body.message
        : 'No se pudo completar la solicitud al servicio local.';
    throw new StudioApiError(message, {
      status: response.status,
      code: typeof body.code === 'string' ? body.code : undefined,
    });
  }
  return body;
}

async function call(
  path: string,
  body?: unknown,
  token?: string,
  signal?: AbortSignal,
  maxBytes = 4 * 1024 * 1024,
) {
  const timeout = AbortSignal.timeout(
    path.endsWith('/analyze') ? 195_000 : path.startsWith('/v1/library') ? 60_000 : 25_000,
  );
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  combined.throwIfAborted();
  try {
    const response = await requestPromptWizard(path, { body, token, signal: combined });
    if (response.status === 401 && token && connection === token) disconnectVisualClient();
    return await readResponse(response, maxBytes);
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Análisis cancelado.', 'AbortError');
    if (timeout.aborted)
      throw new Error('El servicio local agotó el tiempo de espera. La solicitud no se reintentó.');
    if (error instanceof TypeError) {
      throw new Error('Cozy Studio no responde. Comprueba que esté abierto y vuelve a intentar.');
    }
    throw error;
  }
}

export async function visualJson(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  maxBytes = 4 * 1024 * 1024,
): Promise<Record<string, unknown>> {
  const session = connection;
  if (!session) throw new Error('Vincula el servicio local desde Configuración → Clientes.');
  return call(path, body, session, signal, maxBytes);
}

export async function connectVisualClient(signal?: AbortSignal): Promise<void> {
  const attempt = ++connectionAttempt;
  const result = await call('/v1/session', {}, undefined, signal);
  if (attempt !== connectionAttempt)
    throw new DOMException('Se reemplazó la conexión.', 'AbortError');
  if (
    result.schemaVersion !== 1 ||
    result.tokenType !== 'Bearer' ||
    typeof result.token !== 'string' ||
    !/^[A-Za-z0-9_-]{43,256}$/.test(result.token)
  ) {
    throw new Error('El servicio devolvió una vinculación inválida.');
  }
  connection = result.token;
}

export async function inspectVisualClients(
  signal?: AbortSignal,
): Promise<Record<string, unknown>[]> {
  const session = connection;
  if (!session) throw new Error('Vincula el servicio local desde Configuración → Clientes.');
  const result = await call('/v1/visual/providers', undefined, session, signal);
  if (
    result.schemaVersion !== 1 ||
    !Array.isArray(result.providers) ||
    result.providers.length > 20 ||
    result.providers.some((item) => !item || typeof item !== 'object' || Array.isArray(item))
  ) {
    throw new Error('La lista de clientes no es válida.');
  }
  return result.providers as Record<string, unknown>[];
}

export async function executeVisualAnalysis(
  request: VisualAnalysisRequest,
  signal?: AbortSignal,
): Promise<unknown> {
  if (!visualTransportIsAutomatic(request.providerId)) {
    throw new Error(
      'Este cliente usa el paquete de intercambio: expórtalo, adjunta la imagen en tu cliente e importa su informe JSON.',
    );
  }
  const session = connection;
  if (!session)
    throw new Error('Vincula el servicio local en Configuración → Clientes antes de analizar.');
  const result = await call('/v1/visual/analyze', request, session, signal);
  signal?.throwIfAborted();
  if (result.schemaVersion !== 1 || result.providerId !== request.providerId || !result.report) {
    throw new Error('El informe pertenece a un contrato o cliente distinto.');
  }
  return result.report;
}
