import type { BuiltInGenerationProvider } from '../generationContracts';
import type { ProviderManifest } from './manifest';
import { antigravityProviderManifest } from './antigravity';
import { chatgptProviderManifest } from './chatgpt';
import { codexProviderManifest } from './codex';
import { comfyProviderManifest } from './comfy';
import { dryRunProviderManifest } from './dryRun';
import { falProviderManifest } from './fal';
import { googleProviderManifest } from './google';
import { grokProviderManifest } from './grok';
import { openaiProviderManifest } from './openai';
import { replicateProviderManifest } from './replicate';

/**
 * Every built-in provider manifest, in `BUILT_IN_GENERATION_PROVIDERS` order (ADR 0017).
 * Adding a provider adds its manifest here and its adapter to the backend registry.
 */
export const BUILT_IN_PROVIDER_MANIFESTS: readonly ProviderManifest[] = [
  codexProviderManifest,
  chatgptProviderManifest,
  grokProviderManifest,
  googleProviderManifest,
  antigravityProviderManifest,
  falProviderManifest,
  openaiProviderManifest,
  replicateProviderManifest,
  comfyProviderManifest,
  dryRunProviderManifest,
];

const MANIFEST_BY_ID: ReadonlyMap<string, ProviderManifest> = new Map(
  BUILT_IN_PROVIDER_MANIFESTS.map((manifest) => [manifest.id, manifest]),
);

/** The manifest of a provider, or null for an unknown id such as one from an old record. */
export function getProviderManifest(
  providerId: string | null | undefined,
): ProviderManifest | null {
  return (providerId && MANIFEST_BY_ID.get(providerId)) || null;
}

export function getBuiltInProviderManifest(
  providerId: BuiltInGenerationProvider,
): ProviderManifest {
  const manifest = MANIFEST_BY_ID.get(providerId);
  if (!manifest) throw new Error(`Provider manifest is not registered for "${providerId}".`);
  return manifest;
}

/** Number of providers in the visible order; unlisted providers rank after them. */
export const PRESENTED_PROVIDER_COUNT = BUILT_IN_PROVIDER_MANIFESTS.filter(
  (manifest) => manifest.order !== null,
).length;
