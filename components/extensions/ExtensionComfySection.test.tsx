/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ComfyLaunchStateResponse } from '../../packages/shared/src/extensionApi/comfyLauncher';
import {
  answerComfyLaunchRequest,
  getComfyLaunchState,
  getComfyLauncher,
  startComfyLauncher,
} from '../../services/studio-api/comfyLauncher';
import { ExtensionComfySection } from './ExtensionComfySection';

vi.mock('../../services/studio-api/comfyLauncher', () => ({
  getComfyLaunchState: vi.fn(),
  answerComfyLaunchRequest: vi.fn(),
  getComfyLauncher: vi.fn(),
  startComfyLauncher: vi.fn(),
}));
vi.mock('../../lib/codeExtensionState', () => ({
  useExtensionTitle: () => (_id: string, title: string) => title,
}));
const onEvent = vi.fn();
vi.mock('../../services/studioEventSource', () => ({
  createStudioEventStream: () => ({ onEvent, close: vi.fn() }),
}));

afterEach(cleanup);

it('continues the start after Allow and ignores a late read of the old request', async () => {
  const extensionId = 'example.launcher';
  const pending: ComfyLaunchStateResponse = {
    extensions: [],
    requests: [
      {
        id: 'grant',
        extensionId,
        extensionTitle: 'Example',
        installId: 'install',
        label: 'Example',
        flavor: 'portable',
        root: 'example',
        requestedAt: '',
      },
    ],
  };
  function deferred() {
    let resolve!: (state: ComfyLaunchStateResponse) => void;
    const promise = new Promise<ComfyLaunchStateResponse>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }
  const stale = deferred();
  const answer = deferred();
  vi.mocked(getComfyLaunchState).mockResolvedValueOnce(pending).mockReturnValueOnce(stale.promise);
  vi.mocked(answerComfyLaunchRequest).mockReturnValueOnce(answer.promise);
  vi.mocked(getComfyLauncher).mockResolvedValue({
    launcher: {
      extensionId,
      title: 'Example',
      servers: [],
      starting: false,
      grantRequest: null,
    },
  });
  vi.mocked(startComfyLauncher).mockResolvedValue({ result: { state: 'stopped' } });

  render(<ExtensionComfySection extensionId={extensionId} />);
  const allow = await screen.findByRole('button', { name: /allow/i });
  fireEvent.click(allow);
  const emit = onEvent.mock.calls[0][0] as (event: unknown) => void;
  emit({ type: 'comfy.launcher', payload: { extensionId } });
  await act(async () => answer.resolve({ extensions: [], requests: [] }));
  await act(async () => stale.resolve(pending));
  expect(screen.queryByRole('button', { name: /allow/i })).toBeNull();
  expect(startComfyLauncher).toHaveBeenCalledExactlyOnceWith('install');
});
