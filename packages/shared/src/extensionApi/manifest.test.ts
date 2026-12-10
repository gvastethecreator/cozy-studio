import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCodeExtensionManifest } from './manifest';

const fixture = JSON.parse(
  readFileSync(
    new URL(
      '../../../../apps/local-server/test-fixtures/extensions/example.fixture-ext/extension.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as Record<string, unknown> & { code: Record<string, unknown> };

const withCode = (patch: Record<string, unknown>) => ({
  ...fixture,
  code: { ...fixture.code, ...patch },
});

describe('parseCodeExtensionManifest', () => {
  it('accepts the fixture extension', () => {
    expect(parseCodeExtensionManifest(fixture)).toMatchObject({ ok: true });
  });

  it.each([
    ['an unknown permission', withCode({ permissions: ['storage', 'secrets'] }), 'subset'],
    [
      'the reserved iframe mode',
      withCode({ ui: { entry: 'ui/index.js', mode: 'iframe' } }),
      'reserved',
    ],
    ['a reserved tool prefix', withCode({ mcpToolPrefix: 'studio_' }), 'reserved by Studio'],
    [
      'a tool outside its prefix',
      withCode({
        tools: [
          { name: 'other_echo', access: 'read', description: 'x', input: 'schemas/echo.json' },
        ],
      }),
      'must start with fixture_',
    ],
    ['a path that escapes the folder', withCode({ server: '../server.js' }), 'relative .js path'],
    [
      'a runtime without its permission',
      withCode({
        runtime: {
          kind: 'llama-server',
          catalog: 'runtime/catalog.json',
          downloadsOnInstall: false,
        },
      }),
      'runtime permission',
    ],
  ])('refuses %s', (_label, manifest, issue) => {
    const parsed = parseCodeExtensionManifest(manifest);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.issues.join('; ')).toContain(issue);
  });
});
