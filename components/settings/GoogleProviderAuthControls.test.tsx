/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { getGoogleCredentialsStatus } from '../../services/studio-api/auth';
import { GoogleProviderAuthControls } from './GoogleProviderAuthControls';

vi.mock('../../services/studio-api/auth', () => ({
  clearGoogleCredentials: vi.fn(),
  getGoogleCredentialsStatus: vi.fn(),
  saveGoogleCredentials: vi.fn(),
}));

let refresh: (payload: { providerId: string }) => void;
vi.mock('../../services/studioEventSource', () => ({
  createStudioEventStream: () => ({
    onAuthUpdated: (listener: typeof refresh) => {
      refresh = listener;
      return () => undefined;
    },
    close: () => undefined,
  }),
}));

afterEach(cleanup);

const unconfigured = {
  apiKeyConfigured: false,
  apiKeySource: null,
  apiKeyHint: null,
  apiKeyEnvName: null,
  oauthConfigured: false,
  oauthSource: null,
  oauthClientIdHint: null,
  cloudProjectId: null,
};

it('shows a retry instead of the key form when the initial load fails', async () => {
  const load = vi.mocked(getGoogleCredentialsStatus);
  load.mockRejectedValueOnce(new Error('Studio offline'));
  render(<GoogleProviderAuthControls />);

  expect((await screen.findByRole('alert')).textContent).toContain('Studio offline');
  expect(screen.queryByLabelText('API key')).toBeNull();
  expect(screen.queryByRole('form')).toBeNull();

  load.mockResolvedValueOnce(unconfigured as never);
  fireEvent.click(screen.getByRole('button', { name: /retry/i }));
  expect(await screen.findByLabelText('API key')).toBeTruthy();

  let finishOld!: () => void;
  load.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishOld = () => resolve({ ...unconfigured, apiKeyConfigured: true } as never);
      }),
  );
  load.mockResolvedValueOnce(unconfigured as never);
  await act(async () => {
    refresh({ providerId: 'google' });
    refresh({ providerId: 'google' });
    await Promise.resolve();
    finishOld();
  });
  expect(screen.getByLabelText('API key')).toBeTruthy();
});
