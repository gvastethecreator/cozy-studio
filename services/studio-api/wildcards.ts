import type {
  WildcardEntry,
  WildcardImportResult,
  WildcardListText,
  WildcardSaveInput,
  WildcardSaveResult,
  WildcardIssue,
  WildcardListInfo,
  WildcardListKind,
  WildcardMode,
  WildcardListLinks,
  WildcardPick,
  WildcardRankContext,
  WildcardSourceKind,
  WildcardStarterResult,
} from '../../packages/shared/src/wildcards/types';
import {
  getStudioApiBase,
  readAttachmentFilename,
  readLocalStudioErrorMessage,
  request,
} from './http';

export function getWildcardListText(id: string, signal?: AbortSignal) {
  return request<WildcardListText>(`/api/wildcards/text?${new URLSearchParams({ id })}`, {
    signal,
  });
}

export function saveWildcardList(input: WildcardSaveInput) {
  return request<WildcardSaveResult>('/api/wildcards/save', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** A picked file and its path inside the picked folder, or its own name. */
export interface WildcardUploadFile {
  path: string;
  file: File;
}

/** Sends the content the person picked; the form part's name carries the relative path. */
export function importWildcardFiles(collection: string, files: readonly WildcardUploadFile[]) {
  const form = new FormData();
  for (const { path, file } of files) form.append(path, file);
  return request<WildcardImportResult>(
    `/api/wildcards/import/upload?${new URLSearchParams({ collection })}`,
    { method: 'POST', body: form },
  );
}

export async function exportWildcardCollection(source: string) {
  const response = await fetch(
    `${getStudioApiBase()}/api/wildcards/export?${new URLSearchParams({ source })}`,
  );
  if (!response.ok)
    throw new Error(readLocalStudioErrorMessage(await response.text(), response.status));
  return {
    filename: readAttachmentFilename(response, 'wildcards.zip'),
    blob: await response.blob(),
  };
}

export interface WildcardListSummary extends WildcardListInfo {
  sourceKind: WildcardSourceKind;
  favorite: boolean;
  samples: string[];
}

export interface WildcardKeyword {
  value: string;
  list: string;
  path: string;
  source: string;
  /** The entry is a whole prompt of a Prompt Template list: the menu inserts it as text. */
  template?: boolean;
}

export interface WildcardSourceSummary {
  id: string;
  kind: WildcardSourceKind;
  title: string;
  description: string | null;
  version: string | null;
  packId: string | null;
  /** False when Settings → Wildcards & helpers turned the source off. */
  enabled: boolean;
  listCount: number;
  entryCount: number;
  skipped: { path: string; reason: string }[];
}

export interface WildcardSearchResult {
  revision: number;
  sources: WildcardSourceSummary[];
  skipped: { path: string; reason: string }[];
  /** Lists that suit the applied styles, apart from the rest. */
  forStyles: WildcardListSummary[];
  lists: WildcardListSummary[];
  keywords: WildcardKeyword[];
}

export interface WildcardListIndexEntry {
  id: string;
  path: string;
  title: string;
  description: string | null;
  source: string;
  sourceKind: WildcardSourceKind;
  kind: WildcardListKind;
  tags?: boolean;
  entryCount: number;
  favorite: boolean;
  links?: WildcardListLinks;
}

function contextParams(params: URLSearchParams, context: WildcardRankContext | undefined) {
  for (const key of ['presetIds', 'packIds', 'categories', 'lists'] as const) {
    const ids = context?.[key];
    if (ids?.length) params.set(key, ids.join(','));
  }
  return params;
}

export function searchWildcards(
  q: string,
  options: { limit?: number; signal?: AbortSignal; context?: WildcardRankContext } = {},
) {
  const params = contextParams(
    new URLSearchParams({ q, limit: String(options.limit ?? 8) }),
    options.context,
  );
  return request<WildcardSearchResult>(`/api/wildcards?${params}`, { signal: options.signal });
}

export function listWildcardIds(signal?: AbortSignal) {
  return request<{ revision: number; lists: WildcardListIndexEntry[] }>('/api/wildcards/ids', {
    signal,
  });
}

export function getWildcardList(
  id: string,
  options: { q?: string; offset?: number; limit?: number } = {},
) {
  const params = new URLSearchParams({
    offset: String(options.offset ?? 0),
    limit: String(options.limit ?? 100),
  });
  if (options.q) params.set('q', options.q);
  return request<{
    list: WildcardListInfo;
    offset: number;
    limit: number;
    total: number;
    entries: WildcardEntry[];
  }>(`/api/wildcards/lists/${encodeURIComponent(id)}?${params}`);
}

export function resolveWildcardPrompt(input: {
  instructions?: string[];
  prompt: string;
  seed?: number;
  count?: number;
  mode?: WildcardMode;
  context?: WildcardRankContext;
}) {
  return request<{
    seed: number;
    template: string;
    /** The combinations of the prompt's choices; `tooMany` is over what one batch holds. */
    combinations: { count: number; tooMany: boolean; limit: number };
    results: { index: number; text: string; picks: WildcardPick[] }[];
    issues: WildcardIssue[];
  }>('/api/wildcards/resolve', { method: 'POST', body: JSON.stringify(input) });
}

/** A favorite list ranks above others of the same match quality; ranking state only. */
export function setWildcardFavorite(list: string, favorite: boolean) {
  return request<{ list: string; favorite: boolean }>('/api/wildcards/favorites', {
    method: 'POST',
    body: JSON.stringify({ list, favorite }),
  });
}

export function rescanWildcards() {
  return request<{ revision: number }>('/api/wildcards/rescan', { method: 'POST' });
}

/** Opens the Wildcards folder in the file manager; Studio creates it on first use. */
export function revealWildcardsFolder() {
  return request<{ ok: true }>('/api/wildcards/reveal', { method: 'POST' });
}

/** Save prompt as template: appends the prompt to the saved-templates list of a user collection. */
export function saveWildcardTemplate(input: { prompt: string; collection?: string }) {
  return request<{
    source: string;
    list: string;
    id: string;
    created: boolean;
    entryCount: number;
  }>('/api/wildcards/templates', { method: 'POST', body: JSON.stringify(input) });
}

export function addStarterWildcards() {
  return request<WildcardStarterResult>('/api/wildcards/starter', { method: 'POST' });
}
