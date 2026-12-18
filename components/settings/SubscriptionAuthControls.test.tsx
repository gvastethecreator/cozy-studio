/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SubscriptionAuthPublicStatus } from '../../packages/shared/src/subscriptionAuth';
import {
  cancelSubscriptionAuth,
  getSubscriptionAuthStatus,
  logoutSubscriptionAuth,
  startSubscriptionAuth,
} from '../../services/studio-api/auth';
import { SubscriptionAuthControls } from './SubscriptionAuthControls';

vi.mock('../../services/studio-api/auth', () => ({
  cancelSubscriptionAuth: vi.fn(),
  getSubscriptionAuthStatus: vi.fn(),
  logoutSubscriptionAuth: vi.fn(),
  startSubscriptionAuth: vi.fn(),
}));

const streamMock = vi.hoisted(() => ({
  handler: null as null | ((payload: { providerId: string }) => void),
}));
vi.mock('../../services/studioEventSource', () => ({
  createStudioEventStream: () => ({
    onAuthUpdated: (callback: (payload: { providerId: string }) => void) => {
      streamMock.handler = callback;
      return () => undefined;
    },
    close: () => undefined,
  }),
}));

const loggedOutStatus: SubscriptionAuthPublicStatus = {
  providerId: 'codex',
  status: 'logged_out',
  accountLabel: null,
  expiresAt: null,
  lastError: null,
  verificationUrl: null,
  authorizationUrl: null,
  userCode: null,
};

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.mocked(cancelSubscriptionAuth).mockReset();
  vi.mocked(getSubscriptionAuthStatus).mockReset();
  vi.mocked(logoutSubscriptionAuth).mockReset();
  vi.mocked(startSubscriptionAuth).mockReset();
});

describe('SubscriptionAuthControls', () => {
  it('retries a failed initial status request', async () => {
    vi.mocked(getSubscriptionAuthStatus)
      .mockRejectedValueOnce(new Error('Status request failed.'))
      .mockResolvedValueOnce(loggedOutStatus);

    render(<SubscriptionAuthControls providerId="codex" />);

    expect((await screen.findByRole('alert')).textContent).toContain('Status request failed.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry status' }));

    await waitFor(() => expect(getSubscriptionAuthStatus).toHaveBeenCalledTimes(2));
    expect(
      (await screen.findByRole('button', { name: 'Sign in' })) as HTMLButtonElement,
    ).toHaveProperty('disabled', false);
  });

  it('explains how to recover when copying the device code fails', async () => {
    vi.mocked(getSubscriptionAuthStatus).mockResolvedValueOnce({
      ...loggedOutStatus,
      status: 'pending',
      verificationUrl: 'https://example.com/device',
      userCode: 'ABCD-1234',
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });

    render(<SubscriptionAuthControls providerId="codex" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Copy user code' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Unable to copy. Copy the code manually.',
    );
  });

  it('does not resurrect a cancelled sign-in from a late poll answer', async () => {
    const deferred = <T,>() => {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((res) => {
        resolve = res;
      });
      return { promise, resolve };
    };
    const pending: SubscriptionAuthPublicStatus = {
      ...loggedOutStatus,
      status: 'pending',
      verificationUrl: 'https://example.com/device',
      userCode: 'ABCD-1234',
    };
    const pollAnswer = deferred<SubscriptionAuthPublicStatus>();
    vi.mocked(getSubscriptionAuthStatus)
      .mockResolvedValueOnce(pending)
      .mockImplementationOnce(() => pollAnswer.promise);
    const cancelDone = deferred<SubscriptionAuthPublicStatus>();
    vi.mocked(cancelSubscriptionAuth).mockImplementation(() => cancelDone.promise);

    render(<SubscriptionAuthControls providerId="codex" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    // The 1500ms poll fires while the cancel request is still travelling.
    await waitFor(() => expect(getSubscriptionAuthStatus).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    cancelDone.resolve(loggedOutStatus);
    await waitFor(() => expect(screen.queryByText('ABCD-1234')).toBeNull());
    // The poll answer predates the cancel: it must not bring the pending state back.
    pollAnswer.resolve(pending);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(screen.queryByText('ABCD-1234')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  }, 10000);

  it('does not resurrect a cancelled sign-in from an event refetch started mid-cancel', async () => {
    const deferred = <T,>() => {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((res) => {
        resolve = res;
      });
      return { promise, resolve };
    };
    const pending: SubscriptionAuthPublicStatus = {
      ...loggedOutStatus,
      status: 'pending',
      verificationUrl: 'https://example.com/device',
      userCode: 'ABCD-1234',
    };
    const eventAnswer = deferred<SubscriptionAuthPublicStatus>();
    vi.mocked(getSubscriptionAuthStatus)
      .mockResolvedValueOnce(pending)
      .mockImplementationOnce(() => eventAnswer.promise);
    const cancelDone = deferred<SubscriptionAuthPublicStatus>();
    vi.mocked(cancelSubscriptionAuth).mockImplementation(() => cancelDone.promise);

    render(<SubscriptionAuthControls providerId="codex" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    // An auth event lands while the cancel request travels: its refetch starts now but the
    // server has not applied the cancel yet, so it can still answer with the pending state.
    act(() => streamMock.handler?.({ providerId: 'codex' }));
    await waitFor(() => expect(getSubscriptionAuthStatus).toHaveBeenCalledTimes(2));
    await act(async () => cancelDone.resolve(loggedOutStatus));
    await waitFor(() => expect(screen.queryByText('ABCD-1234')).toBeNull());
    await act(async () => eventAnswer.resolve(pending));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(screen.queryByText('ABCD-1234')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  }, 10000);

  it('opens Google authorization without showing a device code', async () => {
    vi.mocked(getSubscriptionAuthStatus).mockResolvedValueOnce({
      ...loggedOutStatus,
      providerId: 'google',
      status: 'pending',
      authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=safe',
    });

    render(<SubscriptionAuthControls providerId="google" />);

    const link = await screen.findByRole('link', { name: 'Open Google' });
    expect(link.getAttribute('href')).toContain('accounts.google.com');
    expect(screen.queryByRole('button', { name: 'Copy user code' })).toBeNull();
    expect(screen.getByText(/Google Cloud project for billing/)).toBeTruthy();
  });
});
