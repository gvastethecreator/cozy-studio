import { describe, expect, it } from 'vitest';

import {
  createGenerationProviderCapabilities,
  PROVIDER_FACTS,
  resolveProviderComposerControls,
  resolveProviderTuningControls,
} from './providerCapabilities';
import { BUILT_IN_GENERATION_PROVIDERS } from './generationContracts';
import { BUILT_IN_PROVIDER_MANIFESTS } from './providers/registry';

describe('providerCapabilities', () => {
  it('registers one manifest per built-in provider id, in id order', () => {
    expect(BUILT_IN_PROVIDER_MANIFESTS.map((manifest) => manifest.id)).toEqual([
      ...BUILT_IN_GENERATION_PROVIDERS,
    ]);
  });

  it('keeps ChatGPT executable without Codex and does not make Codex executable from HTTP auth', () => {
    const report = createGenerationProviderCapabilities({
      settings: { defaultProviderId: 'codex' },
      localRuntimeConfigured: { codex: false },
      subscriptionAuthConfigured: { chatgpt: true },
      subscriptionAuthState: { chatgpt: 'logged_in' },
    });

    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'chatgpt',
          runtimeKind: 'subscription_http',
          canExecute: true,
          subscriptionAuthState: 'logged_in',
          secretState: 'configured',
        }),
        expect.objectContaining({ providerId: 'codex', canExecute: false }),
      ]),
    );
  });
  it('keeps the Codex app-server provider independent from HTTP auth', () => {
    const report = createGenerationProviderCapabilities({
      settings: { defaultProviderId: 'codex' },
      localRuntimeConfigured: { codex: true },
      subscriptionAuthConfigured: { chatgpt: true },
      subscriptionAuthState: { chatgpt: 'logged_in' },
    });

    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'codex',
          runtimeKind: 'codex_app_server',
          canExecute: true,
          subscriptionAuthState: 'not_applicable',
        }),
      ]),
    );
  });

  it('marks Codex and dry run as executable adapters', () => {
    const report = createGenerationProviderCapabilities({
      settings: { defaultProviderId: 'codex' },
      localRuntimeConfigured: { codex: true },
    });

    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'codex',
          status: 'active',
          canExecute: true,
          isDefault: true,
          secretState: 'not_required',
        }),
        expect.objectContaining({
          providerId: 'dry_run',
          status: 'active',
          canExecute: true,
          secretState: 'not_required',
        }),
      ]),
    );
  });

  it('marks configured hosted adapters executable when concrete executors exist', () => {
    const report = createGenerationProviderCapabilities({
      settings: { defaultProviderId: 'google' },
      secretConfigured: { google: true, fal: true },
    });

    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'google',
          status: 'active',
          canExecute: true,
          isDefault: true,
          secretState: 'configured',
        }),
        expect.objectContaining({
          providerId: 'fal',
          status: 'active',
          canExecute: true,
          secretState: 'configured',
        }),
      ]),
    );
  });

  it('marks Google executable from OAuth without an API key', () => {
    const report = createGenerationProviderCapabilities({
      settings: { defaultProviderId: 'google' },
      subscriptionAuthConfigured: { google: true },
      subscriptionAuthState: { google: 'logged_in' },
    });

    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'google',
          runtimeKind: 'hosted_api',
          status: 'active',
          canExecute: true,
          subscriptionAuthState: 'logged_in',
        }),
      ]),
    );
  });

  it('marks configured local workflow adapters executable when runtime is ready', () => {
    const report = createGenerationProviderCapabilities({
      settings: { defaultProviderId: 'comfy' },
      localRuntimeConfigured: { comfy: true },
    });

    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'comfy',
          status: 'active',
          canExecute: true,
          isDefault: true,
          secretState: 'not_required',
        }),
      ]),
    );
  });

  it('marks Antigravity executable only when its local runtime is ready', () => {
    const report = createGenerationProviderCapabilities({
      settings: { defaultProviderId: 'antigravity' },
      localRuntimeConfigured: { antigravity: true },
    });

    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'antigravity',
          runtimeKind: 'agent_cli',
          status: 'active',
          canExecute: true,
          isDefault: true,
        }),
      ]),
    );
  });

  it('resolves supported composer and tuning controls per provider and hides unsupported options', () => {
    expect(PROVIDER_FACTS.chatgpt.controls).not.toContain('size');
    expect(resolveProviderTuningControls(resolveProviderComposerControls('chatgpt'))).toEqual([
      'background',
    ]);
    expect(resolveProviderTuningControls(resolveProviderComposerControls('codex'))).toEqual([
      'reasoning',
      'speed',
    ]);
    expect(resolveProviderTuningControls(resolveProviderComposerControls('antigravity'))).toEqual([
      'reasoning',
    ]);
    expect(
      resolveProviderTuningControls(
        resolveProviderComposerControls('google', {
          googleImageModel: 'gemini-nano-banana-3',
          googleImageSizesCount: 4,
        }),
      ),
    ).toEqual(['background', 'size', 'operation', 'thinking', 'outputFormat', 'interaction']);
    expect(
      resolveProviderTuningControls(
        resolveProviderComposerControls('google', {
          googleImageModel: 'gemini-nano-banana-3',
          googleOperation: 'upscale',
          googleImageSizesCount: 3,
        }),
      ),
    ).toEqual(['size', 'operation', 'outputFormat', 'interaction']);
    expect(
      resolveProviderTuningControls(
        resolveProviderComposerControls('google', {
          googleImageModel: 'gemini-3.1-flash-lite-image',
          googleImageSizesCount: 1,
        }),
      ),
    ).toEqual([]);
    expect(
      resolveProviderTuningControls(
        resolveProviderComposerControls('openai', { canGenerateGif: false }),
      ),
    ).toEqual([]);
    expect(
      resolveProviderTuningControls(
        resolveProviderComposerControls('openai', { canGenerateGif: true }),
      ),
    ).toEqual(['outputFormat']);
    expect(resolveProviderComposerControls('grok')).toEqual(['ratio']);
    expect(resolveProviderComposerControls('fal')).toEqual(['ratio', 'count', 'negative']);
    expect(resolveProviderComposerControls('replicate')).toEqual(['ratio']);
  });
});
