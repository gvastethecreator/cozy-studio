import type {
  BuiltInGenerationProvider,
  GenerationProviderId,
} from '../../../../packages/shared/src/generationContracts';
import type { ProviderAdapter } from './adapter';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  isExtensionProviderId,
  setExtensionProviderManifests,
} from '../../../../packages/shared/src/providers/registry';
import { antigravityProviderAdapter } from './antigravity';
import { chatgptProviderAdapter } from './chatgpt';
import { codexProviderAdapter } from './codex';
import { comfyProviderAdapter } from './comfy';
import { createCustomProviderAdapter } from './custom';
import { listCustomProviderRecords } from './custom/customProviderStore';
import { dryRunProviderAdapter } from './dryRun';
import { falProviderAdapter } from './fal';
import { googleProviderAdapter } from './google';
import { grokProviderAdapter } from './grok';
import { neonProviderAdapter } from './neon';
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
  neon: neonProviderAdapter,
  openai: openaiProviderAdapter,
  replicate: replicateProviderAdapter,
  comfy: comfyProviderAdapter,
  dry_run: dryRunProviderAdapter,
} as const satisfies Record<BuiltInGenerationProvider, ProviderAdapter>;

const customAdapters = new WeakMap<object, ProviderAdapter>();

const context = new AsyncLocalStorage<() => readonly ProviderAdapter[]>();
export function withExtensionProviders<T>(list: () => readonly ProviderAdapter[], fn: () => T) {
  return context.run(list, fn);
}
function extensionAdapters() {
  return context.getStore()?.() ?? [];
}
setExtensionProviderManifests(() => extensionAdapters().map((adapter) => adapter.manifest));

/** Custom provider adapters, rebuilt only when their saved record changes. */
function listCustomProviderAdapters(): ProviderAdapter[] {
  return listCustomProviderRecords().map((record) => {
    let adapter = customAdapters.get(record);
    if (!adapter) {
      adapter = createCustomProviderAdapter(record);
      customAdapters.set(record, adapter);
    }
    return adapter;
  });
}

/** The adapter of a provider, or null for an unknown id such as one from an old record. */
export function getProviderAdapter(
  providerId: GenerationProviderId | null | undefined,
): ProviderAdapter | null {
  if (!providerId) return null;
  if (isExtensionProviderId(providerId))
    return extensionAdapters().find((adapter) => adapter.manifest.id === providerId) ?? null;
  if (Object.hasOwn(PROVIDER_ADAPTERS, providerId))
    return PROVIDER_ADAPTERS[providerId as BuiltInGenerationProvider];
  return listCustomProviderAdapters().find((adapter) => adapter.manifest.id === providerId) ?? null;
}

/** Adapters in `BUILT_IN_GENERATION_PROVIDERS` order, then the custom providers. */
export function listProviderAdapters(): ProviderAdapter[] {
  return [
    ...Object.values(PROVIDER_ADAPTERS),
    ...listCustomProviderAdapters(),
    ...extensionAdapters(),
  ];
}
