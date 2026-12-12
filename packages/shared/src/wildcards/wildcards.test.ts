import { describe, expect, it } from 'vitest';
import {
  convertForeignTokens,
  hasWildcardPath,
  countCombinations,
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

  it('parses variables, multi-picks, folders and inline choices', () => {
    const segments = parsePrompt(
      '@{$hero=heroes/knights*1-3} and @{$hero}, @{head/*}, @{user.a:x/y*2}, {2::red|blue} \\{no|no\\} {plain} @{bad*0}',
    );
    const tokens = segments.flatMap((segment) => (segment.type === 'token' ? [segment.token] : []));
    expect(
      tokens.map(({ variable, reuse, folder, path, min, max }) => ({
        variable,
        reuse,
        folder,
        path,
        min,
        max,
      })),
    ).toEqual([
      { variable: 'hero', reuse: false, folder: false, path: 'heroes/knights', min: 1, max: 3 },
      { variable: 'hero', reuse: true, folder: false, path: '', min: 1, max: 1 },
      { variable: null, reuse: false, folder: true, path: 'head', min: 1, max: 1 },
      { variable: null, reuse: false, folder: false, path: 'x/y', min: 2, max: 2 },
    ]);
    const choices = segments.flatMap((segment) => (segment.type === 'choice' ? [segment] : []));
    expect(choices.map((choice) => choice.options)).toEqual([
      [
        { weight: 2, text: 'red' },
        { weight: 1, text: 'blue' },
      ],
    ]);
    expect(segments.map((segment) => segment.raw).join('')).toContain('{plain} @{bad*0}');
    expect(tokens.map(serializeToken)).toEqual([
      '@{$hero=heroes/knights*1-3}',
      '@{$hero}',
      '@{head/*}',
      '@{user.a:x/y*2}',
    ]);
    expect(promptTokens('{@{a/b}|x}').map((token) => token.path)).toEqual(['a/b']);
  });

  it('converts foreign tokens only for indexed lists and folders', () => {
    const known = new Map([
      ['head/haircuts', true],
      ['my_list', true],
    ]);
    const result = convertForeignTokens(
      'a __head/haircuts__, __my_list__, __missing__ and <wildcard:head/haircuts> ' +
        '__Head/*__ __head__ __hea/*__ __head/haircuts/*__',
      (path, folder) => hasWildcardPath(known, path, folder),
    );
    expect(result).toEqual({
      text:
        'a @{head/haircuts}, @{my_list}, __missing__ and @{head/haircuts} ' +
        '@{head/*} __head__ __hea/*__ __head/haircuts/*__',
      converted: 4,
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

  it('binds variables, takes several entries, reads folders and inline choices', () => {
    const colors = list('look/colors', ['red', 'blue', 'green', 'gold']);
    const moods = list('look/moods', ['calm', 'wild']);
    const lookup = lookupOf(colors, moods);
    const folder = (ref: { path: string }) =>
      [colors, moods].filter((item) => item.path.startsWith(`${ref.path}/`));
    const options = { lookup, folder, seed: 11 };

    const bound = resolvePrompt('@{$c=look/colors}, again @{$c}, @{$c}', options);
    expect(bound.issues).toEqual([]);
    const [first, second, third] = bound.text.split(/, (?:again )?/);
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(resolvePrompt('@{$late}', options).issues[0]!.reason).toContain('used before');

    const many = resolvePrompt('@{look/colors*3}', options).text.split(', ');
    expect(new Set(many).size).toBe(3);
    const ranged = new Set(
      Array.from(
        { length: 12 },
        (_, index) =>
          resolvePrompt('@{look/colors*1-3}', { ...options, index }).text.split(', ').length,
      ),
    );
    expect([...ranged].every((size) => size >= 1 && size <= 3)).toBe(true);
    expect(ranged.size).toBeGreaterThan(1);

    const wide = new Set(
      Array.from(
        { length: 30 },
        (_, index) => resolvePrompt('@{look/*}', { ...options, index }).text,
      ),
    );
    expect(
      [...wide].every((text) => [...colors.entries, ...moods.entries].some((e) => e.text === text)),
    ).toBe(true);
    expect([...wide].some((text) => moods.entries.some((e) => e.text === text))).toBe(true);
    expect(resolvePrompt('@{nope/*}', options).issues[0]).toMatchObject({
      code: 'wildcard_unknown',
      list: 'nope/*',
    });

    const choice = resolvePrompt('a {9::red|blue} cup {x|}', options);
    expect(choice.issues).toEqual([]);
    expect(choice.text).toMatch(/^a (red|blue) cup (x|)$/);
    expect(choice.picks.map((pick) => pick.list)).toEqual(['{inline}', '{inline}']);
    const pinned = pinPicks('a {9::red|blue} cup @{$c=look/colors*2}', [
      { token: '{9::red|blue}', value: 'red', depth: 0 },
      { token: '@{$c=look/colors*2}', value: 'gold, blue', depth: 0 },
    ]);
    expect(pinned).toBe('a red cup gold, blue');
  });

  it('counts combinations and gives each job its own', () => {
    const colors = list('look/colors', ['red', 'blue', 'green']);
    const lookup = lookupOf(colors);
    const template = '{day|night} @{look/colors} @{look/colors=red} @{look/colors*2}';
    const counted = countCombinations(template, { lookup });
    expect(counted).toMatchObject({ count: 6, tooMany: false, radices: [2, 3, 1, 1] });
    const seen = new Set(
      Array.from({ length: 6 }, (_, combination) => {
        const result = resolvePrompt(template, { lookup, seed: 5, combination });
        expect(result.issues).toEqual([]);
        return result.text.split(' ').slice(0, 2).join(' ');
      }),
    );
    expect(seen.size).toBe(6);
    expect(
      countCombinations('@{look/colors} @{look/colors} @{look/colors} {a|b}', { lookup }),
    ).toMatchObject({ count: 54, tooMany: true });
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
