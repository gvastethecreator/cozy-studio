import { isMonsterCloudConfigured, MONSTER_CONFIG } from './config';
import { MonsterResponse, MonsterFetchOptions } from './types';
import { logger } from '../logger';

/**
 * monsterFetch: Cliente endurecido con política de minimización de cabeceras.
 * Diseñado para maximizar la compatibilidad CORS en entornos de Sandbox.
 */
export async function monsterFetch<T = any>(
  path: string,
  options: MonsterFetchOptions = {},
): Promise<MonsterResponse<T>> {
  const { method = 'GET', body, query, headers, context = 'Cloud Ops' } = options;
  if (!isMonsterCloudConfigured()) {
    return {
      ok: false,
      status: 0,
      error: {
        message: 'Monster Cloud desactivado: falta un broker de credenciales del lado servidor.',
        endpoint: path,
      },
      requestId: `disabled_${Date.now()}`,
    };
  }

  const startTime = performance.now();
  const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const base = MONSTER_CONFIG.baseUrl.endsWith('/')
    ? MONSTER_CONFIG.baseUrl
    : `${MONSTER_CONFIG.baseUrl}/`;
  const relativePath = path.startsWith('/') ? path.slice(1) : path;
  const url = new URL(relativePath, base);

  // Parámetros URL esenciales
  url.searchParams.append('projectId', MONSTER_CONFIG.projectId || 'default');

  if (query) {
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && k !== 'projectId' && k !== 'apiKey') {
        url.searchParams.append(k, String(v));
      }
    });
  }

  // Cabeceras Estándar
  const requestHeaders: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${MONSTER_CONFIG.apiKey}`,
    ...headers,
  };

  if (body && method !== 'GET' && method !== 'DELETE') {
    requestHeaders['Content-Type'] = 'application/json';
  }

  const recordTelemetry = (
    status: number,
    statusText: string,
    resData: any,
    resHeaders: Record<string, string>,
    error?: string,
  ) => {
    const duration = Math.round(performance.now() - startTime);
    if (MONSTER_CONFIG.debug) {
      logger.info(`[Monster] ${method} ${path} → ${status} (${duration}ms)`);
    }

    // Un 404 de documento representa un estado de datos del sistema.
    // Usamos el logger con nivel info/warn si es 404 para evitar la traza de error ruidosa.
    logger.network(method, url.toString(), status, duration, {
      req: body,
      res: resData,
      statusText,
      reqHeaders: requestHeaders,
      resHeaders,
      queryParams: Object.fromEntries(url.searchParams),
      context,
      error,
    });
  };

  let attempt = 0;
  const maxAttempts = MONSTER_CONFIG.retries || 3;
  // Increase base retry delay to mitigate rapid-fire rate limiting
  const retryDelay = MONSTER_CONFIG.retryDelay || 2000;

  while (attempt < maxAttempts) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), MONSTER_CONFIG.timeout || 30000);

    try {
      const response = await fetch(url.toString(), {
        method,
        headers: requestHeaders,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
        mode: 'cors',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });

      clearTimeout(timeoutId);

      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((v, k) => {
        responseHeaders[k] = v;
      });

      let data: any;
      try {
        const contentType = response.headers.get('content-type');
        data = contentType?.includes('application/json')
          ? await response.json()
          : await response.text();
      } catch {
        data = { error: 'Parse Failure', status: response.status };
      }

      if (response.ok) {
        recordTelemetry(response.status, response.statusText, data, responseHeaders);
        return {
          ok: true,
          status: response.status,
          data,
          requestId: responseHeaders['x-request-id'] || requestId,
        };
      }

      // Reintento en errores temporales de servidor (5xx) o Rate Limits (429)
      if ((response.status >= 500 || response.status === 429) && attempt < maxAttempts - 1) {
        attempt++;

        // If 429, we apply a much steeper backoff to respect the server
        const backoffMultiplier = response.status === 429 ? 4 : 2;
        const waitTime = Math.pow(backoffMultiplier, attempt) * retryDelay;

        logger.warn(
          `[Monster] HTTP ${response.status}. Retrying in ${waitTime}ms (Attempt ${attempt}/${maxAttempts})`,
        );
        await new Promise((resolve) => setTimeout(resolve, waitTime));
        continue;
      }

      const errorMsg =
        typeof data === 'string' ? data : data?.message || data?.error || `HTTP ${response.status}`;
      recordTelemetry(response.status, response.statusText, data, responseHeaders, errorMsg);

      return {
        ok: false,
        status: response.status,
        error: {
          message: errorMsg,
          endpoint: url.pathname,
          details: data,
          status: response.status,
        },
        requestId: requestId,
      };
    } catch (err: any) {
      clearTimeout(timeoutId);
      const isNetworkError = err instanceof TypeError || err.name === 'TypeError';

      if (isNetworkError && attempt === 0) {
        attempt++;
        continue;
      }

      if (attempt < maxAttempts - 1) {
        attempt++;
        await new Promise((resolve) => setTimeout(resolve, Math.pow(2, attempt) * retryDelay));
        continue;
      }

      const errorMsg =
        err.name === 'AbortError'
          ? 'Timeout'
          : isNetworkError
            ? 'Network Error'
            : err.message || 'Fetch Failure';
      recordTelemetry(0, 'Network Error', null, {}, errorMsg);
      return {
        ok: false,
        status: 0,
        error: { message: errorMsg, endpoint: url.pathname },
        requestId,
      };
    }
  }

  return {
    ok: false,
    status: 500,
    error: { message: 'Operación fallida tras reintentos', endpoint: url.pathname },
    requestId,
  };
}
