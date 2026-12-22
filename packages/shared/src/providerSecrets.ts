import { serverText, type ServerMessageCode, type ServerText } from './serverMessages';

/**
 * Public status of the Provider Secrets Studio can save (ADR 0017). No field holds a secret
 * value: `hint` is the masked form.
 */

/** Where a provider's secret comes from: an environment variable, the OS store or the file. */
export type ProviderSecretSource = 'env' | 'os_store' | 'file';

/** The one slot a built-in provider's API key uses. */
export const PROVIDER_API_KEY_SLOT = 'api_key';

export interface ProviderSecretStatus {
  providerId: string;
  slot: string;
  /** For provider extensions, quote this opaque policy identifier in If-Match on every write. */
  approvalId?: string;
  /** Additional gateway address, stored separately from the token. */
  address?: ProviderSecretStatus;
  /** An inactive or superseded policy. Its receipt allows removal only. */
  retired?: boolean;
  /** Also show Remove after a write that could not be verified. */
  receipt?: true;
  /** Field label, such as "API key". */
  label: string;
  configured: boolean;
  source: ProviderSecretSource | null;
  /** The environment variable the key comes from when `source` is `env`. */
  envName: string | null;
  /** Environment variables that override a saved key, in priority order. */
  envNames: readonly string[];
  hint: string | null;
}

export interface ProviderSecretStatusResponse {
  secrets: ProviderSecretStatus[];
}

/** Longest key Studio accepts. */
export const MAX_PROVIDER_SECRET_LENGTH = 4096;

/** Why a typed key cannot be saved, or null when it can. */
export function validateProviderSecretInput(raw: string): string | null {
  const problem = providerSecretInputProblem(raw);
  return problem ? problem[0] : null;
}

/** The same problem as a text the client can show in the UI language. */
export function providerSecretInputText(raw: string): ServerText | undefined {
  const problem = providerSecretInputProblem(raw);
  return problem ? serverText(problem[1]) : undefined;
}

function providerSecretInputProblem(raw: string): [string, ServerMessageCode] | null {
  const value = raw.trim();
  if (!value) return ['Enter a key.', 'secret.empty'];
  if (value.length > MAX_PROVIDER_SECRET_LENGTH) return ['This key is too long.', 'secret.tooLong'];
  const spaces: [string, ServerMessageCode] = [
    'A key has no spaces or line breaks.',
    'secret.spaces',
  ];
  if (/\s/.test(value)) return spaces;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return spaces;
  }
  return null;
}
