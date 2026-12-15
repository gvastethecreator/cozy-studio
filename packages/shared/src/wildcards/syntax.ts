// Prompt token syntax (ADR 0021): `@{path}`, `@{source:path}`, `@{path=value}`, `@{path*2}` and
// `@{path*1-3}` (several entries), `@{folder/*}` (any list of a folder), `@{$name=path}` and
// `@{$name}` (pick once, reuse), inline `{a|b}` and `{2::a|b}` choices, and `\@{`, `\{`, `\|`,
// `\}` for a literal. The prompt string holds the tokens; nothing else stores them.
import { WILDCARD_MAX_MULTI } from './limits';
import type { PromptSegment, WildcardChoiceOption, WildcardListRef, WildcardToken } from './types';

const ENVELOPE = /@\{((?:\\.|[^\\}\n])*)\}/uy;
const LIST_EXPRESSION =
  /^(?:([A-Za-z0-9][A-Za-z0-9._-]*):)?([\p{L}\p{N}_\-./\\ ]+?)(\/\*)?(?:\*(\d+)(?:-(\d+))?)?$/u;
const VARIABLE_NAME = /^\$([\p{L}\p{N}_-]+)$/u;
const OPTION_WEIGHT = /^(\d+(?:\.\d+)?)::([\s\S]*)$/;
const ESCAPES = ['\\@{', '\\{', '\\|', '\\}'];
const MAX_CHOICE_CHARS = 4_000;
const FOREIGN_UNDERSCORE = /__([\p{L}\p{N}][\p{L}\p{N}_\-./\\ ]*?(?:[/\\]\*)?)__/gu;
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

/** What `serializeToken` writes: a list reference, a pin and the newer token forms. */
export type WildcardTokenParts = WildcardListRef & {
  value?: string | null;
  variable?: string | null;
  reuse?: boolean;
  folder?: boolean;
  min?: number;
  max?: number;
};

/** The token text for a list, pinned when `value` is a string. */
export function serializeToken(ref: WildcardTokenParts): string {
  if (ref.reuse && ref.variable) return `@{$${ref.variable}}`;
  const source = ref.source ? `${ref.source}:` : '';
  const folder = ref.folder ? '/*' : '';
  const min = ref.min ?? 1;
  const max = ref.max ?? min;
  const count = min === 1 && max === 1 ? '' : min === max ? `*${min}` : `*${min}-${max}`;
  const variable = ref.variable ? `$${ref.variable}=` : '';
  const value = typeof ref.value === 'string' ? `=${escapeValue(ref.value)}` : '';
  return `@{${variable}${source}${ref.path}${folder}${count}${value}}`;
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

/** A plain `@{list}` or `@{list=value}`: one entry of one list, nothing else. */
export function isPlainToken(token: WildcardToken): boolean {
  return !token.variable && !token.folder && token.min === 1 && token.max === 1;
}

/**
 * The short text a chip shows: `haircuts`, `haircuts: mullet`, `$hero = knights`, `$hero`,
 * `head/*` and `haircuts ×2` or `haircuts ×1–3`.
 */
export function tokenLabel(token: WildcardToken): string {
  if (token.reuse) return `$${token.variable}`;
  const short = token.path.split('/').at(-1) ?? token.path;
  if (token.value !== null) return `${short}: ${token.value}`;
  const count =
    token.min !== token.max ? ` ×${token.min}–${token.max}` : token.max > 1 ? ` ×${token.max}` : '';
  const name = `${token.folder ? `${token.path}/*` : token.variable ? short : token.path}${count}`;
  return token.variable ? `$${token.variable} = ${name}` : name;
}

/** True when the token reads a list (so the list has to exist): not a reuse, not a pin. */
export function tokenReadsList(token: WildcardToken): boolean {
  return !token.reuse && token.value === null;
}

function parseListExpression(raw: string) {
  const match = LIST_EXPRESSION.exec(raw.trim());
  if (!match) return null;
  const path = normalizeListId(match[2]);
  if (!path) return null;
  const folder = Boolean(match[3]) || (match[4] !== undefined && /[/\\]$/.test(match[2]));
  let min = 1;
  let max = 1;
  if (match[4] !== undefined) {
    min = Number(match[4]);
    max = match[5] === undefined ? min : Number(match[5]);
    if (min > max) [min, max] = [max, min];
    if (max < 1 || max > WILDCARD_MAX_MULTI) return null;
  }
  return { source: match[1] ? normalizeSourceId(match[1]) : null, path, folder, min, max };
}

function parseTokenBody(raw: string, body: string): WildcardToken | null {
  const equals = body.indexOf('=');
  const head = (equals < 0 ? body : body.slice(0, equals)).trim();
  const rest = equals < 0 ? null : body.slice(equals + 1);
  const base = { raw, variable: null, reuse: false, folder: false, min: 1, max: 1 };
  if (head.startsWith('$')) {
    const name = VARIABLE_NAME.exec(head)?.[1];
    if (!name) return null;
    if (rest === null)
      return { ...base, source: null, path: '', value: null, variable: name, reuse: true };
    const list = parseListExpression(rest);
    return list ? { ...base, ...list, value: null, variable: name } : null;
  }
  const list = parseListExpression(head);
  if (!list) return null;
  const value = rest === null ? null : unescapeValue(rest).trim();
  // A pinned token is one fixed value; a folder or a count has nothing to pin.
  if (value !== null && (list.folder || list.max > 1)) return null;
  return { ...base, ...list, value };
}

/**
 * Reads a `{a|b}` choice that starts at `index`. A brace group counts only when it holds a top-level
 * `|`; `@{…}` tokens and nested braces inside the options are kept as option text.
 */
function parseChoiceAt(text: string, index: number) {
  const limit = Math.min(text.length, index + MAX_CHOICE_CHARS);
  const pieces: string[] = [];
  let depth = 0;
  let pieceStart = index + 1;
  for (let at = index; at < limit; at += 1) {
    const char = text[at];
    if (char === '\\') {
      at += 1;
      continue;
    }
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        pieces.push(text.slice(pieceStart, at));
        if (pieces.length < 2) return null;
        const options: WildcardChoiceOption[] = [];
        for (const piece of pieces) {
          const weighted = OPTION_WEIGHT.exec(piece);
          const weight = weighted ? Number(weighted[1]) : 1;
          if (weight > 0) options.push({ weight, text: (weighted ? weighted[2] : piece).trim() });
        }
        return options.length ? { options, end: at + 1 } : null;
      }
    } else if (char === '|' && depth === 1) {
      pieces.push(text.slice(pieceStart, at));
      pieceStart = at + 1;
    }
  }
  return null;
}

/** Text, token and choice segments; every character of `text` belongs to exactly one segment. */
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
    const escape = ESCAPES.find((candidate) => text.startsWith(candidate, index));
    if (escape) {
      plain += escape.slice(1);
      index += escape.length;
      continue;
    }
    if (text.startsWith('@{', index)) {
      ENVELOPE.lastIndex = index;
      const match = ENVELOPE.exec(text);
      const token = match ? parseTokenBody(match[0], match[1]!) : null;
      if (match && token) {
        flushText(index);
        const end = index + match[0].length;
        segments.push({ type: 'token', raw: match[0], token, start: index, end });
        index = end;
        textStart = end;
        continue;
      }
      // A failed token stays text, and its brace never opens an inline choice.
      plain += '@{';
      index += 2;
      continue;
    }
    if (text[index] === '{') {
      const choice = parseChoiceAt(text, index);
      if (choice) {
        flushText(index);
        segments.push({
          type: 'choice',
          raw: text.slice(index, choice.end),
          options: choice.options,
          start: index,
          end: choice.end,
        });
        index = choice.end;
        textStart = index;
        continue;
      }
    }
    plain += text[index];
    index += 1;
  }
  flushText(text.length);
  return segments;
}

/** The tokens of a prompt, in order, the ones inside inline choices included. */
export function promptTokens(text: string): WildcardToken[] {
  return parsePrompt(text).flatMap((segment) => {
    if (segment.type === 'token') return [segment.token];
    if (segment.type === 'choice')
      return segment.options.flatMap((option) => promptTokens(option.text));
    return [];
  });
}

/** True when the prompt has a token, an inline choice or an escape, so intake has something to resolve. */
export function hasWildcardSyntax(text: string): boolean {
  if (text.includes('@{')) return true;
  return text.includes('{') && parsePrompt(text).some((segment) => segment.type === 'choice');
}

/** Escapes `value` so that, as prompt text, it never reads as a token or a choice. */
export function escapePromptText(value: string): string {
  return value.replace(/[{}|]/g, (char) => `\\${char}`);
}

/** Match a normalized list path or a folder with at least one indexed descendant. */
export function hasWildcardPath(
  paths: ReadonlyMap<string, unknown>,
  path: string,
  folder: boolean,
): boolean {
  if (!folder) return paths.has(path);
  const prefix = path + '/';
  for (const key of paths.keys()) if (key.startsWith(prefix)) return true;
  return false;
}

/** Convert foreign list and folder references on paste and intake. Leave unknown paths literal. */
export function convertForeignTokens(
  text: string,
  isKnownPath: (path: string, folder: boolean) => boolean,
  /** Pin every converted token to this source instead of the first source holding the path. */
  source: string | null = null,
): { text: string; converted: number } {
  let converted = 0;
  const replace = (match: string, raw: string) => {
    const folder = /[/\\]\*$/.test(raw);
    const path = normalizeListId(folder ? raw.slice(0, -2) : raw);
    if (!path || !isKnownPath(path, folder)) return match;
    converted += 1;
    return serializeToken({ source, path, folder });
  };
  const next = text.replace(FOREIGN_UNDERSCORE, replace).replace(FOREIGN_ANGLE, replace);
  return { text: next, converted };
}
