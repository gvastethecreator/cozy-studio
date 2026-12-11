import type {
  WildcardEntry,
  WildcardIssue,
  WildcardListInfo,
  WildcardListKind,
  WildcardPick,
} from '../../packages/shared/src/wildcards/types';
import { request } from './http';

export interface WildcardListSummary extends WildcardListInfo {
  samples: string[];
}

export interface WildcardKeyword {
  value: string;
  list: string;
  path: string;
  source: string;
}

export interface WildcardSourceSummary {
  id: string;
  kind: 'user';
  title: string;
  description: string | null;
  listCount: number;
  entryCount: number;
  skipped: { path: string; reason: string }[];
}

export interface WildcardSearchResult {
  revision: number;
  sources: WildcardSourceSummary[];
  skipped: { path: string; reason: string }[];
  lists: WildcardListSummary[];
  keywords: WildcardKeyword[];
}

export interface WildcardListIndexEntry {
  id: string;
  path: string;
  title: string;
  source: string;
  kind: WildcardListKind;
  entryCount: number;
}

export function searchWildcards(q: string, options: { limit?: number; signal?: AbortSignal } = {}) {
  const params = new URLSearchParams({ q, limit: String(options.limit ?? 8) });
  return request<WildcardSearchResult>(`/api/wildcards?${params}`, { signal: options.signal });
}

export function listWildcardIds(signal?: AbortSignal) {
  return request<{ revision: number; lists: WildcardListIndexEntry[] }>('/api/wildcards/ids', {
    signal,
  });
}

export function getWildcardList(id: string, options: { offset?: number; limit?: number } = {}) {
  const params = new URLSearchParams({
    offset: String(options.offset ?? 0),
    limit: String(options.limit ?? 100),
  });
  return request<{
    list: WildcardListInfo;
    offset: number;
    limit: number;
    total: number;
    entries: WildcardEntry[];
  }>(`/api/wildcards/lists/${encodeURIComponent(id)}?${params}`);
}

export function resolveWildcardPrompt(input: { prompt: string; seed?: number; count?: number }) {
  return request<{
    seed: number;
    template: string;
    results: { index: number; text: string; picks: WildcardPick[] }[];
    issues: WildcardIssue[];
  }>('/api/wildcards/resolve', { method: 'POST', body: JSON.stringify(input) });
}

export function rescanWildcards() {
  return request<{ revision: number }>('/api/wildcards/rescan', { method: 'POST' });
}

/** Opens the Wildcards folder in the file manager; Studio creates it on first use. */
export function revealWildcardsFolder() {
  return request<{ ok: true }>('/api/wildcards/reveal', { method: 'POST' });
}
