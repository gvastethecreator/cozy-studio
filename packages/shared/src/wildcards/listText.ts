import { WILDCARD_MAX_ENTRIES_PER_LIST, WILDCARD_MAX_ENTRY_CHARS } from './limits';
import type { WildcardEntry } from './types';

const WEIGHT = /^(\d+(?:\.\d+)?)::(.*)$/s;

export interface ParsedListText {
  entries: WildcardEntry[];
  /** Lines dropped because they were too long or had a weight of 0. */
  skipped: number;
  /** More lines than one list may hold; the first ones are kept. */
  truncated: boolean;
}

/**
 * One entry per line. A BOM is dropped; blank lines and lines that start with `#` are ignored (a
 * `#` inside a line is kept). `3::mullet` gives the entry weight 3; the default is 1.
 */
export function parseListText(text: string): ParsedListText {
  const entries: WildcardEntry[] = [];
  let skipped = 0;
  let truncated = false;
  for (const rawLine of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const weighted = WEIGHT.exec(line);
    const weight = weighted ? Number(weighted[1]) : 1;
    const entry = (weighted ? weighted[2] : line).trim();
    if (!entry || entry.length > WILDCARD_MAX_ENTRY_CHARS || !(weight > 0)) {
      skipped += 1;
      continue;
    }
    if (entries.length >= WILDCARD_MAX_ENTRIES_PER_LIST) {
      truncated = true;
      break;
    }
    entries.push({ text: entry, weight });
  }
  return { entries, skipped, truncated };
}

/** The text the list hash is computed from: one `weight::entry` per line. */
export function normalizedListText(entries: readonly WildcardEntry[]): string {
  return entries.map((entry) => `${entry.weight}::${entry.text}`).join('\n');
}
