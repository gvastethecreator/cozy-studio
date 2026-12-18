import { serverText, type ServerText } from '../../../../packages/shared/src/serverMessages';
// Save prompt as template (ADR 0021): the one place Studio writes a user collection. It appends the
// prompt as one line to `<collection>/templates/saved.txt` and marks that list a template in
// `collection.json`. It never rewrites, removes or reorders anything the user wrote.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  WILDCARD_MAX_ENTRIES_PER_LIST,
  WILDCARD_MAX_ENTRY_CHARS,
  WILDCARD_MAX_FILE_BYTES,
} from '../../../../packages/shared/src/wildcards/limits';
import { parseListText } from '../../../../packages/shared/src/wildcards/listText';
import { isRecord } from '../../../../packages/shared/src/types';
import { collectionSlug } from './userCollections';

export const SAVED_TEMPLATE_LIST = 'templates/saved';
export const DEFAULT_TEMPLATE_COLLECTION = 'My Wildcards';
const TITLE = 'Saved templates';

export type SaveTemplateResult =
  | {
      ok: true;
      source: string;
      list: string;
      id: string;
      created: boolean;
      entryCount: number;
    }
  | { ok: false; status: 400 | 404 | 409; code: string; error: string; errorText: ServerText };

function fail(
  status: 400 | 404 | 409,
  code: string,
  error: string,
  errorText: ServerText,
): SaveTemplateResult {
  return { ok: false, status, code, error, errorText };
}

/** One entry line: a prompt is one line, and a leading `#` or `3::` must not read as syntax. */
function entryLine(text: string) {
  return /^#|^\d+(?:\.\d+)?::/.test(text) ? `1::${text}` : text;
}

function findCollectionFolder(wildcardsDir: string, wanted: string): string | null {
  const slug = collectionSlug(wanted.replace(/^user\./i, ''));
  if (!slug || !existsSync(wildcardsDir)) return null;
  const match = readdirSync(wildcardsDir, { withFileTypes: true }).find(
    (entry) =>
      entry.isDirectory() && !entry.name.startsWith('.') && collectionSlug(entry.name) === slug,
  );
  return match ? path.join(wildcardsDir, match.name) : null;
}

/**
 * Appends `prompt` to the saved-templates list of a user collection (the named one, or
 * "My Wildcards", created on first use). A prompt the list already holds is not added twice.
 */
export function saveTemplateEntry(
  wildcardsDir: string,
  input: { prompt: string; collection?: string | null },
): SaveTemplateResult {
  const text = input.prompt.replace(/\s*\n\s*/g, ' ').trim();
  if (!text)
    return fail(
      400,
      'wildcard_template_empty',
      'The template is empty.',
      serverText('wildcard.empty'),
    );
  if (text.length > WILDCARD_MAX_ENTRY_CHARS)
    return fail(
      400,
      'wildcard_template_too_long',
      `A template holds up to ${WILDCARD_MAX_ENTRY_CHARS} characters; this prompt has ${text.length}.`,
      serverText('wildcard.long', { max: WILDCARD_MAX_ENTRY_CHARS, length: text.length }),
    );
  const named = input.collection?.trim();
  let folder = named ? findCollectionFolder(wildcardsDir, named) : null;
  if (named && !folder)
    return fail(
      404,
      'wildcard_collection_unknown',
      `No wildcard collection named ${named}.`,
      serverText('wildcard.absent'),
    );
  folder ??=
    findCollectionFolder(wildcardsDir, DEFAULT_TEMPLATE_COLLECTION) ??
    path.join(wildcardsDir, DEFAULT_TEMPLATE_COLLECTION);
  const slug = collectionSlug(path.basename(folder));
  const source = `user.${slug}`;
  const file = path.join(folder, ...SAVED_TEMPLATE_LIST.split('/')) + '.txt';
  const optionsFile = path.join(folder, 'collection.json');

  let options: Record<string, unknown> = {};
  if (existsSync(optionsFile)) {
    try {
      const value: unknown = JSON.parse(readFileSync(optionsFile, 'utf8').replace(/^﻿/, ''));
      if (!isRecord(value)) throw new Error('not an object');
      options = value;
    } catch {
      return fail(
        409,
        'wildcard_collection_invalid',
        `${path.basename(folder)}/collection.json cannot be read, so Studio did not change it.`,
        serverText('wildcard.corrupt'),
      );
    }
  }
  const existing = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (Buffer.byteLength(existing) > WILDCARD_MAX_FILE_BYTES - 1024)
    return fail(
      409,
      'wildcard_list_full',
      'The saved templates list is full.',
      serverText('wildcard.full'),
    );
  const entries = parseListText(existing).entries;
  if (entries.some((entry) => entry.text === text))
    return {
      ok: true,
      source,
      list: SAVED_TEMPLATE_LIST,
      id: `${source}:${SAVED_TEMPLATE_LIST}`,
      created: false,
      entryCount: entries.length,
    };
  if (entries.length >= WILDCARD_MAX_ENTRIES_PER_LIST)
    return fail(
      409,
      'wildcard_list_full',
      'The saved templates list is full.',
      serverText('wildcard.full'),
    );

  mkdirSync(path.dirname(file), { recursive: true });
  const lead = existing && !existing.endsWith('\n') ? '\n' : '';
  writeFileSync(file, `${existing}${lead}${entryLine(text)}\n`);
  const lists = isRecord(options.lists) ? { ...options.lists } : {};
  const current = isRecord(lists[SAVED_TEMPLATE_LIST]) ? lists[SAVED_TEMPLATE_LIST] : {};
  if (current.kind !== 'template' || !current.title) {
    lists[SAVED_TEMPLATE_LIST] = {
      title: TITLE,
      ...current,
      kind: 'template',
    };
    writeFileSync(optionsFile, `${JSON.stringify({ ...options, lists }, null, 2)}\n`);
  }
  return {
    ok: true,
    source,
    list: SAVED_TEMPLATE_LIST,
    id: `${source}:${SAVED_TEMPLATE_LIST}`,
    created: true,
    entryCount: entries.length + 1,
  };
}
