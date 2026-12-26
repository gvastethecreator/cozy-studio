import { neonOrigin } from '../../../../../packages/shared/src/providers/neon';
import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';
import { resolveProviderSecret, type ProviderSecretStore } from '../secretStore';

export const tokenNames = ['NEON_AI_GATEWAY_TOKEN'];
export const addressNames = ['NEON_AI_GATEWAY_BASE_URL'];
type Env = Record<string, string | undefined>;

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
  credits: 'Ask an admin to top up credits in Neon Billing to at least $2.',
  daily: 'You reached the daily Neon spend limit, so wait for the reset or request an increase.',
  rate: 'Neon rate limit reached. Wait a minute and retry.',
  large: 'Image too large. Reduce the input or output size.',
  size: 'Neon refused this image size. Choose another size or ratio, such as 1K square.',
  editRefused: 'Neon refused this edit. Try a different image or a model that supports the edit.',
  options: 'Check the model, size, ratio and input. Masks are not supported.',
  failed: 'Neon did not return a usable response. Check the branch address and service status.',
  edit: 'To edit, add an image and choose Banana 3, Banana 2.1, Flash 3.1, Pro 3 or GPT Image 2.',
  country:
    'Even with credits, try adding a card with your billing country in Neon Billing → Payment info without changing plans.',
  plan: 'Ask an admin to add a card and buy Neon credits or check plan eligibility.',
  verify:
    'Neon is verifying your account after your first credit purchase, so try again in a few minutes.',
  restricted: 'Contact Neon Support to review the restriction on this account.',
  unavailable:
    'This model is unavailable for your account, so choose another or contact Neon Support.',
  absent: 'No compatible image models were listed, so check the branch in Neon Connect.',
  unknown: 'Model locked ({reason}), check access in Neon or contact support.',
  host: 'Enable an OpenAI model with image generation in Neon.',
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

const refusesSize = (text: string) =>
  /invalid size|pixel budget|invalid value: '\d+x\d+'/i.test(text);

// Never forward upstream text, headers or recovery URLs into job diagnostics.
export function neonIssue(status: number | 'stream', body: string, editing = false): NeonIssue {
  if (status === 401) return 'expired';
  if ((status === 400 || status === 422 || status === 'stream') && refusesSize(body)) return 'size';
  if (status === 413 || /too large|content length|exceeds?.*bytes/i.test(body)) return 'large';
  if (/billing_country_required/i.test(body)) return 'country';
  if (/paid_plan_required|payment card|current plan/i.test(body)) return 'plan';
  if (/credit/i.test(body)) return 'credits';
  if (status === 429) return /daily|per day|spend limit/i.test(body) ? 'daily' : 'rate';
  if (status === 403 && /branch/i.test(body)) return 'branch';
  if (
    status === 404 ||
    /model.*(not enabled|unavailable|disabled|not available|not found)/i.test(body)
  )
    return 'model';
  if (status === 403) return 'scope';
  if (
    status === 'stream' &&
    editing &&
    /\b(edit(?:s|ing)?|input image|image input|action)\b/i.test(body)
  )
    return 'editRefused';
  if (status === 400 || status === 422) return editing ? 'editRefused' : 'options';
  return 'failed';
}
