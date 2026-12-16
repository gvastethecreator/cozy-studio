/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import useIndexedDBStorage from './useIndexedDBStorage';
import { get, set } from '../utils/idb';
import { registerDraftInputs } from '../services/studio-api/jobs';
import { useScopedGenerationDraft } from './useScopedGenerationDraft';
import { DEFAULT_GENERATION_CONFIG } from '../constants';
import type { ImageGenerationConfig } from '../types';

vi.mock('../utils/idb', () => {
  let revision = 0;
  return {
    get: vi.fn(),
    set: vi.fn(),
    nextDraftRevision: vi.fn(async () => ({ profile: 'fixture', revision: ++revision })),
  };
});
vi.mock('../services/studio-api/jobs', () => ({ registerDraftInputs: vi.fn() }));

describe('draft persistence recovery', () => {
  it('does not replace a recovered value with new edits without explicit recovery semantics', async () => {
    vi.mocked(get)
      .mockRejectedValueOnce(new Error('read blocked'))
      .mockResolvedValue('old saved draft');
    vi.mocked(set).mockReset().mockResolvedValue(undefined);
    const { result, unmount } = renderHook(() => useIndexedDBStorage('draft', ''));
    await waitFor(() => expect(result.current[3].error).toContain('could not be read'));
    vi.useFakeTimers();
    act(() => result.current[1]('new edit'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    vi.useRealTimers();
    expect(set).not.toHaveBeenCalled();
    await act(async () => result.current[3].retry());
    expect(result.current[0]).toBe('new edit');
    expect(result.current[3].error).toContain('Keep a copy');
    expect(set).not.toHaveBeenCalled();
    unmount();
  });

  it('rehydrates every saved scope while retaining a newly edited scope through failed save and retry', async () => {
    const stored = 'a'.repeat(64);
    const legacy = 'b'.repeat(64);
    const fresh = 'c'.repeat(64);
    const reference = (hash: string) => ({
      id: hash,
      name: 'private',
      strength: 1,
      dataUrl: 'data:image/png;base64,AA',
      localPath: `X:\\fixture\\.studio\\inputs\\${hash}.png`,
    });
    const register = vi
      .mocked(registerDraftInputs)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const saved = {
      'workspace-a:studio': {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'saved A',
        attachments: [reference(stored)],
      },
      'workspace-b:remaster': {
        ...DEFAULT_GENERATION_CONFIG,
        prompt: 'saved B',
        attachments: [
          {
            ...reference(stored),
            sourceUrl: `/library/fixture/.studio/references/imports/${legacy}.jpg`,
          },
        ],
      },
    };
    let reads = 0;
    let writes = 0;
    vi.mocked(get)
      .mockReset()
      .mockImplementation(async (key) => {
        if (key !== 'generation-drafts') return undefined;
        if (++reads === 1) throw new Error('read blocked');
        return saved;
      });
    vi.mocked(set)
      .mockReset()
      .mockImplementation(async (key) => {
        if (key === 'generation-drafts' && ++writes === 1) throw new Error('quota');
      });
    const prepare = (config: ImageGenerationConfig) => config;
    const { result, unmount } = renderHook(() =>
      useScopedGenerationDraft('workspace-c:studio', prepare),
    );
    await waitFor(() => expect(result.current[4].error).toContain('could not be read'));
    act(() =>
      result.current[1]((config) => ({
        ...config,
        prompt: 'new C',
        attachments: [
          reference(fresh),
          { ...reference('private'), localPath: 'X:/private/image.png' },
        ],
      })),
    );
    await act(async () => result.current[4].retry());
    expect(result.current[4].error).toContain('could not be saved');
    expect(result.current[0].prompt).toBe('new C');
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(register).toHaveBeenCalledTimes(3));
    const initial = register.mock.calls[0]![0];
    expect(initial).toEqual({
      profile: 'fixture',
      slot: expect.any(String),
      revision: 1,
      references: [stored, `imports/${legacy}.jpg`],
    });
    expect(register.mock.calls[1]![0]).toEqual(initial);
    expect(register.mock.calls[2]![0]).toEqual({
      ...initial,
      revision: 2,
      references: [stored, fresh, `imports/${legacy}.jpg`],
    });
    await act(async () => result.current[4].retry());
    expect(set).toHaveBeenLastCalledWith(
      'generation-drafts',
      expect.objectContaining({
        ...saved,
        'workspace-c:studio': expect.objectContaining({ prompt: 'new C' }),
      }),
    );
    expect(result.current[4].error).toBeNull();
    expect(register).toHaveBeenLastCalledWith({ ...initial, revision: 2, references: null });
    unmount();
  });

  it('keeps the same references while other fields change, so effects that write the draft can stop', async () => {
    vi.mocked(get).mockReset().mockResolvedValue(undefined);
    const prepare = (config: ImageGenerationConfig) => config;
    const { result, unmount } = renderHook(() =>
      useScopedGenerationDraft('workspace-a:studio', prepare),
    );
    await waitFor(() => expect(result.current[3]).toBe(true));
    const reference = { id: 'reference', name: 'reference', dataUrl: '', strength: 1 };
    for (const attachments of [[], [reference]]) {
      act(() => result.current[1]((config) => ({ ...config, attachments })));
      const { attachments: before } = result.current[0];
      act(() => result.current[1]((config) => ({ ...config, recipeParams: {} })));
      expect(result.current[0].attachments).toBe(before);
    }
    unmount();
  });
});
