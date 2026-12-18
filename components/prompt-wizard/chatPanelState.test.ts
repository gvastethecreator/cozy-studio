// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

describe('Wizard chat panel state', () => {
  it('drops a closed request so a later header open can use the current selection', async () => {
    vi.resetModules();
    const state = await import('./chatPanelState');
    const view = renderHook(() => state.useWizardChatPanel());

    act(() => state.openWizardChatPanel({ context: { imageIds: ['image-a'] } }));
    expect(view.result.current).toMatchObject({
      open: true,
      request: { nonce: 1, context: { imageIds: ['image-a'] } },
    });

    act(() => state.closeWizardChatPanel());
    act(() => state.openWizardChatPanel());
    expect(view.result.current).toMatchObject({ open: true, request: null });
    view.unmount();
  });
});
