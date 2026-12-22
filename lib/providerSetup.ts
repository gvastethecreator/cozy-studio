import { neonOrigin } from '../packages/shared/src/providers/neon';
import { MAX_PROVIDER_SECRET_LENGTH } from '../packages/shared/src/providerSecrets';
import type { TranslationKey } from './i18n';

export function parseGatewayPaste(raw: string) {
  if (raw.length > MAX_PROVIDER_SECRET_LENGTH * 3) return null;
  const result: { api_key?: string; base_url?: string } = {};
  for (const line of raw.trim().split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match =
      /^\s*(?:export\s+)?(?:(NEON_AI_GATEWAY_TOKEN|NEON_AI_GATEWAY_BASE_URL)\s*=\s*)?(['"]?)([^\s'"]+)\2\s*$/.exec(
        line,
      );
    if (!match) return null;
    const [, name, , value] = match;
    if (value.length > MAX_PROVIDER_SECRET_LENGTH) return null;
    if (/^nt_live_[a-zA-Z0-9_-]+$/.test(value)) {
      if (result.api_key || name === 'NEON_AI_GATEWAY_BASE_URL') return null;
      result.api_key = value;
    } else {
      const origin =
        /^https?:\/\//i.test(value) && !value.includes('nt_live_') && neonOrigin(value);
      if (!origin || result.base_url || name === 'NEON_AI_GATEWAY_TOKEN') return null;
      result.base_url = origin;
    }
  }
  return result.api_key || result.base_url ? result : null;
}

type Step = {
  label: TranslationKey;
  href?: string;
  needs: 'project' | 'address' | 'key' | 'country' | 'check' | 'paste';
};
type Guide = {
  name: string;
  steps: Step[];
  prompt: TranslationKey;
  docs: string;
  /** How its key looks, as the empty field shows it. */
  example?: string;
  parse?: typeof parseGatewayPaste;
  connected?: string;
  /** What Studio answers while no key is saved; it says nothing once there is one. */
  noKey?: string;
  requiresCard?: string;
  replaceKey?: string[];

  fix?: (code: string) => string;
};
function apiGuide(
  name: string,
  label: TranslationKey,
  href: string,
  docs: string,
  example: string,
): Guide {
  return {
    name,
    docs,
    example,
    prompt: 'setup.agentKey',
    steps: [
      { label, href, needs: 'key' },
      { label: 'setup.pasteKey', needs: 'paste' },
    ],
  };
}
const consoleUrl = 'https://console.neon.tech';
const gateway = 'https://neon.com/docs/ai-gateway/';
const credentials = gateway + 'authentication#creating-a-credential';
const billing = 'https://neon.com/docs/ai-gateway/prepaid-credits';
export const providerGuides: Partial<Record<string, Guide>> = {
  neon: {
    name: 'Neon AI Gateway',
    docs: 'https://neon.com/prompts/agent-setup.md',
    parse: parseGatewayPaste,
    connected: 'neon.ok',
    noKey: 'neon.key',
    requiresCard: 'neon.country',
    replaceKey: ['neon.scope', 'neon.expired', 'neon.branch'],
    prompt: 'setup.agentGateway',
    steps: [
      { label: 'setup.project', href: consoleUrl, needs: 'project' },
      { label: 'setup.address', href: gateway + 'get-started', needs: 'address' },
      { label: 'setup.token', href: credentials, needs: 'key' },
      { label: 'setup.card', href: billing, needs: 'country' },
      { label: 'setup.check', needs: 'check' },
    ],
    fix: (code) =>
      ['neon.country', 'neon.plan', 'neon.credits', 'neon.daily'].includes(code)
        ? billing
        : ['neon.expired', 'neon.scope', 'neon.branch', 'neon.key'].includes(code)
          ? credentials
          : code === 'neon.address'
            ? gateway + 'get-started'
            : gateway + 'troubleshooting',
  },
  google: apiGuide(
    'Google',
    'setup.google',
    'https://aistudio.google.com/apikey',
    'https://ai.google.dev/gemini-api/docs/api-key',
    'AIza…',
  ),
  openai: apiGuide(
    'OpenAI',
    'setup.openai',
    'https://platform.openai.com/api-keys',
    'https://developers.openai.com/api/docs/quickstart',
    'sk-…',
  ),
  fal: apiGuide(
    'fal',
    'setup.fal',
    'https://fal.ai/dashboard/keys',
    'https://fal.ai/docs/documentation/setting-up/authentication',
    'id:secret',
  ),
  replicate: apiGuide(
    'Replicate',
    'setup.replicate',
    'https://replicate.com/account/api-tokens',
    'https://replicate.com/docs/topics/security/api-tokens',
    'r8_…',
  ),
};
