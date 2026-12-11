// Prompt token syntax (ADR 0021): `@{path}`, `@{source:path}`, `@{path=value}` and `\@{` for a
// literal `@{`. The prompt string holds the tokens; nothing else stores them.
import type { PromptSegment, WildcardListRef, WildcardToken } from './types';

const TOKEN =
  /@\{(?:([A-Za-z0-9][A-Za-z0-9._-]*):)?([\p{L}\p{N}_\-./\\ ]+)(?:=((?:\\.|[^\\}\n])*))?\}/uy;
const ESCAPE = '\\@{';
const FOREIGN_UNDERSCORE = /__([\p{L}\p{N}][\p{L}\p{N}_\-./\\ ]*?)__/gu;
const FOREIGN_ANGLE = /<(?:wildcard|wc):([^<>\s]+)>/g;

/**
 * A list path as Studio compares it: lowercase, `\` as `/`, spaces as `-`, no `.txt`, no empty
 * folder parts. `Head\Hair Cuts.txt` becomes `head/hair-cuts`. Empty when nothing is left.
 */
export function normalizeListId(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\\/g, '/')
    .replace(/\.txt$/, '')
    .split('/')
    .map((part) => part.trim().replace(/\s+/g, '-'))
    .filter(Boolean)
    .join('/');
}

export function normalizeSourceId(raw: string): string {
  return raw.trim().toLowerCase();
}

function unescapeValue(raw: string) {
  return raw.replace(/\\(.)/g, '$1');
}

function escapeValue(value: string) {
  return value.replace(/\s*\n\s*/g, ' ').replace(/[\\}]/g, (char) => `\\${char}`);
}

/** The token text for a list, pinned when `value` is a string. */
export function serializeToken(ref: WildcardListRef & { value?: string | null }): string {
  const source = ref.source ? `${ref.source}:` : '';
  const value = typeof ref.value === 'string' ? `=${escapeValue(ref.value)}` : '';
  return `@{${source}${ref.path}${value}}`;
}

/** `<source>:<path>`, the id the index and the recipe use. */
export function wildcardListId(source: string, path: string) {
  return `${source}:${path}`;
}

/** Splits `<source>:<path>`; a bare path has no source. */
export function parseWildcardListId(id: string): WildcardListRef | null {
  const colon = id.indexOf(':');
  const source = colon > 0 ? normalizeSourceId(id.slice(0, colon)) : null;
  const path = normalizeListId(colon > 0 ? id.slice(colon + 1) : id);
  return path ? { source, path } : null;
}

/** Text and token segments; every character of `text` belongs to exactly one segment. */
export function parsePrompt(text: string): PromptSegment[] {
  const segments: PromptSegment[] = [];
  let textStart = 0;
  let plain = '';
  const flushText = (end: number) => {
    if (end > textStart)
      segments.push({
        type: 'text',
        raw: text.slice(textStart, end),
        text: plain,
        start: textStart,
        end,
      });
    plain = '';
  };
  let index = 0;
  while (index < text.length) {
    if (text.startsWith(ESCAPE, index)) {
      plain += '@{';
      index += ESCAPE.length;
      continue;
    }
    if (text.startsWith('@{', index)) {
      TOKEN.lastIndex = index;
      const match = TOKEN.exec(text);
      const path = match ? normalizeListId(match[2]) : '';
      if (match && path) {
        flushText(index);
        const end = index + match[0].length;
        const token: WildcardToken = {
          raw: match[0],
          source: match[1] ? normalizeSourceId(match[1]) : null,
          path,
          value: match[3] === undefined ? null : unescapeValue(match[3]).trim(),
        };
        segments.push({ type: 'token', raw: match[0], token, start: index, end });
        index = end;
        textStart = end;
        continue;
      }
    }
    plain += text[index];
    index += 1;
  }
  flushText(text.length);
  return segments;
}

/** The tokens of a prompt, in order. */
export function promptTokens(text: string): WildcardToken[] {
  return parsePrompt(text).flatMap((segment) => (segment.type === 'token' ? [segment.token] : []));
}

/** True when the prompt has a token or an escaped `\@{`, so intake has something to resolve. */
export function hasWildcardSyntax(text: string): boolean {
  return text.includes('@{');
}

/**
 * Converts `__path__` (A1111, Dynamic Prompts, ComfyUI, Fooocus) and `<wildcard:path>` /
 * `<wc:path>` (SwarmUI) into `@{path}`, but only for lists that exist; other text stays as written.
 */
export function convertForeignTokens(
  text: string,
  isKnownList: (path: string) => boolean,
): { text: string; converted: number } {
  let converted = 0;
  const replace = (match: string, raw: string) => {
    const path = normalizeListId(raw);
    if (!path || !isKnownList(path)) return match;
    converted += 1;
    return serializeToken({ source: null, path });
  };
  const next = text.replace(FOREIGN_UNDERSCORE, replace).replace(FOREIGN_ANGLE, replace);
  return { text: next, converted };
}
