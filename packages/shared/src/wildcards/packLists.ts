// Wildcard lists that travel inside an extension (ADR 0021): a style pack's `files.wildcards` or a
// code extension's `code.contributes.wildcards`. One compiled JSON file, read and never written.
import { isRecord } from '../types';
import {
  WILDCARD_MAX_ENTRIES_PER_LIST,
  WILDCARD_MAX_ENTRIES_PER_SOURCE,
  WILDCARD_MAX_ENTRY_CHARS,
  WILDCARD_MAX_LISTS_PER_SOURCE,
} from './limits';
import { normalizeListId } from './syntax';
import type { WildcardEntry, WildcardListKind, WildcardListLinks } from './types';

export const WILDCARD_LIST_FILE_SCHEMA_VERSION = 1;

const WEIGHT = /^(\d+(?:\.\d+)?)::(.*)$/s;
const MAX_LINKS = 200;

/** One list of an extension's wildcard file, checked and normalized. */
export interface ParsedExtensionWildcardList {
  path: string;
  title: string;
  description: string | null;
  kind: WildcardListKind;
  entries: WildcardEntry[];
  links: WildcardListLinks;
  /** The list opts into automatic tags (used by a later release). */
  tags: boolean;
}

export interface ParsedExtensionWildcardFile {
  lists: ParsedExtensionWildcardList[];
  /** Lists or entries left out, with the reason; `path` is the list path or `lists[n]`. */
  skipped: { path: string; reason: string }[];
}

function readEntry(value: unknown): WildcardEntry | null {
  if (typeof value === 'string') {
    const weighted = WEIGHT.exec(value.trim());
    const text = (weighted ? weighted[2] : value).trim();
    const weight = weighted ? Number(weighted[1]) : 1;
    return text && text.length <= WILDCARD_MAX_ENTRY_CHARS && weight > 0 ? { text, weight } : null;
  }
  if (!isRecord(value) || typeof value.text !== 'string') return null;
  const text = value.text.trim();
  const weight = value.weight === undefined ? 1 : Number(value.weight);
  return text && text.length <= WILDCARD_MAX_ENTRY_CHARS && Number.isFinite(weight) && weight > 0
    ? { text, weight }
    : null;
}

function readWords(value: unknown): string[] {
  return Array.isArray(value)
    ? [
        ...new Set(
          value
            .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
            .map((item) => item.trim().slice(0, 120)),
        ),
      ].slice(0, MAX_LINKS)
    : [];
}

/**
 * Reads `{schemaVersion: 1, lists: [{path, title?, description?, kind?, entries, links?, tags?}]}`.
 * Entries are strings (`3::text` sets a weight) or `{text, weight}`. A list or entry over a limit
 * is left out with a reason; an unknown schema answers an error and no lists.
 */
export function parseExtensionWildcardFile(
  value: unknown,
): ParsedExtensionWildcardFile | { error: string } {
  if (!isRecord(value) || value.schemaVersion !== WILDCARD_LIST_FILE_SCHEMA_VERSION)
    return { error: 'The wildcard file needs schemaVersion 1.' };
  if (!Array.isArray(value.lists)) return { error: 'The wildcard file needs a lists array.' };
  const lists: ParsedExtensionWildcardList[] = [];
  const skipped: ParsedExtensionWildcardFile['skipped'] = [];
  const seen = new Set<string>();
  let total = 0;
  value.lists.forEach((raw, position) => {
    const label = `lists[${position}]`;
    if (!isRecord(raw) || typeof raw.path !== 'string') {
      skipped.push({ path: label, reason: 'A list needs a path.' });
      return;
    }
    const path = normalizeListId(raw.path);
    if (!path || path.split('/').some((part) => !part || part === '.' || part === '..')) {
      skipped.push({ path: label, reason: 'The list path is not valid.' });
      return;
    }
    if (seen.has(path)) {
      skipped.push({ path, reason: 'Another list has the same path.' });
      return;
    }
    if (lists.length >= WILDCARD_MAX_LISTS_PER_SOURCE) {
      skipped.push({ path, reason: `More than ${WILDCARD_MAX_LISTS_PER_SOURCE} lists.` });
      return;
    }
    if (!Array.isArray(raw.entries)) {
      skipped.push({ path, reason: 'The list needs an entries array.' });
      return;
    }
    const entries: WildcardEntry[] = [];
    let dropped = 0;
    for (const item of raw.entries) {
      const entry = readEntry(item);
      if (!entry) dropped += 1;
      else if (entries.length < WILDCARD_MAX_ENTRIES_PER_LIST) entries.push(entry);
      else dropped += 1;
    }
    if (!entries.length) {
      skipped.push({ path, reason: 'The list has no usable entries.' });
      return;
    }
    if (total + entries.length > WILDCARD_MAX_ENTRIES_PER_SOURCE) {
      skipped.push({
        path,
        reason: `More than ${WILDCARD_MAX_ENTRIES_PER_SOURCE} entries in all.`,
      });
      return;
    }
    if (dropped)
      skipped.push({
        path,
        reason: `${dropped} ${dropped === 1 ? 'entry' : 'entries'} left out: empty, longer than ${WILDCARD_MAX_ENTRY_CHARS} characters, a weight of 0, or over the list limit.`,
      });
    total += entries.length;
    seen.add(path);
    const links = isRecord(raw.links) ? raw.links : {};
    lists.push({
      path,
      title:
        typeof raw.title === 'string' && raw.title.trim()
          ? raw.title.trim().slice(0, 120)
          : (path.split('/').pop() ?? path),
      description:
        typeof raw.description === 'string' && raw.description.trim()
          ? raw.description.trim().slice(0, 300)
          : null,
      kind: raw.kind === 'template' ? 'template' : 'list',
      entries,
      links: {
        presets: readWords(links.presets),
        categories: readWords(links.categories).map((category) => category.toLowerCase()),
      },
      tags: raw.tags === true,
    });
  });
  return { lists, skipped };
}
