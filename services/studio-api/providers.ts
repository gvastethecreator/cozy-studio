import type {
  AntigravityUsageStatus,
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
  OnboardingHostActionResult,
} from '../../packages/shared/src';
import type {
  ChatgptUsageDetail,
  ProviderUsageStatus,
} from '../../packages/shared/src/providerUsage';
import type {
  ProviderSecretStatus,
  ProviderSecretStatusResponse,
} from '../../packages/shared/src/providerSecrets';
import { request } from './http';
import {
  setCustomProviderManifests,
  setExtensionProviderManifests,
} from '../../packages/shared/src/providers/registry';
import type {
  ComfyWorkflowChoices,
  CustomProviderDescriptor,
  CustomProviderIssue,
  CustomProviderRecord,
} from '../../packages/shared/src/customProviders';
import type { ProviderManifest } from '../../packages/shared/src/providers/manifest';
import type { ComfyModelCheckEntry } from '../../packages/shared/src/comfyModels';
import type { ProviderPresetListing } from '../../packages/shared/src/extensionApi/providerPresets';
import { type ServerText } from '../../packages/shared/src/serverMessages';

let capabilitiesInFlight: Promise<GenerationProviderCapabilitiesResponse> | null = null;
let preflightInFlight: Promise<GenerationProviderRuntimePreflightResponse> | null = null;

export function invalidateGenerationProviderReads() {
  capabilitiesInFlight = null;
  preflightInFlight = null;
}

export function getGenerationProviderCapabilities() {
  if (capabilitiesInFlight) return capabilitiesInFlight;
  const promise = request<GenerationProviderCapabilitiesResponse>('/api/providers')
    .then((response) => {
      // An older read must not restore a revoked provider after a settings change.
      if (capabilitiesInFlight === promise) {
        setCustomProviderManifests(response.customProviders ?? []);
        setExtensionProviderManifests(response.extensionProviders ?? []);
      }
      return response;
    })
    .finally(() => {
      if (capabilitiesInFlight === promise) capabilitiesInFlight = null;
    });
  capabilitiesInFlight = promise;
  return promise;
}

export function getGenerationProviderRuntimePreflight() {
  if (preflightInFlight) return preflightInFlight;
  const promise = request<GenerationProviderRuntimePreflightResponse>(
    '/api/providers/preflight',
  ).finally(() => {
    if (preflightInFlight === promise) preflightInFlight = null;
  });
  preflightInFlight = promise;
  return promise;
}

export async function getAntigravityUsageStatus(
  options: { force?: boolean; signal?: AbortSignal } = {},
) {
  const suffix = options.force ? '?force=1' : '';
  const usage = await request<ProviderUsageStatus<AntigravityUsageStatus>>(
    `/api/providers/antigravity/usage${suffix}`,
    { signal: options.signal },
  );
  return usage.detail;
}

/** A fresh ChatGPT usage read with the measured credits per image of each image model. */
export async function getChatgptUsage(options: { signal?: AbortSignal } = {}) {
  const usage = await request<ProviderUsageStatus<ChatgptUsageDetail>>(
    '/api/providers/chatgpt/usage',
    { signal: options.signal },
  );
  return usage.detail;
}

export function refreshAntigravityProviderRuntime() {
  invalidateGenerationProviderReads();
  return request<{
    capabilities: GenerationProviderCapabilitiesResponse;
    preflights: GenerationProviderRuntimePreflightResponse['providers'];
    usage: AntigravityUsageStatus;
  }>('/api/providers/antigravity/refresh', {
    method: 'POST',
  });
}

export function launchAntigravityLoginTerminal() {
  return request<OnboardingHostActionResult>('/api/providers/antigravity/login', {
    method: 'POST',
    body: JSON.stringify({ consent: true }),
  });
}

/** Saved-key status of each provider: source and masked hint, never the key. */
export function getProviderSecretStatus() {
  return request<ProviderSecretStatusResponse>('/api/providers/secrets', { cache: 'no-store' });
}

function secretHeaders(approvalId?: string) {
  return approvalId ? { 'If-Match': `"${approvalId}"` } : undefined;
}

export function saveProviderSecret(
  { providerId, slot, approvalId }: ProviderSecretStatus,
  value: string,
) {
  // Reads that started before this mutation must not be joined after it.
  invalidateGenerationProviderReads();
  return request<ProviderSecretStatusResponse>(
    `/api/providers/${encodeURIComponent(providerId)}/secrets/${encodeURIComponent(slot)}`,
    { method: 'PUT', headers: secretHeaders(approvalId), body: JSON.stringify({ value }) },
  ).finally(invalidateGenerationProviderReads);
}

export function removeProviderSecret({
  providerId,
  slot,
  approvalId,
  retired,
}: ProviderSecretStatus) {
  invalidateGenerationProviderReads();
  return request<ProviderSecretStatusResponse>(
    `/api/providers/${encodeURIComponent(providerId)}/secrets/${encodeURIComponent(slot)}${retired ? '?retired=true' : ''}`,
    { method: 'DELETE', headers: secretHeaders(approvalId) },
  ).finally(invalidateGenerationProviderReads);
}

export type CustomProviderView = CustomProviderRecord & { manifest: ProviderManifest };

/** Custom providers the user added (ADR 0017). The descriptors hold no key. */
export function listCustomProviders() {
  return request<{ providers: CustomProviderView[] }>('/api/providers/custom', {
    cache: 'no-store',
  });
}

/** Checks a descriptor or an imported file without saving it. */
export function validateCustomProvider(input: unknown) {
  return request<
    | {
        ok: true;
        descriptor: CustomProviderDescriptor;
        warnings: CustomProviderIssue[];
        exists: boolean;
      }
    | { ok: false; issues: CustomProviderIssue[] }
  >('/api/providers/custom/validate', { method: 'POST', body: JSON.stringify(input) });
}

export function createCustomProvider(input: unknown) {
  invalidateGenerationProviderReads();
  return request<{ provider: CustomProviderView; warnings: CustomProviderIssue[] }>(
    '/api/providers/custom',
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function updateCustomProvider(providerId: string, input: unknown) {
  invalidateGenerationProviderReads();
  return request<{ provider: CustomProviderView; warnings: CustomProviderIssue[] }>(
    `/api/providers/custom/${encodeURIComponent(providerId)}`,
    { method: 'PUT', body: JSON.stringify(input) },
  );
}

export function removeCustomProvider(providerId: string) {
  invalidateGenerationProviderReads();
  return request<{ removed: string }>(`/api/providers/custom/${encodeURIComponent(providerId)}`, {
    method: 'DELETE',
  });
}

/** The provider file: the descriptor, with the workflow of a ComfyUI provider. No key. */
export function exportCustomProvider(providerId: string) {
  return request<CustomProviderDescriptor & { workflow?: unknown }>(
    `/api/providers/custom/${encodeURIComponent(providerId)}/export`,
    { cache: 'no-store' },
  );
}

/** Provider presets of enabled extensions, and the ComfyUI address a new provider would use. */
export function listProviderPresets() {
  return request<{ presets: ProviderPresetListing[]; serverUrl: string | null }>(
    '/api/providers/custom/presets',
    { cache: 'no-store' },
  );
}

/** Add from preset: a normal ComfyUI provider with the preset's graph and model files. */
export function addProviderFromPreset(input: { extensionId: string; presetId: string }) {
  invalidateGenerationProviderReads();
  return request<{ provider: CustomProviderView; warnings: CustomProviderIssue[] }>(
    '/api/providers/custom/presets',
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export interface ComfyProviderCheckView {
  choices?: ComfyWorkflowChoices;
  code:
    | 'ready'
    | 'comfy_models_missing'
    | 'comfy_nodes_missing'
    | 'comfy_too_old'
    | 'comfy_not_running';
  message: string;
  messageText?: ServerText;
  models: ComfyModelCheckEntry[];
  missingNodes: string[];
  comfyVersion: string | null;
}

/** The model files and nodes a ComfyUI provider needs, against its server. Spends nothing. */
export function checkCustomProviderModels(providerId: string) {
  return request<ComfyProviderCheckView>(
    `/api/providers/custom/${encodeURIComponent(providerId)}/models`,
    { cache: 'no-store' },
  );
}

/** A check that spends nothing: the model list, or ComfyUI's node list. It never generates. */
export function testCustomProvider(providerId: string) {
  return request<{
    ok: boolean;
    message: string;
    messageText?: ServerText;
    code: string;
    models?: string[];
    modelFiles?: ComfyModelCheckEntry[];
  }>(`/api/providers/custom/${encodeURIComponent(providerId)}/test`, {
    method: 'POST',
    cache: 'no-store',
  });
}
