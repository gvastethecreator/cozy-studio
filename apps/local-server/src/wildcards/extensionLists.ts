// Wildcard lists that installed extensions declare (ADR 0021): a style pack's `files.wildcards` and
// an enabled code extension's `code.contributes.wildcards`. Studio reads the files and never starts a
// process for them. Pack names and ids come from the manifests only.
import { WILDCARD_MAX_FILE_BYTES } from '../../../../packages/shared/src/wildcards/limits';
import { parseExtensionWildcardFile } from '../../../../packages/shared/src/wildcards/packLists';
import { wildcardListId } from '../../../../packages/shared/src/wildcards/syntax';
import type { ExtensionStore } from '../extensionStore';
import { listHash, type WildcardSourceScan } from './userCollections';

/** One extension's wildcard file before parsing. */
export interface ExtensionWildcardFile {
  id: string;
  kind: 'pack' | 'extension';
  title: string;
  description: string | null;
  version: string;
  packId: string | null;
  order: number;
  /** The file's text, or null with `issue` when it could not be read. */
  text: string | null;
  issue: string | null;
}

/** An enabled code extension's contributed file, as the extension host reads it. */
export interface CodeExtensionWildcardFile {
  extensionId: string;
  title: string;
  description: string | null;
  version: string;
  text: string | null;
  issue: string | null;
}

export interface ExtensionWildcardReader {
  /** Changes when an extension with lists is installed, removed, enabled, disabled or updated. */
  signature(): Promise<string>;
  read(): Promise<ExtensionWildcardFile[]>;
}

function decode(buffer: Buffer | null, path: string) {
  if (!buffer) return { text: null, issue: `${path} is missing.` };
  if (buffer.byteLength > WILDCARD_MAX_FILE_BYTES)
    return { text: null, issue: `${path} is larger than 1 MiB.` };
  return { text: buffer.toString('utf8'), issue: null };
}

export function createExtensionWildcardReader({
  store,
  codeFiles,
}: {
  store: ExtensionStore;
  /** Enabled code extensions' files; absent when the extension host is not running. */
  codeFiles?: () => Promise<CodeExtensionWildcardFile[]>;
}): ExtensionWildcardReader {
  async function packs() {
    const { extensions } = await store.list();
    return extensions
      .filter(({ manifest }) => manifest.files.wildcards)
      .map(({ manifest }, position) => ({ manifest, position }));
  }
  return {
    async signature() {
      const parts = (await packs()).map(
        ({ manifest }) => `${manifest.id}@${manifest.version}:${manifest.files.wildcards}`,
      );
      const code = codeFiles ? await codeFiles().catch(() => []) : [];
      for (const file of code) parts.push(`code:${file.extensionId}@${file.version}`);
      return parts.join('\n');
    },
    async read() {
      const result: ExtensionWildcardFile[] = [];
      for (const { manifest, position } of await packs()) {
        const file = manifest.files.wildcards!;
        const buffer = await store.readFile(manifest.id, file).catch(() => null);
        result.push({
          id: manifest.id,
          kind: 'pack',
          title: manifest.stylePack.displayTitle ?? manifest.stylePack.name ?? manifest.title,
          description: manifest.stylePack.description || null,
          version: manifest.version,
          packId: manifest.stylePack.id,
          order: manifest.stylePack.displayOrder ?? 1_000 + position,
          ...decode(buffer, file),
        });
      }
      const code = codeFiles ? await codeFiles().catch(() => []) : [];
      code.forEach((file, position) =>
        result.push({
          id: file.extensionId,
          kind: 'extension',
          title: file.title,
          description: file.description,
          version: file.version,
          packId: null,
          order: 100_000 + position,
          text: file.text,
          issue: file.issue,
        }),
      );
      return result;
    },
  };
}

/** Parses each file into a source; a broken file becomes a source with no lists and its reason. */
export function extensionWildcardSources(files: readonly ExtensionWildcardFile[]) {
  return files.map((file): WildcardSourceScan => {
    const base = {
      id: file.id,
      kind: file.kind,
      title: file.title,
      description: file.description,
      version: file.version,
      packId: file.packId,
      order: file.order,
      changedAt: 0,
    };
    if (file.text === null)
      return { ...base, lists: [], skipped: [{ path: file.id, reason: file.issue ?? '' }] };
    let value: unknown;
    try {
      value = JSON.parse(file.text.replace(/^﻿/, ''));
    } catch {
      return { ...base, lists: [], skipped: [{ path: file.id, reason: 'The file is not JSON.' }] };
    }
    const parsed = parseExtensionWildcardFile(value);
    if ('error' in parsed)
      return { ...base, lists: [], skipped: [{ path: file.id, reason: parsed.error }] };
    return {
      ...base,
      lists: parsed.lists.map((list) => ({
        id: wildcardListId(file.id, list.path),
        source: file.id,
        path: list.path,
        title: list.title,
        description: list.description,
        kind: list.kind,
        tags: list.tags,
        entryCount: list.entries.length,
        listHash: listHash(list.entries),
        sourceVersion: file.version,
        links: list.links,
        entries: list.entries,
      })),
      skipped: parsed.skipped,
    };
  });
}
