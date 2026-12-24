import { parsePrompt } from '../wildcards/syntax';

export interface ArtistDescription {
  name: string;
  description: string;
}

function plain(value: unknown, limit: number) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= limit &&
    value === value.trim() &&
    !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)
  );
}

export function validArtistDescriptions(value: unknown): value is ArtistDescription[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 8 &&
    value.every(
      (item) =>
        item &&
        Object.keys(item).length === 2 &&
        plain(item.name, 100) &&
        plain(item.description, 300),
    ) &&
    new Set(value.map((item) => item.name)).size === value.length
  );
}

/** Only call on individual pack fields, before joining them with any user text. */
export function describeArtists(entries: ArtistDescription[] | undefined) {
  if (!validArtistDescriptions(entries)) return (text: string) => text;
  const byName = new Map(entries.map(({ name, description }) => [name, description]));
  const names = [...byName.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()[\]\\]/g, '\\$&'))
    .join('|');
  const word = String.raw`[\p{L}\p{M}\p{N}_]`;
  const pattern = new RegExp(
    String.raw`__(?:[^\n]*?)__|<(?:wildcard|wc):[^<>\s]+>|(?<!${word})(${names})(?:['’]s)?(?!${word})`,
    'gu',
  );
  return (text: string) =>
    parsePrompt(text)
      .map(({ type, raw }) =>
        type === 'text' ? raw.replace(pattern, (match, name) => byName.get(name) ?? match) : raw,
      )
      .join('');
}
