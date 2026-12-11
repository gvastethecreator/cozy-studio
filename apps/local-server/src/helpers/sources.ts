// Helper sources (ADR 0021): the user's `Helpers/<name>/SKILL.md` folders, a style pack's compiled
// `files.helpers`, and an enabled code extension's `code.contributes.helpers`. Studio reads the
// files and never starts a process; `scripts/` and other files in a helper folder are ignored.
import { readdirSync, readFileSync, statSync, type Stats } from 'node:fs';
import path from 'node:path';
import {
  HELPER_MAX_FILE_BYTES,
  HELPER_MAX_PER_SOURCE,
} from '../../../../packages/shared/src/helpers/limits';
import {
  HELPER_FILE_NAME,
  parseHelperListFile,
  parseHelperSkill,
  type HelperSourceRef,
} from '../../../../packages/shared/src/helpers/skillFile';
import type { Helper, HelperSourceKind } from '../../../../packages/shared/src/helpers/types';
import type { ExtensionStore } from '../extensionStore';

export const HELPERS_FOLDER_NAME = 'Helpers';
export const USER_HELPER_SOURCE = 'user';

export interface HelperSkip {
  /** The helper folder or file, relative to its source. */
  path: string;
  reason: string;
}

export interface HelperSourceScan {
  id: string;
  kind: HelperSourceKind;
  title: string;
  version: string | null;
  /** The style pack id of a pack source. */
  packId: string | null;
  /** Pack order: lower first. */
  order: number;
  helpers: Helper[];
  skipped: HelperSkip[];
}

function safeStat(target: string): Stats | null {
  try {
    return statSync(target);
  } catch {
    return null;
  }
}

function helperFolders(dir: string) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

/** Changes when a helper folder or its `SKILL.md` is added, removed or edited. */
export function helperFolderSignature(dir: string): string {
  return helperFolders(dir)
    .map((name) => {
      const stat = safeStat(path.join(dir, name, HELPER_FILE_NAME));
      return `${name}|${stat?.mtimeMs ?? 0}|${stat?.size ?? 0}`;
    })
    .join('\n');
}

/**
 * Reads `<Studio Data Folder>/Helpers/<name>/SKILL.md`. A user helper may lack `## Brief` (an
 * ordinary skill): its description serves as the Brief.
 */
export function scanUserHelpers(dir: string): HelperSourceScan {
  const source: HelperSourceRef = { id: USER_HELPER_SOURCE, kind: 'user', version: null };
  const helpers: Helper[] = [];
  const skipped: HelperSkip[] = [];
  for (const name of helperFolders(dir)) {
    const file = path.join(dir, name, HELPER_FILE_NAME);
    const stat = safeStat(file);
    if (!stat?.isFile()) {
      skipped.push({ path: name, reason: `The folder has no ${HELPER_FILE_NAME}.` });
      continue;
    }
    if (stat.size > HELPER_MAX_FILE_BYTES) {
      skipped.push({ path: name, reason: `${HELPER_FILE_NAME} is larger than 256 KiB.` });
      continue;
    }
    if (helpers.length >= HELPER_MAX_PER_SOURCE) {
      skipped.push({ path: name, reason: `More than ${HELPER_MAX_PER_SOURCE} helpers.` });
      continue;
    }
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      skipped.push({ path: name, reason: `${HELPER_FILE_NAME} cannot be read.` });
      continue;
    }
    const parsed = parseHelperSkill(text, name, source, { requireBrief: false });
    if ('reason' in parsed) skipped.push({ path: name, reason: parsed.reason });
    else helpers.push(parsed);
  }
  return {
    id: USER_HELPER_SOURCE,
    kind: 'user',
    title: 'My helpers',
    version: null,
    packId: null,
    order: 0,
    helpers,
    skipped,
  };
}

/** An enabled code extension's contributed helper files, as the extension host reads them. */
export interface CodeExtensionHelperFiles {
  extensionId: string;
  title: string;
  version: string;
  files: { path: string; text: string | null; issue: string | null }[];
}

export interface ExtensionHelperReader {
  /** Changes when an extension with helpers is installed, removed, enabled, disabled or updated. */
  signature(): Promise<string>;
  read(): Promise<{ sources: HelperSourceScan[]; packAliases: Map<string, string> }>;
}

function decode(buffer: Buffer | null, file: string) {
  if (!buffer) return { text: null, issue: `${file} is missing.` };
  if (buffer.byteLength > HELPER_MAX_FILE_BYTES)
    return { text: null, issue: `${file} is larger than 256 KiB.` };
  return { text: buffer.toString('utf8'), issue: null };
}

function packSource(
  manifest: { id: string; version: string; title: string },
  packId: string,
  title: string,
  order: number,
  file: string,
  read: { text: string | null; issue: string | null },
): HelperSourceScan {
  const base = {
    id: manifest.id,
    kind: 'pack' as const,
    title,
    version: manifest.version,
    packId,
    order,
  };
  if (read.text === null)
    return { ...base, helpers: [], skipped: [{ path: file, reason: read.issue ?? '' }] };
  let value: unknown;
  try {
    value = JSON.parse(read.text.replace(/^﻿/, ''));
  } catch {
    return { ...base, helpers: [], skipped: [{ path: file, reason: 'The file is not JSON.' }] };
  }
  const parsed = parseHelperListFile(value, {
    id: manifest.id,
    kind: 'pack',
    version: manifest.version,
    packId,
  });
  if ('error' in parsed)
    return { ...base, helpers: [], skipped: [{ path: file, reason: parsed.error }] };
  return { ...base, helpers: parsed.helpers, skipped: parsed.skipped };
}

function extensionSource(files: CodeExtensionHelperFiles, order: number): HelperSourceScan {
  const helpers: Helper[] = [];
  const skipped: HelperSkip[] = [];
  const ref: HelperSourceRef = { id: files.extensionId, kind: 'extension', version: files.version };
  for (const file of files.files) {
    const folder = file.path.split('/').slice(-2, -1)[0] ?? '';
    if (file.text === null) {
      skipped.push({ path: file.path, reason: file.issue ?? `${file.path} is missing.` });
      continue;
    }
    const parsed = parseHelperSkill(file.text, folder, ref, { requireBrief: false });
    if ('reason' in parsed) skipped.push({ path: file.path, reason: parsed.reason });
    else if (helpers.some((helper) => helper.name === parsed.name))
      skipped.push({ path: file.path, reason: 'Another helper has the same name.' });
    else helpers.push(parsed);
  }
  return {
    id: files.extensionId,
    kind: 'extension',
    title: files.title,
    version: files.version,
    packId: null,
    order,
    helpers,
    skipped,
  };
}

export function createExtensionHelperReader({
  store,
  codeFiles,
}: {
  store: ExtensionStore;
  /** Enabled code extensions' helper files; absent when the extension host is not running. */
  codeFiles?: () => Promise<CodeExtensionHelperFiles[]>;
}): ExtensionHelperReader {
  async function packs() {
    const { extensions } = await store.list();
    return extensions;
  }
  return {
    async signature() {
      const parts = (await packs()).map(
        ({ manifest }) => `${manifest.id}@${manifest.version}:${manifest.files.helpers ?? ''}`,
      );
      const code = codeFiles ? await codeFiles().catch(() => []) : [];
      for (const file of code) parts.push(`code:${file.extensionId}@${file.version}`);
      return parts.join('\n');
    },
    async read() {
      const sources: HelperSourceScan[] = [];
      const packAliases = new Map<string, string>();
      let position = 0;
      for (const { manifest } of await packs()) {
        const packId = manifest.stylePack.id;
        packAliases.set(manifest.id, packId);
        packAliases.set(packId, manifest.id);
        const file = manifest.files.helpers;
        if (!file) continue;
        const buffer = await store.readFile(manifest.id, file).catch(() => null);
        sources.push(
          packSource(
            manifest,
            packId,
            manifest.stylePack.displayTitle ?? manifest.stylePack.name ?? manifest.title,
            manifest.stylePack.displayOrder ?? 1_000 + position,
            file,
            decode(buffer, file),
          ),
        );
        position += 1;
      }
      const code = codeFiles ? await codeFiles().catch(() => []) : [];
      code.forEach((files, index) => sources.push(extensionSource(files, 100_000 + index)));
      return { sources, packAliases };
    },
  };
}
