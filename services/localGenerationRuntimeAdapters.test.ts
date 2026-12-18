import { describe, expect, it } from 'vitest';
import {
  isGenerationCancellationError,
  throwIfGenerationAborted,
  toGenerationDataUrl,
} from './localGenerationRuntimeAdapters';

describe('localGenerationRuntimeAdapters', () => {
  it('throws AbortError when signal is already aborted', () => {
    const controller = new AbortController();
    controller.abort();

    expect(() => throwIfGenerationAborted(controller.signal)).toThrow(
      'Operation cancelled by user',
    );
  });

  it('detects cancellation by error name, not by message words', () => {
    const abort = Object.assign(new Error('Operation cancelled by user'), { name: 'AbortError' });
    expect(isGenerationCancellationError(abort)).toBe(true);
    expect(isGenerationCancellationError(new Error('regular failure'))).toBe(false);
    expect(isGenerationCancellationError(new Error('Provider subscription cancelled'))).toBe(false);
  });

  it('returns data urls unchanged', async () => {
    const dataUrl = 'data:image/png;base64,AAAA';
    await expect(toGenerationDataUrl(dataUrl)).resolves.toBe(dataUrl);
  });
});
