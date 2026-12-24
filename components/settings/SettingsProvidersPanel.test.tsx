/** @vitest-environment jsdom */
import { parseGatewayPaste } from '../../lib/providerSetup';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { createDefaultEditableStudioSettings } from '../../packages/shared/src';
import type { GenerationProviderCapability } from '../../packages/shared/src/providerCapabilities';
import {
  getStudioSettingsFormState,
  type StudioSettingsFormState,
} from '../../lib/studioSettingsForm';
import {
  getGoogleCredentialsStatus,
  getSubscriptionAuthStatus,
} from '../../services/studio-api/auth';
import {
  getAntigravityUsageStatus,
  launchAntigravityLoginTerminal,
} from '../../services/studio-api/providers';
import { SettingsProvidersPanel } from './SettingsProvidersPanel';
import { DIRECT_GIF_IMAGE_MODELS } from '../../packages/shared/src/openaiImageContract';

vi.mock('../../services/studio-api/auth', () => ({
  cancelSubscriptionAuth: vi.fn(),
  clearGoogleCredentials: vi.fn(),
  getGoogleCredentialsStatus: vi.fn(),
  getSubscriptionAuthStatus: vi.fn(),
  logoutSubscriptionAuth: vi.fn(),
  saveGoogleCredentials: vi.fn(),
  startSubscriptionAuth: vi.fn(),
}));

vi.mock('../../services/studio-api/providers', () => ({
  getAntigravityUsageStatus: vi.fn(),
  getProviderSecretStatus: vi.fn(async () => ({ secrets: [] })),
  launchAntigravityLoginTerminal: vi.fn(),
  listCustomProviders: vi.fn(async () => ({ providers: [] })),
  refreshAntigravityProviderRuntime: vi.fn(),
}));

vi.mock('../../services/studioEventSource', () => ({
  createStudioEventStream: () => ({ onAuthUpdated: () => () => undefined, close: () => undefined }),
}));

afterEach(cleanup);

it('offers image choices while preserving custom OpenAI models', () => {
  let formState: StudioSettingsFormState = {
    ...getStudioSettingsFormState(createDefaultEditableStudioSettings()),
    defaultProviderId: 'openai',
  };
  const view = render(
    <SettingsProvidersPanel
      formState={formState}
      onFormChange={(update) => {
        formState = typeof update === 'function' ? update(formState) : update;
      }}
      providerOptions={['openai']}
      providerCapabilities={null}
      providerRuntimePreflight={null}
    />,
  );
  const model = screen.getByRole('combobox', {
    name: 'Provider default model',
  }) as HTMLInputElement;
  expect(Array.from(model.list!.options, (option) => option.value)).toEqual(
    DIRECT_GIF_IMAGE_MODELS,
  );
  fireEvent.change(model, { target: { value: 'custom-openai-image-model' } });
  fireEvent.blur(model);
  expect(formState.providerDefaults.openai?.model).toBe('custom-openai-image-model');
  formState.defaultProviderId = 'chatgpt';
  view.rerender(
    <SettingsProvidersPanel
      formState={formState}
      onFormChange={(update) => {
        formState = typeof update === 'function' ? update(formState) : update;
      }}
      providerOptions={['chatgpt']}
      providerCapabilities={null}
      providerRuntimePreflight={null}
    />,
  );
  const chatgptModel = screen.getByRole('combobox', { name: 'ChatGPT default image model' });
  fireEvent.click(chatgptModel);
  expect(screen.getByRole('option', { name: 'GPT Image 2.6 Sunburst' })).toBeTruthy();
  fireEvent.click(screen.getByRole('option', { name: 'GPT Image 2.6 Flare' }));
  expect(formState.providerDefaults.chatgpt?.imageModel).toBe('gpt-image-2.6-flare');
});

const capability = (
  providerId: GenerationProviderCapability['providerId'],
  canExecute: boolean,
  detail: string,
): GenerationProviderCapability => ({
  providerId,
  label: providerId,
  runtimeKind: 'hosted_api',
  status: canExecute ? 'active' : 'not_configured',
  isDefault: false,
  hasAdapter: true,
  canExecute,
  secretState: 'missing',
  subscriptionAuthState: 'logged_out',
  detail,
});

it('tells the truth about readiness without sending the user to Settings from Settings', async () => {
  vi.mocked(getSubscriptionAuthStatus).mockImplementation(async (providerId) => ({
    providerId,
    status: 'logged_out',
    accountLabel: null,
    expiresAt: null,
    lastError: null,
    verificationUrl: null,
    authorizationUrl: null,
    userCode: null,
  }));
  render(
    <SettingsProvidersPanel
      formState={{
        ...getStudioSettingsFormState(createDefaultEditableStudioSettings()),
        defaultProviderId: 'fal',
      }}
      onFormChange={vi.fn()}
      providerOptions={['chatgpt', 'grok', 'fal']}
      providerCapabilities={{
        providers: [
          capability('chatgpt', false, 'Sign in with ChatGPT in Studio Settings.'),
          capability('grok', true, 'Grok CLI ready.'),
          capability('fal', false, 'Add a backend FAL_KEY.'),
        ],
      }}
      providerRuntimePreflight={null}
    />,
  );

  expect(
    screen.getByText('fal.ai can’t make images yet. Connect it, or use another provider.'),
  ).toBeTruthy();
  const chatgpt = document.querySelector('[data-provider="chatgpt"]')!;
  expect(chatgpt.textContent).toContain('Not set up');
  expect(chatgpt.textContent).not.toContain('Needs setup');
  expect(chatgpt.textContent).not.toContain('in Studio Settings');
  const grok = document.querySelector('[data-provider="grok"]')!;
  expect(await screen.findByText('Sign-in optional')).toBeTruthy();
  expect(grok.textContent).not.toContain('Not signed in');
});

it('shows seamless Gemini API key setup and Antigravity login/quota controls', async () => {
  const url = 'https://br-demo-api.ai.us-east-1.neon.tech';
  const token = 'nt_live_' + 'example';
  const pair = { base_url: url, api_key: token };
  expect(
    parseGatewayPaste(
      'export NEON_AI_GATEWAY_TOKEN="' + token + '"\nNEON_AI_GATEWAY_BASE_URL=' + url + '/v1',
    ),
  ).toEqual(pair);
  expect(parseGatewayPaste(url + "\r\n'" + token + "'")).toEqual(pair);
  expect(parseGatewayPaste(url + '\n' + token + '\nunknown')).toBeNull();
  expect(parseGatewayPaste(url + '.invalid\n' + token)).toBeNull();
  expect(parseGatewayPaste('NEON_AI_GATEWAY_TOKEN=' + url)).toBeNull();
  vi.mocked(getGoogleCredentialsStatus).mockResolvedValue({
    apiKeyConfigured: false,
    apiKeySource: null,
    apiKeyEnvName: null,
    apiKeyHint: null,
    oauthConfigured: false,
    oauthSource: null,
    oauthClientIdHint: null,
    cloudProjectId: null,
    updatedAt: null,
  });
  vi.mocked(getAntigravityUsageStatus).mockResolvedValue({
    available: true,
    checkedAt: '2026-11-25T20:00:00.000Z',
    tightestPercentLeft: 80,
    tightestWindowLabel: 'Weekly',
    resetsAt: null,
    buckets: [
      {
        id: 'gemini-5h',
        label: 'Gemini',
        window: '5h',
        remainingPercent: 100,
        resetTime: null,
      },
      {
        id: 'gemini-weekly',
        label: 'Gemini',
        window: 'weekly',
        remainingPercent: 80,
        resetTime: null,
      },
    ],
    remainingCredits: 500,
    upgradeUri: null,
    error: null,
  });

  const { rerender } = render(
    <SettingsProvidersPanel
      formState={{
        ...getStudioSettingsFormState(createDefaultEditableStudioSettings()),
        defaultProviderId: 'google',
      }}
      onFormChange={vi.fn()}
      providerOptions={['google', 'antigravity']}
      providerCapabilities={{
        providers: [
          capability('google', false, 'Add a Gemini API key in Studio Settings.'),
          {
            ...capability('antigravity', true, 'Antigravity ready.'),
            runtimeKind: 'agent_cli',
            secretState: 'not_required',
          },
        ],
      }}
      providerRuntimePreflight={null}
    />,
  );

  expect(await screen.findByRole('button', { name: 'Save & verify' })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Google AI Studio/i })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  expect(await screen.findByText(/5h: 100% left · Weekly: 80% left · 500 G1 credits/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Refresh status' })).toBeTruthy();

  // A 200 with `ok: false` is a failure, with the command to run by hand.
  vi.mocked(launchAntigravityLoginTerminal).mockResolvedValue({
    ok: false,
    action: 'antigravity_login',
    command: 'agy',
    cwd: '.',
    error: 'Could not open a visible terminal.',
  });
  rerender(
    <SettingsProvidersPanel
      formState={{
        ...getStudioSettingsFormState(createDefaultEditableStudioSettings()),
        defaultProviderId: 'antigravity',
      }}
      onFormChange={vi.fn()}
      providerOptions={['antigravity']}
      providerCapabilities={{
        providers: [capability('antigravity', false, 'Antigravity needs a login.')],
      }}
      providerRuntimePreflight={null}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with Antigravity' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Run this in the Studio folder');
  expect(screen.queryByText(/Opened a terminal/)).toBeNull();
});
