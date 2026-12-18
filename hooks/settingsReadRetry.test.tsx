/** @vitest-environment jsdom */
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import React from 'react';
import { useWildcardSettings } from './useWildcardLists';
import { useHelperSettings } from './useHelpers';

vi.mock('../services/studio-api/settings', () => ({
  getEditableStudioSettings: vi.fn(),
  updateEditableStudioSettings: vi.fn(),
}));
vi.mock('../services/studio-api/wildcards', () => ({
  listWildcardIds: vi.fn().mockResolvedValue({ revision: 0, lists: [] }),
}));
vi.mock('../services/studio-api/helpers', () => ({
  listHelpers: vi.fn().mockResolvedValue({ matches: [] }),
}));

const { getEditableStudioSettings } = await import('../services/studio-api/settings');
const readSettings = vi.mocked(getEditableStudioSettings);

afterEach(cleanup);

function WildcardProbe() {
  const settings = useWildcardSettings();
  return <output data-testid="wild">{settings.batchMode}</output>;
}

function HelperProbe() {
  const settings = useHelperSettings();
  return <output data-testid="help">{settings.pinned.join(',') || 'none'}</output>;
}

it('reads the wildcard settings again on the next mount after a failed first read', async () => {
  readSettings.mockReset();
  readSettings.mockRejectedValueOnce(new Error('server booting')).mockResolvedValue({
    wildcards: { enabled: true, disabledSources: [], batchMode: 'everyCombination' },
  } as never);
  const first = render(<WildcardProbe />);
  expect(first.getByTestId('wild').textContent).toBe('perImage');
  await act(async () => {
    await Promise.resolve();
  });
  first.unmount();
  const second = render(<WildcardProbe />);
  await vi.waitFor(() => expect(second.getByTestId('wild').textContent).toBe('everyCombination'));
});

it('reads the helper settings again on the next mount after a failed first read', async () => {
  readSettings.mockReset();
  readSettings
    .mockRejectedValueOnce(new Error('server booting'))
    .mockResolvedValue({ helpers: { disabled: [], pinned: ['tone'] } } as never);
  const first = render(<HelperProbe />);
  expect(first.getByTestId('help').textContent).toBe('none');
  await act(async () => {
    await Promise.resolve();
  });
  first.unmount();
  const second = render(<HelperProbe />);
  await vi.waitFor(() => expect(second.getByTestId('help').textContent).toBe('tone'));
});
