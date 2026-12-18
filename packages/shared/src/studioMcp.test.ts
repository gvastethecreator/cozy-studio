import { expect, it } from 'vitest';
import { z } from 'zod';
import { advertisedMcpSchema } from './mcpSchemaPatterns';
import { referenceImportInput, studioMcpTools } from './studioMcp';

it('advertises MCP patterns without lookaround while preserving name and path validation', () => {
  // Go MCP clients compile advertised patterns with RE2. Core schemas need no pattern removed.
  const unsupported = Object.entries(studioMcpTools).flatMap(([name, tool]) =>
    advertisedMcpSchema(z.toJSONSchema(tool.schema, { io: 'input' })).dropped.map(
      (entry) => `${name}${entry.path}: ${entry.pattern}`,
    ),
  );
  expect(unsupported).toEqual([]);

  const referenceName = referenceImportInput.shape.name;
  expect(referenceName.safeParse('Character sheet.png').success).toBe(true);
  for (const name of ['', '.', '..', 'folder/name', 'folder\\name', 'a\0b']) {
    expect(referenceName.safeParse(name).success, JSON.stringify(name)).toBe(false);
  }

  const extensionPath = studioMcpTools.studio_extension_json.schema.shape.path;
  expect(extensionPath.safeParse('styles/fixture-a.json').success).toBe(true);
  for (const path of ['/pack.json', '../pack.json', 'a..b.json', 'pack.txt', 'a\\b.json']) {
    expect(extensionPath.safeParse(path).success, path).toBe(false);
  }
});

it('advertises an extension schema without patterns RE2 cannot compile and keeps the original', () => {
  const original = {
    type: 'object',
    properties: {
      slug: { type: 'string', pattern: '^(?!-)[a-z0-9-]+$' },
      code: { type: 'string', pattern: '^[A-Z]{3}$' },
      tags: { type: 'object', patternProperties: { '^(?=t_)\\w+$': { type: 'string' } } },
    },
    default: { slug: { pattern: '(?=a)' } },
  };
  const before = structuredClone(original);
  const { schema, dropped } = advertisedMcpSchema(original);
  expect(dropped.map((entry) => entry.path)).toEqual([
    '/properties/slug/pattern',
    '/properties/tags/patternProperties/^(?=t_)\\w+$',
  ]);
  expect(schema.properties.slug).toEqual({ type: 'string' });
  expect(schema.properties.code.pattern).toBe('^[A-Z]{3}$');
  expect(schema.properties.tags.patternProperties).toEqual({});
  expect(schema.default).toEqual(before.default);
  // The tool still checks calls against its own schema, which keeps every pattern.
  expect(original).toEqual(before);
  expect(new RegExp(original.properties.slug.pattern, 'u').test('-bad')).toBe(false);
});
