import { Effect } from 'effect';
import type { CustomProviderDescriptor } from '../../../../../packages/shared/src/customProviders';
import { isRecord, readResponseTextLimited } from '../externalProviderResults';

const TEST_TIMEOUT_MS = 10_000;

export interface CustomProviderConnectionTest {
  ok: boolean;
  message: string;
  code:
    | 'missing_key'
    | 'unauthorized'
    | 'no_model_list'
    | 'http_error'
    | 'connected'
    | 'timeout'
    | 'unreachable';
  status?: number;
  models?: string[];
}

/**
 * A check that spends nothing: `GET {baseUrl}/models` with the provider's key (ADR 0017). It
 * never generates.
 */
export async function testCustomProviderConnection(
  descriptor: CustomProviderDescriptor,
  apiKey: string | null,
  fetchFn: typeof fetch = fetch,
): Promise<CustomProviderConnectionTest> {
  if (descriptor.auth.type !== 'none' && !apiKey)
    return { ok: false, message: 'Add the API key first.', code: 'missing_key' };
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey && descriptor.auth.type === 'bearer') headers.Authorization = `Bearer ${apiKey}`;
  if (apiKey && descriptor.auth.type === 'header') headers[descriptor.auth.headerName] = apiKey;
  try {
    const response = await fetchFn(`${descriptor.baseUrl}/models`, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403)
      return {
        ok: false,
        status: response.status,
        message: 'The server refused the key.',
        code: 'unauthorized',
      };
    if (!response.ok)
      return response.status === 404
        ? {
            ok: true,
            status: 404,
            message: 'The server answers but has no model list. Generation may still work.',
            code: 'no_model_list',
          }
        : {
            ok: false,
            status: response.status,
            message: `The server answered ${response.status}.`,
            code: 'http_error',
          };
    const text = await Effect.runPromise(
      Effect.scoped(readResponseTextLimited(response, 256 * 1024)),
    );
    let models: string[] = [];
    try {
      const json: unknown = JSON.parse(text);
      const data = isRecord(json) && Array.isArray(json.data) ? json.data : [];
      models = data
        .map((entry) => (isRecord(entry) && typeof entry.id === 'string' ? entry.id : null))
        .filter((entry): entry is string => Boolean(entry))
        .slice(0, 50);
    } catch {
      // A server without a JSON model list still answered.
    }
    const missing = models.length
      ? descriptor.models.filter((model) => !models.includes(model))
      : [];
    return {
      ok: true,
      status: response.status,
      models,
      message:
        missing.length > 0
          ? `Connected. The server does not list ${missing.join(', ')}.`
          : 'Connected.',
      code: 'connected',
    };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return {
      ok: false,
      message: timedOut
        ? 'The server did not answer in 10 seconds.'
        : 'Studio could not reach the server.',
      code: timedOut ? 'timeout' : 'unreachable',
    };
  }
}
