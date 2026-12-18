/** @vitest-environment jsdom */
import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { askManualScopedAnswer } from './ScopedAnalysisDialog';

afterEach(cleanup);

describe('askManualScopedAnswer', () => {
  it('closes and rejects when the analysis is aborted after the dialog opens', async () => {
    const controller = new AbortController();
    const run = {
      session: { id: 'session-1' },
      scope: 'element',
      input: { element: { kind: 'object', label: 'Cup' } },
      media: { name: 'cup.png', mimeType: 'image/png' },
      providerId: 'manual',
      signal: controller.signal,
    } as unknown as Parameters<typeof askManualScopedAnswer>[0];

    let pending!: ReturnType<typeof askManualScopedAnswer>;
    act(() => {
      pending = askManualScopedAnswer(run);
    });
    await waitFor(() => expect(document.querySelector('dialog')).not.toBeNull());
    const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    act(() => {
      controller.abort();
    });

    await rejection;
    await waitFor(() => expect(document.querySelector('dialog')).toBeNull());
  });
});
