// Helper files (ADR 0021). A helper is an Agent Skills `SKILL.md`: YAML front matter with `name` and
// `description`, Cozy fields as flat strings in `metadata` (`cozy-title`, `cozy-packs`,
// `cozy-categories`, `cozy-workflows`, `cozy-wildcards`), and a Markdown body with `## Brief`.
// `allowed-tools`, `scripts/` and any other field are ignored: a helper is text, never code.
import { isRecord } from '../types';
import {
  HELPER_MAX_BODY_TOKENS,
  HELPER_MAX_PACK_BODY_TOKENS,
  HELPER_MAX_BRIEF_WORDS,
  HELPER_MAX_DESCRIPTION_CHARS,
  HELPER_MAX_PER_SOURCE,
  HELPER_MAX_RECIPE_CHARS,
  HELPER_MAX_RECIPES,
} from './limits';
import type { Helper, HelperLinks, HelperSourceKind } from './types';

export const HELPER_FILE_NAME = 'SKILL.md';
export const HELPER_LIST_FILE_SCHEMA_VERSION = 1;

/** The standard's name rule: lower case letters, digits and single hyphens, 1 to 64 characters. */
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_LINKS = 100;

/** Tokens estimated as characters / 4; no tokenizer dependency. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function isHelperName(value: string): boolean {
  return value.length >= 1 && value.length <= 64 && NAME.test(value);
}

function unquote(value: string): string {
  const text = value.trim();
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'"))
    return text.slice(1, -1).replace(/''/g, "'");
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"'))
    return text
      .slice(1, -1)
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\(["\\])/g, '$1');
  // A plain scalar ends at ` #` (a YAML comment).
  return text.replace(/\s+#.*$/, '');
}

const indentOf = (line: string) => line.length - line.trimStart().length;

type FrontMatterValue = string | string[] | Record<string, string>;

/**
 * Reads the YAML subset skills use: `key: value` scalars (plain or quoted), `>` and `|` block
 * scalars, `- item` lists, and one level of nested `key: value` maps (`metadata`). Anything else
 * is ignored rather than refused, so an ordinary skill still imports.
 */
export function parseFrontMatter(text: string): Record<string, FrontMatterValue> {
  const lines = text.split(/\r?\n/);
  const result: Record<string, FrontMatterValue> = {};
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    const match = /^([A-Za-z0-9_-]+):(?:\s+(.*))?$/.exec(line);
    index += 1;
    if (!match || indentOf(line) > 0) continue;
    const key = match[1]!;
    const rest = (match[2] ?? '').trim();
    const block: string[] = [];
    while (index < lines.length && (lines[index]!.trim() === '' || indentOf(lines[index]!) > 0)) {
      block.push(lines[index]!);
      index += 1;
    }
    while (block.length && block[block.length - 1]!.trim() === '') block.pop();
    if (/^[>|][+-]?$/.test(rest)) {
      const minIndent = Math.min(
        ...block.filter((item) => item.trim()).map(indentOf),
        Number.MAX_SAFE_INTEGER,
      );
      const body = block.map((item) => item.slice(Math.min(minIndent, indentOf(item))));
      result[key] = rest.startsWith('|')
        ? body.join('\n').trim()
        : body
            .join('\n')
            .split(/\n\s*\n/)
            .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
            .join('\n')
            .trim();
      continue;
    }
    if (rest) {
      if (rest.startsWith('[') && rest.endsWith(']'))
        result[key] = rest
          .slice(1, -1)
          .split(',')
          .map((item) => unquote(item))
          .filter(Boolean);
      else result[key] = unquote(rest);
      continue;
    }
    const items = block.filter((item) => item.trim());
    if (items.length && items.every((item) => item.trim().startsWith('- '))) {
      result[key] = items.map((item) => unquote(item.trim().slice(2)));
      continue;
    }
    const map: Record<string, string> = {};
    for (const item of items) {
      const pair = /^\s+([A-Za-z0-9_.-]+):(?:\s+(.*))?$/.exec(item);
      if (pair) map[pair[1]!] = unquote(pair[2] ?? '');
    }
    result[key] = map;
  }
  return result;
}

/** Splits `---` front matter from the body; null when the file has none. */
export function splitFrontMatter(text: string): { frontMatter: string; body: string } | null {
  const source = text.replace(/^﻿/, '');
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  return match ? { frontMatter: match[1]!, body: source.slice(match[0].length) } : null;
}

/** `## Heading` sections of a Markdown body, by lower-case heading. */
export function markdownSections(body: string): Map<string, string> {
  const sections = new Map<string, string>();
  let heading: string | null = null;
  let lines: string[] = [];
  let fence = false;
  const flush = () => {
    if (heading !== null && !sections.has(heading)) sections.set(heading, lines.join('\n').trim());
  };
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const match = fence ? null : /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) {
      flush();
      heading = match[1]!.trim().toLowerCase();
      lines = [];
    } else lines.push(line);
  }
  flush();
  return sections;
}

/** One prompt pattern per line of `## Recipes`; list markers and wrapping backticks drop. */
export function recipeLines(section: string | undefined): string[] {
  if (!section) return [];
  const result: string[] = [];
  let fence = false;
  for (const raw of section.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      continue;
    }
    let line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('>')) continue;
    line = line.replace(/^(?:[-*+]|\d+[.)])\s+/, '').trim();
    const code = /^`([^`]+)`[.,;]?$/.exec(line);
    if (code) line = code[1]!.trim();
    if (!line || line.length > HELPER_MAX_RECIPE_CHARS) continue;
    result.push(line);
    if (result.length >= HELPER_MAX_RECIPES) break;
  }
  return result;
}

/** A comma list from a `metadata` string (or a YAML list), trimmed, without duplicates. */
export function commaList(value: unknown, lower = false): string[] {
  const items = Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : typeof value === 'string'
      ? value.split(',')
      : [];
  return [
    ...new Set(
      items
        .map((item) => item.trim().slice(0, 200))
        .filter(Boolean)
        .map((item) => (lower ? item.toLowerCase() : item)),
    ),
  ].slice(0, MAX_LINKS);
}

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

export interface HelperSourceRef {
  id: string;
  kind: HelperSourceKind;
  version: string | null;
  /** The style pack id of a pack source: its helpers apply to its own pack. */
  packId?: string | null;
}

interface HelperFields {
  name: string;
  description: string;
  title?: string;
  links: HelperLinks;
  wildcards: string[];
  body: string;
}

/** Checks one helper's fields and builds it; a helper over a limit answers a reason. */
export function buildHelper(
  source: HelperSourceRef,
  fields: HelperFields,
  { requireBrief }: { requireBrief: boolean },
): Helper | { reason: string } {
  const { name, body } = fields;
  if (!isHelperName(name))
    return {
      reason: 'The name must be 1 to 64 lower-case letters, digits and single hyphens.',
    };
  const description = fields.description.replace(/\s+/g, ' ').trim();
  if (!description) return { reason: 'The description is missing.' };
  if (description.length > HELPER_MAX_DESCRIPTION_CHARS)
    return { reason: `The description is longer than ${HELPER_MAX_DESCRIPTION_CHARS} characters.` };
  const fullTokens = estimateTokens(body);
  const maxTokens = source.kind === 'pack' ? HELPER_MAX_PACK_BODY_TOKENS : HELPER_MAX_BODY_TOKENS;
  if (fullTokens > maxTokens) return { reason: `The body is longer than ${maxTokens} tokens.` };
  const sections = markdownSections(body);
  const section = sections.get('brief')?.trim() ?? '';
  if (!section && requireBrief) return { reason: 'The helper has no ## Brief section.' };
  if (wordCount(section) > HELPER_MAX_BRIEF_WORDS)
    return { reason: `The Brief is longer than ${HELPER_MAX_BRIEF_WORDS} words.` };
  const brief = section || description;
  const recipes = recipeLines(sections.get('recipes'));
  const packs =
    source.kind === 'pack' && source.packId
      ? [...new Set([source.packId, ...fields.links.packs])]
      : fields.links.packs;
  return {
    id: `${source.id}:${name}`,
    source: source.id,
    sourceKind: source.kind,
    sourceVersion: source.version,
    name,
    title: fields.title?.trim().slice(0, 120) || name.replace(/-/g, ' '),
    description,
    links: { ...fields.links, packs },
    wildcards: fields.wildcards,
    hasBrief: Boolean(section),
    briefTokens: estimateTokens(brief),
    fullTokens,
    recipeCount: recipes.length,
    brief,
    body: body.trim(),
    recipes,
  };
}

/**
 * Reads one `SKILL.md`. `folderName` is the folder the file sits in: the standard requires the
 * `name` to match it. `requireBrief` is false for the user's folder, so an ordinary skill imports
 * and its description serves as the Brief.
 */
export function parseHelperSkill(
  text: string,
  folderName: string,
  source: HelperSourceRef,
  { requireBrief = true }: { requireBrief?: boolean } = {},
): Helper | { reason: string } {
  const split = splitFrontMatter(text);
  if (!split) return { reason: 'SKILL.md has no front matter.' };
  const front = parseFrontMatter(split.frontMatter);
  const name = typeof front.name === 'string' ? front.name.trim() : '';
  if (name !== folderName) return { reason: `The name must match the folder (${folderName}).` };
  const metadata = isRecord(front.metadata) ? (front.metadata as Record<string, string>) : {};
  return buildHelper(
    source,
    {
      name,
      description: typeof front.description === 'string' ? front.description : '',
      title: metadata['cozy-title'],
      links: {
        packs: commaList(metadata['cozy-packs']),
        categories: commaList(metadata['cozy-categories'], true),
        workflows: commaList(metadata['cozy-workflows']),
        presets: [],
      },
      wildcards: commaList(metadata['cozy-wildcards']),
      body: split.body,
    },
    { requireBrief },
  );
}

export interface ParsedHelperFile {
  helpers: Helper[];
  skipped: { path: string; reason: string }[];
}

/**
 * Reads a style pack's compiled `helpers.json`: `{schemaVersion: 1, helpers: [{name, description,
 * title?, links?: {packs?, categories?, workflows?, presets?}, wildcards?, body}]}`. The pack build
 * compiles it from the pack's `SKILL.md` folders; `links.presets` come from presets that name the
 * helper. Pack helpers need a Brief.
 */
export function parseHelperListFile(
  value: unknown,
  source: HelperSourceRef,
): ParsedHelperFile | { error: string } {
  if (!isRecord(value) || value.schemaVersion !== HELPER_LIST_FILE_SCHEMA_VERSION)
    return { error: 'The helper file needs schemaVersion 1.' };
  if (!Array.isArray(value.helpers)) return { error: 'The helper file needs a helpers array.' };
  const helpers: Helper[] = [];
  const skipped: ParsedHelperFile['skipped'] = [];
  value.helpers.forEach((raw, position) => {
    const label = isRecord(raw) && typeof raw.name === 'string' ? raw.name : `helpers[${position}]`;
    if (!isRecord(raw) || typeof raw.name !== 'string' || typeof raw.body !== 'string') {
      skipped.push({ path: label, reason: 'A helper needs a name and a body.' });
      return;
    }
    if (helpers.some((helper) => helper.name === raw.name)) {
      skipped.push({ path: label, reason: 'Another helper has the same name.' });
      return;
    }
    if (helpers.length >= HELPER_MAX_PER_SOURCE) {
      skipped.push({ path: label, reason: `More than ${HELPER_MAX_PER_SOURCE} helpers.` });
      return;
    }
    const links = isRecord(raw.links) ? raw.links : {};
    const built = buildHelper(
      source,
      {
        name: raw.name,
        description: typeof raw.description === 'string' ? raw.description : '',
        title: typeof raw.title === 'string' ? raw.title : undefined,
        links: {
          packs: commaList(links.packs),
          categories: commaList(links.categories, true),
          workflows: commaList(links.workflows),
          presets: commaList(links.presets),
        },
        wildcards: commaList(raw.wildcards),
        body: raw.body,
      },
      { requireBrief: true },
    );
    if ('reason' in built) skipped.push({ path: label, reason: built.reason });
    else helpers.push(built);
  });
  return { helpers, skipped };
}
