import { WILDCARD_MAX_DEPTH, WILDCARD_MAX_RESOLVED_CHARS, WILDCARD_MAX_TOKENS } from './limits';
import { mulberry32 } from './rng';
import { parsePrompt, serializeToken } from './syntax';
import type {
  WildcardEntry,
  WildcardIssue,
  WildcardLookup,
  WildcardPick,
  WildcardResolveResult,
  WildcardToken,
} from './types';

/** The hash a pick records when its list is missing (a pinned token keeps working without it). */
export const MISSING_LIST_HASH = '0000000000000000';

class ResolveStop extends Error {
  constructor(readonly issue: WildcardIssue) {
    super(issue.reason);
  }
}

function weightedPick(entries: readonly WildcardEntry[], random: () => number) {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = random() * total;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll < 0) return entry;
  }
  return entries[entries.length - 1]!;
}

function tokenListName(token: WildcardToken) {
  return token.source ? `${token.source}:${token.path}` : token.path;
}

/**
 * Resolve every token of a prompt with a seeded generator: item `index` of a batch uses
 * `seed + index`, so the same seed, index and lists give the same picks. Pinned tokens keep their
 * value; entries may hold tokens (up to depth 6). A missing list is a `wildcard_unknown` issue; a
 * cycle, a chain deeper than 6, more than 200 tokens or a result over the prompt limit is a
 * `wildcard_invalid` issue. With issues, `text` is not usable.
 */
export function resolvePrompt(
  template: string,
  { lookup, seed, index = 0 }: { lookup: WildcardLookup; seed: number; index?: number },
): WildcardResolveResult {
  const random = mulberry32((seed + index) >>> 0);
  const picks: WildcardPick[] = [];
  const missing = new Set<string>();
  let tokenCount = 0;

  const resolveToken = (token: WildcardToken, depth: number, stack: string[]): string => {
    tokenCount += 1;
    if (tokenCount > WILDCARD_MAX_TOKENS)
      throw new ResolveStop({
        code: 'wildcard_invalid',
        reason: `The prompt uses more than ${WILDCARD_MAX_TOKENS} wildcard tokens.`,
      });
    const list = lookup(token);
    const name = list?.id ?? tokenListName(token);
    if (token.value !== null) {
      picks.push({
        token: token.raw,
        list: name,
        sourceVersion: list?.sourceVersion ?? null,
        listHash: list?.listHash ?? MISSING_LIST_HASH,
        value: token.value,
        depth,
      });
      return token.value;
    }
    if (!list) {
      missing.add(name);
      return token.raw;
    }
    if (stack.includes(list.id))
      throw new ResolveStop({
        code: 'wildcard_invalid',
        list: list.id,
        reason: `Wildcard lists call each other: ${[...stack, list.id].join(' → ')}.`,
      });
    if (depth >= WILDCARD_MAX_DEPTH)
      throw new ResolveStop({
        code: 'wildcard_invalid',
        list: list.id,
        reason: `Wildcard lists nest deeper than ${WILDCARD_MAX_DEPTH} levels at ${list.id}.`,
      });
    if (!list.entries.length)
      throw new ResolveStop({
        code: 'wildcard_invalid',
        list: list.id,
        reason: `The wildcard list ${list.id} has no entries.`,
      });
    const entry = weightedPick(list.entries, random);
    const pick: WildcardPick = {
      token: token.raw,
      list: list.id,
      sourceVersion: list.sourceVersion,
      listHash: list.listHash,
      value: '',
      depth,
    };
    picks.push(pick);
    pick.value = resolveText(entry.text, depth + 1, [...stack, list.id]);
    return pick.value;
  };

  const resolveText = (text: string, depth: number, stack: string[]): string =>
    parsePrompt(text)
      .map((segment) =>
        segment.type === 'text' ? segment.text : resolveToken(segment.token, depth, stack),
      )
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
 * The template with each prompt-level token pinned to the value it took ("Same picks"). Null when
 * the picks do not match the template's tokens.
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
    out += serializeToken({ ...segment.token, value: pick.value });
  }
  return next === topLevel.length ? out : null;
}
