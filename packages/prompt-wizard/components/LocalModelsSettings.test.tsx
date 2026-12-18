/** @vitest-environment jsdom */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import LocalModelsSettings from './LocalModelsSettings';
import { registerPromptWizardMessages } from '../i18n/register';

const request = vi.hoisted(() => vi.fn());
vi.mock('../../../services/studio-api/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/studio-api/http')>();
  return {
    ...actual,
    request,
    getStudioApiBase: () => '',
  };
});

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  private readonly listeners = new Map<string, Array<(event: MessageEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  emit(type: string) {
    for (const listener of this.listeners.get(type) ?? [])
      listener(new MessageEvent(type, { data: '{}' }));
  }

  close() {
    this.closed = true;
  }
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const readyStatus = {
  settings: { folder: 'X:/models', folderIsDefault: true, idleMinutes: 20, modelId: null },
  hardware: {
    platformSupported: true,
    ramTotalBytes: 32 * 1024 ** 3,
    gpu: null,
    diskFreeBytes: 10 * 1024 ** 3,
  },
  recommendation: { modelId: null, reason: 'none_fits', fits: [] },
  entries: [],
  job: null,
  engine: { state: 'unavailable' },
};

beforeAll(async () => {
  await registerPromptWizardMessages('local-models-test');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  FakeEventSource.instances = [];
});

describe('LocalModelsSettings', () => {
  it('drops stale status and closes its event stream when a refresh loses the manager', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    request.mockResolvedValueOnce(readyStatus);
    render(<LocalModelsSettings />);
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const source = FakeEventSource.instances[0];
    expect(source.closed).toBe(false);

    request.mockRejectedValueOnce(new Error('manager unavailable'));
    act(() => {
      source.emit('changed');
    });

    await screen.findByText('The local model manager is not available right now.');
    expect(source.closed).toBe(true);
    expect(screen.queryByText('No está disponible en este equipo')).toBeNull();
  });

  it('keeps the newest outage when an older refresh resolves later', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    request.mockResolvedValueOnce(readyStatus);
    render(<LocalModelsSettings />);
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const source = FakeEventSource.instances[0];

    const slow = deferred<typeof readyStatus>();
    const fast = deferred<typeof readyStatus>();
    request.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);
    act(() => {
      source.emit('changed');
    });
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    act(() => {
      source.emit('changed');
    });
    await waitFor(() => expect(request).toHaveBeenCalledTimes(3));

    fast.reject(new Error('manager unavailable'));
    await screen.findByText('The local model manager is not available right now.');
    await waitFor(() => expect(source.closed).toBe(true));

    await act(async () => {
      slow.resolve(readyStatus);
      await slow.promise;
    });

    expect(
      screen.queryByText('The local model manager is not available right now.'),
    ).not.toBeNull();
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
