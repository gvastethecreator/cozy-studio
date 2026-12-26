/** @vitest-environment jsdom */
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReviewPanel } from './ReviewPanel';
import { LibrarySaveHost, requestLibrarySave } from './LibrarySaveDialog';
import { answerLibrarySave, reviewLibrarySave } from '../../services/studio-api/codeExtensions';

vi.mock('../../services/studio-api/codeExtensions', () => ({
  reviewLibrarySave: vi.fn(),
  answerLibrarySave: vi.fn(),
}));

const review = (reviewId: string) => ({
  reviewId,
  width: 2,
  height: 2,
  bytes: 1,
  title: 'still-life cutout',
  relation: 'Cutout',
  workspaceId: 'default',
  workspaceName: 'Outputs',
  source: null,
  thumbnail: 'data:image/png;base64,AAAA',
});
const input = { file: new Blob(['x']), workspaceId: 'default', sourceImageId: null };
const later = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('takes the one slot before the review call, so a second close call cannot replace the first', async () => {
  const slow = later<ReturnType<typeof review>>();
  vi.mocked(reviewLibrarySave).mockReturnValue(slow.promise as never);
  vi.mocked(answerLibrarySave).mockResolvedValue(null);
  render(
    <div role="dialog">
      <ReviewPanel>
        <button>Export</button>
        <LibrarySaveHost extensionId="ext.a" />
      </ReviewPanel>
    </div>,
  );
  const trigger = screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement;
  trigger.focus();
  trigger.click();
  const first = requestLibrarySave('ext.a', input);
  trigger.disabled = true;
  trigger.blur();
  // The review of the first is still in flight.
  expect(await requestLibrarySave('ext.a', input)).toBeNull();
  expect(reviewLibrarySave).toHaveBeenCalledTimes(1);
  await act(async () => slow.resolve(review('r1')));
  // Its dialog is the one on screen, with the title that will be saved. Save needs a trusted
  // click, which jsdom cannot send, so the answer here is Cancel; the first call settles.
  expect(screen.getByText('still-life cutout')).toBeTruthy();
  await act(async () => screen.getByRole('button', { name: 'Cancel' }).click());
  expect(await first).toBeNull();
  expect(document.activeElement).toBe(trigger.parentElement);
  trigger.disabled = false;
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(answerLibrarySave).toHaveBeenCalledWith('ext.a', 'r1', false);
  // The slot is free again after the answer.
  vi.mocked(reviewLibrarySave).mockResolvedValue(review('r2') as never);
  const third = requestLibrarySave('ext.a', input);
  await act(async () => {});
  await act(async () => screen.getByRole('button', { name: 'Cancel' }).click());
  expect(await third).toBeNull();
});

it('declines the review and frees the slot when the view goes away while it is in flight', async () => {
  const slow = later<ReturnType<typeof review>>();
  vi.mocked(reviewLibrarySave).mockReturnValue(slow.promise as never);
  vi.mocked(answerLibrarySave).mockResolvedValue(null);
  const view = render(<LibrarySaveHost extensionId="ext.a" />);
  const pending = requestLibrarySave('ext.a', input);
  view.unmount();
  await act(async () => slow.resolve(review('gone')));
  expect(await pending).toBeNull();
  expect(answerLibrarySave).toHaveBeenCalledWith('ext.a', 'gone', false);
  expect(answerLibrarySave).not.toHaveBeenCalledWith('ext.a', 'gone', true);
  // A later save from a mounted view is not blocked.
  vi.mocked(reviewLibrarySave).mockResolvedValue(review('next') as never);
  render(<LibrarySaveHost extensionId="ext.a" />);
  const next = requestLibrarySave('ext.a', input);
  await act(async () => {});
  expect(screen.getByRole('button', { name: 'Save image' })).toBeTruthy();
  await act(async () => screen.getByRole('button', { name: 'Cancel' }).click());
  expect(await next).toBeNull();
});
