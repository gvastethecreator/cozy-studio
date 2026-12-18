/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryQuestion } from '../../packages/shared/src/libraryLocation';

const api = vi.hoisted(() => ({
  get: vi.fn(),
  answer: vi.fn(),
}));
vi.mock('../../services/studio-api/libraryLocation', () => ({
  getLibraryLocation: api.get,
  answerLibraryLocation: api.answer,
}));
const { LibraryLocationGate } = await import('./LibraryLocationGate');

const question: LibraryQuestion = {
  state: 'unconfirmed',
  opened: { path: 'D:/Lib', images: 3, lastChangedAt: null },
  original: null,
  from: 'E:/Old',
  files: { found: 0, missing: 0, onlyOld: 0 },
  outside: null,
  activeJobs: 0,
  busy: false,
  step: null,
  language: 'en',
  error: null,
};

beforeEach(() => {
  vi.useFakeTimers();
  api.get.mockReset();
  api.answer.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

it('a slow answer is not undone by a poll that read the state before it', async () => {
  let resolveAnswer!: (value: LibraryQuestion) => void;
  api.answer.mockReturnValue(new Promise((resolve) => (resolveAnswer = resolve)));
  api.get.mockResolvedValue(question);
  render(<LibraryLocationGate initial={question} onReady={() => {}} />);
  act(() => screen.getByRole('button', { name: /Check again/ }).click());
  await tick(800);
  // The server has not handled the answer yet; the choice must stay pending.
  const locked = (name: RegExp) => {
    const button = screen.getByRole('button', { name });
    return button.getAttribute('aria-disabled') === 'true' || button.hasAttribute('disabled');
  };
  expect([locked(/Check again/), locked(/Use this folder/)]).toEqual([true, true]);
  await act(async () => resolveAnswer({ ...question, busy: true, step: 'checking' }));
});

it('a failed answer is shown even when a poll failed first', async () => {
  let rejectAnswer!: (error: Error) => void;
  api.answer.mockReturnValue(new Promise((_, reject) => (rejectAnswer = reject)));
  api.get.mockRejectedValue(new Error('offline'));
  render(<LibraryLocationGate initial={question} onReady={() => {}} />);
  act(() => screen.getByRole('button', { name: /Use this folder/ }).click());
  await tick(800);
  await act(async () => rejectAnswer(new Error('Refused by test')));
  expect(screen.queryByRole('alert')?.textContent).toContain('Refused by test');
});

it('polls one request at a time while the server is silent', async () => {
  let inFlight = 0;
  let most = 0;
  let rejectRead!: () => void;
  api.get.mockImplementation(
    (signal: AbortSignal) =>
      new Promise((_, reject) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        rejectRead = () => {
          inFlight -= 1;
          reject(new Error('timeout'));
        };
        signal.addEventListener('abort', rejectRead);
      }),
  );
  render(
    <LibraryLocationGate
      initial={{ ...question, busy: true, step: 'backup' }}
      onReady={() => {}}
    />,
  );
  await tick(10_000);
  expect(most).toBe(1);
  api.get.mockRejectedValue(new Error('offline'));
  // Finish the pending read, then let the chain reach the stopped screen.
  api.get.mockClear();
  await act(async () => rejectRead());
  await tick(62_000);
  const stoppedCalls = api.get.mock.calls.length;
  await tick(3000);
  expect(api.get).toHaveBeenCalledTimes(stoppedCalls);
  api.get.mockResolvedValue(question);
  await act(async () => screen.getByRole('button', { name: /Check again/ }).click());
  expect(screen.getByRole('button', { name: /Use this folder/ }).hasAttribute('disabled')).toBe(
    false,
  );
});

it('normal path: the answer starts the work and the page opens Studio when ready', async () => {
  const onReady = vi.fn();
  api.answer.mockResolvedValue({ ...question, busy: true, step: 'checking' });
  api.get
    .mockResolvedValueOnce({ ...question, busy: true, step: 'database' })
    .mockResolvedValue({ state: 'ready', notice: null });
  render(<LibraryLocationGate initial={question} onReady={onReady} />);
  act(() => screen.getByRole('button', { name: /Use this folder/ }).click());
  await tick(0);
  await tick(800);
  expect(screen.getByText('Updating the database…')).toBeTruthy();
  await tick(800);
  expect(onReady).toHaveBeenCalledTimes(1);
});
