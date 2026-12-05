import { describe, expect, it } from 'vitest';
import { redactForTelemetry } from './redaction';

describe('redactForTelemetry', () => {
  it('redacts sensitive fields and bearer credentials recursively', () => {
    const result = redactForTelemetry({
      headers: { Authorization: 'Bearer sample' },
      nested: { apiKey: 'example-personal-key', message: 'safe' },
    });

    expect(result).toEqual({
      headers: { Authorization: '[REDACTED]' },
      nested: { apiKey: '[REDACTED]', message: 'safe' },
    });
  });

  it('replaces large binary data with metadata', () => {
    const result = redactForTelemetry('data:image/png;base64,AAA');
    expect(result).toBe('[BINARY_DATA_REDACTED length=25]');
  });
});
