import { describe, expect, it } from 'vitest';
import {
  convertForeignTokens,
  normalizeListId,
  parseExtensionWildcardFile,
  parseListText,
  parsePrompt,
  pinPicks,
  promptTokens,
  resolvePrompt,
  seedFromString,
  serializeToken,
  type WildcardList,
  type WildcardLookup,
} from './index';

function list(path: string, entries: string[], source = 'user.fixture-lists'): WildcardList {
  return {
    id: `${source}:${path}`,
    source,
    path,
    title: path,
    description: null,
    kind: 'list',
    entryCount: entries.length,
    listHash: 'abcdef0123456789',
    sourceVersion: null,
    entries: entries.map((text) => ({ text, weight: 1 })),
  };
}

function lookupOf(...lists: WildcardList[]): WildcardLookup {
  return (ref) =>
    lists.find((item) => item.path === ref.path && (!ref.source || ref.source === item.source)) ??
    null;
}

describe('wildcard syntax', () => {
  it('parses tokens, sources, pinned values and escapes', () => {
    const segments = parsePrompt(
      'a @{Head\\Hair Cuts} and @{user.my-lists:lighting/setups} with @{head/haircuts=a \\} mullet} \\@{kept}',
    );
    const tokens = segments.flatMap((segment) => (segment.type === 'token' ? [segment.token] : []));
    expect(tokens.map(({ source, path, value }) => ({ source, path, value }))).toEqual([
      { source: null, path: 'head/hair-cuts', value: null },
      { source: 'user.my-lists', path: 'lighting/setups', value: null },
      { source: null, path: 'head/haircuts', value: 'a } mullet' },
    ]);
    expect(segments.at(-1)).toMatchObject({ type: 'text', raw: ' \\@{kept}', text: ' @{kept}' });
    expect(segments.map((segment) => segment.raw).join('')).toContain('\\@{kept}');
    expect(promptTokens('an email@{ } or @ alone')).toEqual([]);
    expect(serializeToken({ source: 'user.a', path: 'x/y', value: 'b}c' })).toBe(
      '@{user.a:x/y=b\\}c}',
    );
    expect(normalizeListId('  Head\\Hair Cuts.txt ')).toBe('head/hair-cuts');
  });

  it('converts foreign tokens only for lists that exist', () => {
    const known = new Set(['head/haircuts', 'my_list']);
    const result = convertForeignTokens(
      'a __head/haircuts__, __my_list__, __missing__ and <wildcard:head/haircuts>',
      (path) => known.has(path),
    );
    expect(result).toEqual({
      text: 'a @{head/haircuts}, @{my_list}, __missing__ and @{head/haircuts}',
      converted: 3,
    });
  });

  it('reads list text: BOM, comments, weights and long lines', () => {
    const parsed = parseListText(
      `﻿# comment\n\nmullet\r\n3::buzz cut\n#fff stays? no\ncolor #fff\n0::never\n${'x'.repeat(301)}`,
    );
    expect(parsed.entries).toEqual([
      { text: 'mullet', weight: 1 },
      { text: 'buzz cut', weight: 3 },
      { text: 'color #fff', weight: 1 },
    ]);
    expect(parsed.skipped).toBe(2);
  });

  it('reads an extension wildcard file and skips unsafe or duplicate lists', () => {
    const parsed = parseExtensionWildcardFile({
      schemaVersion: 1,
      lists: [
        {
          path: 'Subjects/Harbor',
          entries: ['2::a pier', { text: 'a buoy', weight: 3 }, ''],
          links: { presets: ['FPA-001'], categories: ['Ink'] },
        },
        { path: '../escape', entries: ['x'] },
        { path: 'subjects/harbor', entries: ['again'] },
      ],
    });
    if ('error' in parsed) throw new Error(parsed.error);
    expect(parsed.lists).toHaveLength(1);
    expect(parsed.lists[0]).toMatchObject({
      path: 'subjects/harbor',
      entries: [
        { text: 'a pier', weight: 2 },
        { text: 'a buoy', weight: 3 },
      ],
      links: { presets: ['FPA-001'], categories: ['ink'] },
    });
    expect(parsed.skipped.map((skip) => skip.reason.split(':')[0])).toEqual([
      '1 entry left out',
      'The list path is not valid.',
      'Another list has the same path.',
    ]);
    expect(parseExtensionWildcardFile({ schemaVersion: 2, lists: [] })).toHaveProperty('error');
  });
});

describe('resolvePrompt', () => {
  const haircuts = list('head/haircuts', ['mullet', 'bob', 'buzz cut', 'braids', 'mohawk']);
  const knights = list('heroes/knights', [
    'a knight with @{head/haircuts}',
    'a squire with @{head/haircuts}',
  ]);

  it('gives the same picks for the same seed and index, and new picks per index', () => {
    const lookup = lookupOf(haircuts);
    const template = 'portrait, @{head/haircuts}';
    const first = resolvePrompt(template, { lookup, seed: seedFromString('batch-abc'), index: 0 });
    const again = resolvePrompt(template, { lookup, seed: seedFromString('batch-abc'), index: 0 });
    expect(again).toEqual(first);
    expect(first.issues).toEqual([]);
    const values = new Set(
      Array.from(
        { length: 8 },
        (_, index) => resolvePrompt(template, { lookup, seed: 7, index }).picks[0]!.value,
      ),
    );
    expect(values.size).toBeGreaterThan(1);
  });

  it('keeps pinned values, resolves nesting, and pins picks back for Same picks', () => {
    const lookup = lookupOf(haircuts, knights);
    const template = '@{heroes/knights}, hair @{head/haircuts=bob}';
    const result = resolvePrompt(template, { lookup, seed: 3 });
    expect(result.issues).toEqual([]);
    expect(result.text).toMatch(/^a (knight|squire) with \S.*, hair bob$/);
    expect(result.picks.map((pick) => pick.depth)).toEqual([0, 1, 0]);
    const pinned = pinPicks(template, result.picks)!;
    expect(resolvePrompt(pinned, { lookup: () => null, seed: 99 }).text).toBe(result.text);
  });

  it('reports unknown lists and cycles without hanging', () => {
    expect(
      resolvePrompt('a @{missing/list}', { lookup: lookupOf(haircuts), seed: 1 }).issues,
    ).toEqual([
      {
        code: 'wildcard_unknown',
        list: 'missing/list',
        reason: 'Unknown wildcard list: missing/list.',
      },
    ]);
    const loop = lookupOf(list('a', ['@{b}']), list('b', ['@{a}']));
    const cycle = resolvePrompt('@{a}', { lookup: loop, seed: 1 });
    expect(cycle.issues[0]).toMatchObject({ code: 'wildcard_invalid' });
    expect(cycle.issues[0]!.reason).toContain('→');
  });
});
