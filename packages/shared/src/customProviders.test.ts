import { describe, expect, it } from 'vitest';
import {
  customProviderIdFromLabel,
  customProviderPixelSize,
  validateCustomProviderDescriptor,
} from './customProviders';

const base = {
  schemaVersion: 1,
  id: 'custom.fixture',
  kind: 'openai-images',
  label: 'Fixture server',
  baseUrl: 'http://127.0.0.1:8080/v1/',
  model: 'fixture-model',
  auth: { type: 'bearer' },
  tasks: ['image_generation'],
};

function issuesFor(patch: Record<string, unknown>) {
  const result = validateCustomProviderDescriptor({ ...base, ...patch });
  return result.ok ? [] : result.issues.map((issue) => issue.field);
}

describe('custom provider descriptor', () => {
  it('fills defaults and normalizes a loopback descriptor', () => {
    const result = validateCustomProviderDescriptor(base);
    expect(result).toMatchObject({
      ok: true,
      warnings: [],
      descriptor: {
        baseUrl: 'http://127.0.0.1:8080/v1',
        models: ['fixture-model'],
        capabilities: { maxOutputCount: 1, imageSizes: ['1K'], aspectRatios: ['1:1'] },
        request: { sizeMode: 'pixels', responseFormat: 'b64_json', extraInput: {} },
        limits: { concurrency: 1, timeoutSeconds: 180 },
      },
    });
  });

  it('keeps keys out of URLs and plain http off the internet', () => {
    expect(issuesFor({ baseUrl: 'http://images.example.com/v1' })).toEqual(['baseUrl']);
    expect(issuesFor({ baseUrl: 'https://user:key@images.example.com/v1' })).toEqual(['baseUrl']);
    expect(issuesFor({ baseUrl: 'https://images.example.com/v1?key=1' })).toEqual(['baseUrl']);
    const lan = validateCustomProviderDescriptor({ ...base, baseUrl: 'http://192.168.1.20:8080' });
    expect(lan.ok && lan.warnings.map((warning) => warning.field)).toEqual(['baseUrl']);
  });

  it('rejects mapping-owned input, executor headers and bad ids', () => {
    expect(issuesFor({ request: { extraInput: { prompt: 'x', steps: 4 } } })).toEqual([
      'request.extraInput',
    ]);
    expect(issuesFor({ auth: { type: 'header', headerName: 'Content-Type' } })).toEqual([
      'auth.headerName',
    ]);
    expect(issuesFor({ id: 'openai' })).toEqual(['id']);
    expect(customProviderIdFromLabel('  Local Flux Server! ')).toBe('custom.local-flux-server');
  });

  it('maps ratio and size to pixels', () => {
    expect(customProviderPixelSize('16:9', '1K')).toBe('1024x576');
    expect(customProviderPixelSize('2:3', '2K')).toBe('1344x2048');
  });
});
