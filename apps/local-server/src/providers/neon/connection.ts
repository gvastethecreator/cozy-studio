import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';
import { neonModels } from '../../../../../packages/shared/src/providers/neon';
import { resolveProviderSecret, type ProviderSecretStore } from '../secretStore';

export const tokenNames = ['NEON_AI_GATEWAY_TOKEN'];
export const addressNames = ['NEON_AI_GATEWAY_BASE_URL'];
type Env = Record<string, string | undefined>;

export function neonOrigin(raw?: string) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password || raw.includes('\\')) return null;
    if (
      ['localhost', '[::1]', '127.0.0.1'].includes(url.hostname) &&
      ['http:', 'https:'].includes(url.protocol)
    )
      return url.origin;
    if (
      url.protocol !== 'https:' ||
      url.port ||
      !/^br-[a-z0-9-]+-api\.ai\.(?:[a-z0-9-]+\.)+neon\.tech$/.test(url.hostname)
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}
export function neonAddress(env: Env, store?: ProviderSecretStore) {
  return neonOrigin(resolveProviderSecret('neon', 'base_url', addressNames, env, store)?.value);
}
export const issues = {
  key: 'Add a Neon token in Settings.',
  address: 'Enter the HTTPS gateway address from Neon Connect.',
  expired: 'Invalid or expired Neon token. Replace it in Settings.',
  scope: 'Create a Neon token with ai_gateway:invoke.',
  branch: 'Use a token for this Neon branch or its parent.',
  model: 'Choose an image model enabled for this Neon branch.',
  credits: 'Ask an admin to add credits in Neon Billing. Minimum balance is $2.',
  daily: 'Daily Neon spending limit reached. Wait for the reset or request an increase.',
  rate: 'Neon rate limit reached. Wait a minute and retry.',
  large: 'Image too large. Reduce the input or output size.',
  options: 'Check the model, size, ratio and input. Masks are not supported.',
  failed: 'Neon did not return a usable response. Check the branch address and service status.',
  ok: 'Connected. Image models are available.',
};
export type NeonIssue = keyof typeof issues;
export function neonError(issue: NeonIssue) {
  return withServerText(new Error(issues[issue]), serverText(`neon.${issue}`));
}
export class NeonConnectionError extends Error {
  constructor(readonly issue: 'key' | 'address') {
    super(issues[issue]);
    withServerText(this, serverText(`neon.${issue}`));
  }
}
export function neonConnection(env: Env, store?: ProviderSecretStore) {
  const origin = neonAddress(env, store);
  const token = resolveProviderSecret('neon', 'api_key', tokenNames, env, store)?.value;
  if (!token) throw new NeonConnectionError('key');
  if (!origin) throw new NeonConnectionError('address');
  return {
    origin,
    headers: { Authorization: `Bearer ${token}` },
    echoesToken: (text?: string | null) => !!text && token.length >= 8 && text.includes(token),
  };
}

// Never forward upstream text, headers or recovery URLs into job diagnostics.
export function neonIssue(status: number, body: string): NeonIssue {
  if (status === 401) return 'expired';
  if (status === 413 || /too large|content length|exceeds?.*bytes/i.test(body)) return 'large';
  if (/credit|paid_plan_required|payment card|current plan/i.test(body)) return 'credits';
  if (status === 429) return /daily|per day|spend limit/i.test(body) ? 'daily' : 'rate';
  if (status === 403 && /branch/i.test(body)) return 'branch';
  if (
    status === 404 ||
    /model.*(not enabled|unavailable|disabled|not available|not found)/i.test(body)
  )
    return 'model';
  if (status === 403) return 'scope';
  if (status === 400 || status === 422) return 'options';
  return 'failed';
}
export async function checkNeonConnection(
  env: Env,
  store: ProviderSecretStore,
): Promise<NeonIssue> {
  try {
    const { origin, headers } = neonConnection(env, store);
    const response = await fetch(origin + '/v1/models', {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return neonIssue(response.status, await response.text());
    const { data } = (await response.json()) as {
      data?: { id: string; enabled: boolean; unavailable_reason?: string }[];
    };
    if (!Array.isArray(data)) return 'failed';
    const imageModels = data.filter(
      (entry) =>
        entry.id === 'gpt-6-luna' ||
        neonModels.some((model) => model.id === entry.id && model.id !== 'gpt-image-2'),
    );
    if (imageModels.some((entry) => entry.enabled === true)) return 'ok';
    return imageModels.some((entry) =>
      ['credits_required', 'paid_plan_required'].includes(entry.unavailable_reason ?? ''),
    )
      ? 'credits'
      : 'model';
  } catch (error) {
    return error instanceof NeonConnectionError ? error.issue : 'failed';
  }
}
