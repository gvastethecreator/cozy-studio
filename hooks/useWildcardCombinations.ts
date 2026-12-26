import { useEffect, useRef, useState } from 'react';
import { requestRankContext } from '../packages/shared/src/wildcards/rank';
import { parsePrompt } from '../packages/shared/src/wildcards/syntax';
import { resolveWildcardPrompt } from '../services/studio-api/wildcards';
import { useWildcardLists } from './useWildcardLists';

export interface WildcardCombinationCount {
  /** Images the batch makes; null while Studio counts. */
  count: number | null;
  /** True when a batch cannot hold them. */
  tooMany: boolean;
  /** The most one batch holds. */
  limit: number;
  issue?: string;
}

const COUNTING: WildcardCombinationCount = { count: null, tooMany: false, limit: 0 };
const SETTLE_MS = 200;
const RETRY_MS = 3_000;

/** The part of a prompt that decides the count, so typing plain words does not count again. */
function choicesOf(prompt: string) {
  // `__list__` and `<wildcard:list>` become tokens on the server.
  if (/__|<(?:wildcard|wc):/.test(prompt)) return prompt;
  return parsePrompt(prompt)
    .filter((segment) => segment.type !== 'text')
    .map((segment) => segment.raw)
    .join(' ');
}

/**
 * How many images the every-combination mode makes. The server counts with the expansion that job
 * intake runs, so Generate promises what the batch makes. Null while another mode is on.
 */
export function useWildcardCombinations(
  prompt: string,
  recipeParams: Record<string, unknown> | null | undefined,
  active: boolean,
  instructions: string[] = [],
): WildcardCombinationCount | null {
  const revision = useWildcardLists()?.revision;
  const context = active ? requestRankContext({ recipeParams }) : undefined;
  const key = active
    ? JSON.stringify([choicesOf(prompt), instructions.map(choicesOf), context, revision])
    : null;
  const input = useRef({ prompt, context, instructions });
  input.current = { prompt, context, instructions };
  const [known, setKnown] = useState<(WildcardCombinationCount & { key: string }) | null>(null);

  useEffect(() => {
    if (key === null) return;
    let current = true;
    let timer = 0;
    const count = () =>
      resolveWildcardPrompt({ ...input.current, mode: 'everyCombination' }).then(
        ({ combinations, issues }) => {
          if (current) setKnown({ key, ...combinations, issue: issues[0]?.reason });
        },
        () => {
          if (current) timer = window.setTimeout(count, RETRY_MS);
        },
      );
    timer = window.setTimeout(count, SETTLE_MS);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [key]);

  if (key === null) return null;
  return known?.key === key ? known : COUNTING;
}
