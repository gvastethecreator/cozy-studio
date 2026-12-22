import type { BuiltInGenerationProvider } from '../generationContracts';
import {
  providerMeetsRequirements,
  type ProviderManifest,
  type WorkflowProviderRequirements,
} from './manifest';
import { antigravityProviderManifest } from './antigravity';
import { chatgptProviderManifest } from './chatgpt';
import { codexProviderManifest } from './codex';
import { comfyProviderManifest } from './comfy';
import { dryRunProviderManifest } from './dryRun';
import { falProviderManifest } from './fal';
import { googleProviderManifest } from './google';
import { grokProviderManifest } from './grok';
import { neonProviderManifest } from './neon';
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
  neonProviderManifest,
  openaiProviderManifest,
  replicateProviderManifest,
  comfyProviderManifest,
  dryRunProviderManifest,
];

const MANIFEST_BY_ID: ReadonlyMap<string, ProviderManifest> = new Map(
  BUILT_IN_PROVIDER_MANIFESTS.map((manifest) => [manifest.id, manifest]),
);

/** Built-in providers that meet a workflow's requirements, in provider order. */
export function builtInProvidersFor(requires?: WorkflowProviderRequirements) {
  return BUILT_IN_PROVIDER_MANIFESTS.filter((manifest) =>
    providerMeetsRequirements(manifest, requires),
  ).map((manifest) => manifest.id);
}

export function workflowProvidersFor(requires?: WorkflowProviderRequirements) {
  return [
    ...builtInProvidersFor(requires),
    ...listExtensionProviderManifests()
      .filter((manifest) => providerMeetsRequirements(manifest, requires))
      .map((manifest) => manifest.id),
  ];
}

let customManifests: ReadonlyMap<string, ProviderManifest> = new Map();

/**
 * Replaces the custom provider manifests (ADR 0017, level 2). The backend sets them from its
 * store; the frontend sets them from `GET /api/providers/custom`. Built-in ids are never replaced.
 */
export function setCustomProviderManifests(manifests: readonly ProviderManifest[]) {
  customManifests = new Map(
    manifests
      .filter((manifest) => manifest.origin === 'custom' && !MANIFEST_BY_ID.has(manifest.id))
      .map((manifest) => [manifest.id, manifest]),
  );
}

/** Custom provider manifests, in the order they were set. */
export function listCustomProviderManifests(): ProviderManifest[] {
  return [...customManifests.values()];
}

// The page owns its current snapshot. The server supplies a reader bound to its request,
// so neither this module nor another Studio instance can retain an extension's authority.
export function isExtensionProviderId(id: string | null | undefined): id is `${string}/${string}` {
  return typeof id === 'string' && id.includes('/');
}
let extensions: () => readonly ProviderManifest[] = () => [];
export function setExtensionProviderManifests(
  source: readonly ProviderManifest[] | (() => readonly ProviderManifest[]),
) {
  if (typeof source === 'function') {
    extensions = source;
    return;
  }
  const snapshot = source.filter((m) => m.origin === 'extension' && m.id.includes('/'));
  extensions = () => snapshot;
}
export function listExtensionProviderManifests() {
  return [...extensions()];
}

/** The manifest of a provider, or null for an unknown id such as one from an old record. */
export function getProviderManifest(
  providerId: string | null | undefined,
): ProviderManifest | null {
  if (!providerId) return null;
  return (
    MANIFEST_BY_ID.get(providerId) ??
    customManifests.get(providerId) ??
    extensions().find((m) => m.id === providerId) ??
    null
  );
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

/** Adapters not verified against the live service carry the Untested label (manifest `tested`). */
export function isUntestedGenerationProvider(providerId: string) {
  const manifest = getProviderManifest(providerId);
  return manifest ? !manifest.tested : false;
}

/** Visible order from the manifests. It does not reorder `BUILT_IN_GENERATION_PROVIDERS`. */
export function compareGenerationProviderPresentation(left: string, right: string) {
  const rank = (providerId: string) =>
    getProviderManifest(providerId)?.order ?? PRESENTED_PROVIDER_COUNT;
  return rank(left) - rank(right);
}
