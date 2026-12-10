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
import { request } from './http';

let capabilitiesInFlight: Promise<GenerationProviderCapabilitiesResponse> | null = null;
let preflightInFlight: Promise<GenerationProviderRuntimePreflightResponse> | null = null;

export function invalidateGenerationProviderReads() {
  capabilitiesInFlight = null;
  preflightInFlight = null;
}

export function getGenerationProviderCapabilities() {
  if (capabilitiesInFlight) return capabilitiesInFlight;
  const promise = request<GenerationProviderCapabilitiesResponse>('/api/providers').finally(() => {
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
