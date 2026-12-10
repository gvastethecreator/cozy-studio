import type {
  BuiltInGenerationProvider,
  GenerationProviderId,
} from '../../../../packages/shared/src/generationContracts';
import type { ProviderAdapter } from './adapter';
import { antigravityProviderAdapter } from './antigravity';
import { chatgptProviderAdapter } from './chatgpt';
import { codexProviderAdapter } from './codex';
import { comfyProviderAdapter } from './comfy';
import { dryRunProviderAdapter } from './dryRun';
import { falProviderAdapter } from './fal';
import { googleProviderAdapter } from './google';
import { grokProviderAdapter } from './grok';
import { openaiProviderAdapter } from './openai';
import { replicateProviderAdapter } from './replicate';

/**
 * Every built-in provider adapter (ADR 0017), keyed like the shared manifest registry.
 * Adding a provider adds its folder here and its manifest to the shared registry.
 */
export const PROVIDER_ADAPTERS = {
  codex: codexProviderAdapter,
  chatgpt: chatgptProviderAdapter,
  grok: grokProviderAdapter,
  google: googleProviderAdapter,
  antigravity: antigravityProviderAdapter,
  fal: falProviderAdapter,
  openai: openaiProviderAdapter,
  replicate: replicateProviderAdapter,
  comfy: comfyProviderAdapter,
  dry_run: dryRunProviderAdapter,
} as const satisfies Record<BuiltInGenerationProvider, ProviderAdapter>;

/** The adapter of a provider, or null for an unknown id such as one from an old record. */
export function getProviderAdapter(
  providerId: GenerationProviderId | null | undefined,
): ProviderAdapter | null {
  return providerId && Object.hasOwn(PROVIDER_ADAPTERS, providerId)
    ? PROVIDER_ADAPTERS[providerId as BuiltInGenerationProvider]
    : null;
}

/** Adapters in `BUILT_IN_GENERATION_PROVIDERS` order. */
export function listProviderAdapters(): ProviderAdapter[] {
  return Object.values(PROVIDER_ADAPTERS);
}
