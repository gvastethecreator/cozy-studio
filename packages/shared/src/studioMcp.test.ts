import { expect, it } from 'vitest';
import { z } from 'zod';
import { referenceImportInput, studioMcpTools } from './studioMcp';

it('advertises MCP patterns without lookaround while preserving name and path validation', () => {
  const unsupported: string[] = [];
  function checkPatterns(node: unknown, path: string) {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'pattern' && typeof value === 'string' && /\(\?(?:=|!|<=|<!)/.test(value)) {
        unsupported.push(`${path}: ${value}`);
      } else {
        checkPatterns(value, `${path}/${key}`);
      }
    }
  }
  // Go MCP clients compile advertised patterns with RE2, which has no lookaround.
  for (const [name, tool] of Object.entries(studioMcpTools)) {
    checkPatterns(z.toJSONSchema(tool.schema, { io: 'input' }), name);
  }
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
