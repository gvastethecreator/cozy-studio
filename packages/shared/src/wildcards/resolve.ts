import {
  WILDCARD_COMBINATION_JOB_LIMIT,
  WILDCARD_MAX_DEPTH,
  WILDCARD_MAX_RESOLVED_CHARS,
  WILDCARD_MAX_TOKENS,
} from './limits';
import { mulberry32 } from './rng';
import { escapePromptText, isPlainToken, parsePrompt, serializeToken } from './syntax';
import {
  INLINE_CHOICE_LIST,
  VARIABLE_REUSE_LIST,
  type WildcardEntry,
  type WildcardFolderLookup,
  type WildcardIssue,
  type WildcardList,
  type WildcardLookup,
  type WildcardPick,
  type WildcardResolveResult,
  type WildcardToken,
} from './types';

/** The hash a pick records when its list is missing (a pinned token keeps working without it). */
export const MISSING_LIST_HASH = '0000000000000000';

/** Past this many combinations the count stops growing; the batch is far over its job limit. */
const COMBINATION_COUNT_CAP = 1_000_000;
const JOIN = ', ';

class ResolveStop extends Error {
  constructor(readonly issue: WildcardIssue) {
    super(issue.reason);
  }
}

function weightedPick<T extends { weight: number }>(
  entries: readonly T[],
  random: () => number,
): T {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = random() * total;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1]!;
}

function tokenListName(token: WildcardToken) {
  const name = token.source ? `${token.source}:${token.path}` : token.path;
  return token.folder ? `${name}/*` : name;
}

/** The entries a token draws from, each with the list it belongs to. */
interface PoolEntry extends WildcardEntry {
  list: WildcardList;
}

function poolOf(token: WildcardToken, lookup: WildcardLookup, folder?: WildcardFolderLookup) {
  const lists = token.folder ? (folder?.(token) ?? []) : [lookup(token)].filter((list) => list);
  const pool: PoolEntry[] = [];
  for (const list of lists as WildcardList[])
    for (const entry of list.entries) pool.push({ ...entry, list });
  return { lists: lists as WildcardList[], pool };
}

export interface WildcardCombinations {
  /** Choice points of the prompt itself, in order; `radices[i]` is how many ways point `i` can go. */
  radices: number[];
  /** The number of combinations, at most 1,000,000. */
  count: number;
  /** True when `count` is over what one batch may hold (16 jobs). */
  tooMany: boolean;
}

/**
 * The combinations of a prompt: every unpinned `@{list}` and `@{$name=list}` of the prompt itself
 * multiplies by its entries, a folder token by the entries of all its lists, and an inline `{a|b}`
 * by its options. Weights do not matter, and multi-picks, reuses and anything inside entries stay
 * random per job. A missing list counts as one way; resolving reports it.
 */
export function countCombinations(
  template: string,
  { lookup, folder }: { lookup: WildcardLookup; folder?: WildcardFolderLookup },
): WildcardCombinations {
  const radices: number[] = [];
  let count = 1;
  for (const segment of parsePrompt(template)) {
    if (segment.type === 'text') continue;
    let radix = 1;
    if (segment.type === 'choice') radix = segment.options.length;
    else {
      const { token } = segment;
      if (!token.reuse && token.value === null && token.min === 1 && token.max === 1)
        radix = Math.max(1, poolOf(token, lookup, folder).pool.length);
    }
    radices.push(radix);
    count = Math.min(count * radix, COMBINATION_COUNT_CAP);
  }
  return { radices, count, tooMany: count > WILDCARD_COMBINATION_JOB_LIMIT };
}

/** Which way each choice point goes for combination `index` (the first point changes slowest). */
function combinationDigits(radices: readonly number[], index: number): number[] {
  const digits = new Array<number>(radices.length).fill(0);
  let rest = index;
  for (let point = radices.length - 1; point >= 0; point -= 1) {
    digits[point] = rest % radices[point]!;
    rest = Math.floor(rest / radices[point]!);
  }
  return digits;
}

/** One mixed-radix order across independently parsed inputs. A field boundary
 * cannot complete a token or escape in another field. */
export function instructionPlan(
  templates: string[],
  options: Pick<ResolveOptions, 'lookup' | 'folder'>,
) {
  const sizes = templates.map((template) => countCombinations(template, options).count);
  const count = sizes.reduce((product, size) => Math.min(COMBINATION_COUNT_CAP, product * size), 1);
  return {
    count,
    tooMany: count > WILDCARD_COMBINATION_JOB_LIMIT,
    resolve(seed: number, index: number, combination?: number) {
      const digits = combination === undefined ? null : combinationDigits(sizes, combination);
      return templates.map((template, i) =>
        resolvePrompt(template, {
          ...options,
          seed: (seed + Math.imul(i, 0x9e3779b9)) >>> 0,
          index,
          combination: digits?.[i],
        }),
      );
    },
  };
}

export interface ResolveOptions {
  lookup: WildcardLookup;
  /** Finds the lists below a folder for `@{folder/*}`; without it a folder token has no lists. */
  folder?: WildcardFolderLookup;
  seed: number;
  index?: number;
  /**
   * Take combination `combination` of the prompt's choice points instead of picking them at random
   * (the every-combination mode). Everything else still picks with the seed.
   */
  combination?: number;
}

/**
 * Resolve every token of a prompt with a seeded generator: item `index` of a batch uses
 * `seed + index`, so the same seed, index and lists give the same picks. Pinned tokens keep their
 * value; entries may hold tokens (up to depth 6); `@{$name=list}` binds a pick that `@{$name}`
 * repeats; `@{list*2}` takes different entries; `@{folder/*}` picks from every list of a folder;
 * `{a|b}` picks an option. A missing list is a `wildcard_unknown` issue; a cycle, a chain deeper
 * than 6, an unbound variable, more than 200 tokens or a result over the prompt limit is a
 * `wildcard_invalid` issue. With issues, `text` is not usable.
 */
export function resolvePrompt(
  template: string,
  { lookup, folder, seed, index = 0, combination }: ResolveOptions,
): WildcardResolveResult {
  const random = mulberry32((seed + index) >>> 0);
  const picks: WildcardPick[] = [];
  const missing = new Set<string>();
  const variables = new Map<string, string>();
  const digits =
    combination === undefined
      ? null
      : combinationDigits(countCombinations(template, { lookup, folder }).radices, combination);
  let point = 0;
  let tokenCount = 0;

  const countToken = () => {
    tokenCount += 1;
    if (tokenCount > WILDCARD_MAX_TOKENS)
      throw new ResolveStop({
        code: 'wildcard_invalid',
        reason: `The prompt uses more than ${WILDCARD_MAX_TOKENS} wildcard tokens.`,
      });
  };

  const guardDepth = (depth: number, list: string) => {
    if (depth >= WILDCARD_MAX_DEPTH)
      throw new ResolveStop({
        code: 'wildcard_invalid',
        list,
        reason: `Wildcard lists nest deeper than ${WILDCARD_MAX_DEPTH} levels at ${list}.`,
      });
  };

  const resolveToken = (
    token: WildcardToken,
    depth: number,
    stack: string[],
    forced: number | null,
  ): string => {
    countToken();
    if (token.reuse) {
      const bound = variables.get(token.variable!);
      if (bound === undefined)
        throw new ResolveStop({
          code: 'wildcard_invalid',
          reason: `The variable $${token.variable} is used before @{$${token.variable}=list} defines it.`,
        });
      picks.push({
        token: token.raw,
        list: VARIABLE_REUSE_LIST,
        sourceVersion: null,
        listHash: MISSING_LIST_HASH,
        value: bound,
        depth,
      });
      return bound;
    }
    const bind = (value: string) => {
      if (token.variable) variables.set(token.variable, value);
      return value;
    };
    const { lists, pool } = poolOf(token, lookup, folder);
    const first = lists[0] ?? null;
    const name = first && !token.folder ? first.id : tokenListName(token);
    if (token.value !== null) {
      picks.push({
        token: token.raw,
        list: name,
        sourceVersion: first?.sourceVersion ?? null,
        listHash: first?.listHash ?? MISSING_LIST_HASH,
        value: token.value,
        ...(first?.tags && { asTag: true }),
        depth,
      });
      return bind(token.value);
    }
    if (!lists.length) {
      missing.add(name);
      return token.raw;
    }
    guardDepth(depth, name);
    if (!pool.length)
      throw new ResolveStop({
        code: 'wildcard_invalid',
        list: name,
        reason: `The wildcard list ${name} has no entries.`,
      });
    const wanted =
      token.min === token.max
        ? token.min
        : token.min + Math.floor(random() * (token.max - token.min + 1));
    const single = token.min === 1 && token.max === 1;
    const remaining = [...pool];
    const chosen: PoolEntry[] = [];
    for (let taken = 0; taken < Math.min(wanted, pool.length); taken += 1) {
      const entry =
        forced !== null && single && taken === 0
          ? remaining[forced]!
          : weightedPick(remaining, random);
      chosen.push(entry);
      remaining.splice(remaining.indexOf(entry), 1);
    }
    const lead = chosen[0]?.list ?? first!;
    const pick: WildcardPick = {
      token: token.raw,
      list: lead.id,
      sourceVersion: lead.sourceVersion,
      listHash: lead.listHash,
      value: '',
      depth,
    };
    picks.push(pick);
    const selections = chosen.map((entry) => {
      if (stack.includes(entry.list.id))
        throw new ResolveStop({
          code: 'wildcard_invalid',
          list: entry.list.id,
          reason: `Wildcard lists call each other: ${[...stack, entry.list.id].join(' → ')}.`,
        });
      const previous = picks.length;
      const value = resolveText(entry.text, depth + 1, [...stack, entry.list.id]);
      // A template must never opt a nested list into tags on its behalf.
      return {
        list: entry.list.id,
        sourceVersion: entry.list.sourceVersion,
        listHash: entry.list.listHash,
        value,
        ...(entry.list.tags && previous === picks.length && { asTag: true as const }),
      };
    });
    if (!single) pick.selections = selections;
    else if (selections[0]?.asTag) pick.asTag = true;
    pick.value = bind(selections.map((entry) => entry.value).join(JOIN));
    return pick.value;
  };

  const resolveChoice = (
    options: readonly { weight: number; text: string }[],
    raw: string,
    depth: number,
    stack: string[],
    forced: number | null,
  ): string => {
    countToken();
    guardDepth(depth, 'an inline choice');
    const option = forced !== null ? options[forced]! : weightedPick(options, random);
    const pick: WildcardPick = {
      token: raw,
      list: INLINE_CHOICE_LIST,
      sourceVersion: null,
      listHash: MISSING_LIST_HASH,
      value: '',
      depth,
    };
    picks.push(pick);
    pick.value = resolveText(option.text, depth + 1, stack);
    return pick.value;
  };

  const resolveText = (text: string, depth: number, stack: string[]): string =>
    parsePrompt(text)
      .map((segment) => {
        if (segment.type === 'text') return segment.text;
        const forced = depth === 0 && digits ? (digits[point++] ?? null) : null;
        return segment.type === 'choice'
          ? resolveChoice(segment.options, segment.raw, depth, stack, forced)
          : resolveToken(segment.token, depth, stack, forced);
      })
      .join('');

  try {
    const text = resolveText(template, 0, []);
    if (missing.size)
      return {
        text,
        picks,
        issues: [...missing].map((list) => ({
          code: 'wildcard_unknown',
          list,
          reason: `Unknown wildcard list: ${list}.`,
        })),
      };
    if (text.length > WILDCARD_MAX_RESOLVED_CHARS)
      return {
        text,
        picks,
        issues: [
          {
            code: 'wildcard_invalid',
            reason: `The resolved prompt is longer than ${WILDCARD_MAX_RESOLVED_CHARS} characters.`,
          },
        ],
      };
    return { text, picks, issues: [] };
  } catch (error) {
    if (error instanceof ResolveStop) return { text: template, picks, issues: [error.issue] };
    throw error;
  }
}

/**
 * The template with each prompt-level token pinned to the value it took ("Same picks"). A plain
 * token becomes `@{list=value}`; a variable, a folder, a multi-pick or an inline choice becomes the
 * text it made. Null when the picks do not match the template's tokens.
 */
export function pinPicks(
  template: string,
  picks: readonly Pick<WildcardPick, 'token' | 'value' | 'depth'>[],
): string | null {
  const topLevel = picks.filter((pick) => pick.depth === 0);
  let next = 0;
  let out = '';
  for (const segment of parsePrompt(template)) {
    if (segment.type === 'text') {
      out += segment.raw;
      continue;
    }
    const pick = topLevel[next];
    if (!pick || pick.token !== segment.raw) return null;
    next += 1;
    out +=
      segment.type === 'token' && isPlainToken(segment.token)
        ? serializeToken({ ...segment.token, value: pick.value })
        : escapePromptText(pick.value);
  }
  return next === topLevel.length ? out : null;
}
