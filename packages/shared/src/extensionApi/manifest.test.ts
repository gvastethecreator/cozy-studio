import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCodeExtensionManifest } from './manifest';

type Manifest = Record<string, unknown> & { code: Record<string, unknown> };
const readFixture = (id: string) =>
  JSON.parse(
    readFileSync(
      new URL(
        `../../../../apps/local-server/test-fixtures/extensions/${id}/extension.json`,
        import.meta.url,
      ),
      'utf8',
    ),
  ) as Manifest;
const fixture = readFixture('example.fixture-ext');
const workflowFixture = readFixture('example.fixture-workflow');
const [poster] = (workflowFixture.code.contributes as { workflows: Record<string, unknown>[] })
  .workflows;

const withCode = (patch: Record<string, unknown>, base: Manifest = fixture) => ({
  ...base,
  code: { ...base.code, ...patch },
});
const withWorkflow = (patch: Record<string, unknown>, code: Record<string, unknown> = {}) =>
  withCode({ ...code, contributes: { workflows: [{ ...poster, ...patch }] } }, workflowFixture);

describe('parseCodeExtensionManifest', () => {
  it('accepts the fixture extensions', () => {
    expect(parseCodeExtensionManifest(fixture)).toMatchObject({ ok: true });
    expect(parseCodeExtensionManifest(workflowFixture)).toMatchObject({ ok: true });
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
    ['workflows without their permission', withWorkflow({}, { permissions: [] }), 'permission'],
    [
      'a workflow id of another extension',
      withWorkflow({ recipeId: 'example.other/poster' }),
      'example.fixture-workflow/<name>',
    ],
    [
      'an MCP workflow without a server',
      withWorkflow({}, { server: undefined, ui: { entry: 'ui/index.js', mode: 'module' } }),
      'must be ui-only',
    ],
  ])('refuses %s', (_label, manifest, issue) => {
    const parsed = parseCodeExtensionManifest(manifest);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.issues.join('; ')).toContain(issue);
  });
});
