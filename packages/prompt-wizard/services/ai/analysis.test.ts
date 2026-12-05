import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AnalysisPreset,
  MediaType,
  PromptDetailLevel,
  PromptFormat,
  type UploadedMedia,
} from '../../types';
import type { AnalysisExecutionOptions } from '../../domain/analysis/contracts';
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';
import { analyzeMediaContent } from './analysis';

const media: UploadedMedia = {
  name: 'reference.png',
  mimeType: 'image/png',
  type: MediaType.IMAGE,
  previewUrl: '',
  aspectRatio: '1:1',
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
};

const analyze = (execution?: AnalysisExecutionOptions, signal?: AbortSignal, source = media) =>
  analyzeMediaContent(
    source,
    AnalysisPreset.GENERAL,
    '',
    1,
    [PromptFormat.NATURAL],
    [],
    PromptDetailLevel.BALANCED,
    [],
    true,
    null,
    undefined,
    signal,
    undefined,
    undefined,
    true,
    true,
    execution,
  );

beforeEach(() => vi.clearAllMocks());

describe('visual analysis transport selection', () => {
  it('uses a local client and does not invent a provider when no transport is connected', async () => {
    const execute = vi.fn().mockResolvedValue(validVisualAnalysisOutput);
    const result = await analyze({ providerId: 'claude-code', execute });
    expect(result.provenance.providerId).toBe('claude-code');
    expect(result.results).toHaveLength(1);
    expect(execute.mock.calls[0][0]).toMatchObject({
      schemaVersion: 2,
      providerId: 'claude-code',
      image: { mimeType: 'image/png' },
    });
    await expect(analyze(undefined)).rejects.toThrow(/transporte de análisis/);
  });

  it('rejects a local provider output that cannot populate the complete report', async () => {
    await expect(
      analyze({
        providerId: 'codex',
        execute: async () => ({ technicalAnalysis: 'description only' }),
      }),
    ).rejects.toThrow(/campo requerido/);
  });

  it('aborts an uncooperative client promptly and discards its later result', async () => {
    const controller = new AbortController();
    let resolve!: (value: unknown) => void;
    const execute = vi.fn(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const pending = analyze({ providerId: 'claude-code', execute }, controller.signal);
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    resolve(validVisualAnalysisOutput);
    await Promise.resolve();
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('does not start an already cancelled request or send a video MIME type to an image-only client', async () => {
    const controller = new AbortController();
    controller.abort();
    const execute = vi.fn();
    await expect(
      analyze({ providerId: 'codex', execute }, controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    await expect(
      analyze({ providerId: 'codex', execute }, undefined, { ...media, mimeType: 'video/mp4' }),
    ).rejects.toThrow(/no admite video/);
    expect(execute).not.toHaveBeenCalled();
  });
});
