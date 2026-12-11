import type {
  HelperContextBlock,
  HelperDepth,
  HelperInfo,
  HelperMatchContext,
  HelperMatchSummary,
  HelperSourceKind,
  HelperText,
} from '../../packages/shared/src/helpers/types';
import { request } from './http';

export interface HelperListItem extends HelperInfo {
  enabled: boolean;
  pinned: boolean;
}

/** A match with its Brief and recipe lines, for Create's helper popover. */
export interface HelperSuggestion extends HelperMatchSummary {
  brief: string;
  recipes: string[];
}

export interface HelperSourceSummary {
  id: string;
  kind: HelperSourceKind;
  title: string;
  version: string | null;
  packId: string | null;
  helperCount: number;
  skipped: { path: string; reason: string }[];
}

export interface HelperListResult {
  revision: number;
  sources: HelperSourceSummary[];
  skipped: { path: string; reason: string }[];
  helpers: HelperListItem[];
  matches: HelperSuggestion[];
}

function contextParams(params: URLSearchParams, context: HelperMatchContext | undefined) {
  for (const key of ['presetIds', 'packIds', 'categories', 'lists'] as const) {
    const ids = context?.[key];
    if (ids?.length) params.set(key, ids.join(','));
  }
  if (context?.recipeId) params.set('recipeId', context.recipeId);
  return params;
}

/** Every helper, and the ones that apply to `context` with their Brief and recipe lines. */
export function listHelpers(context?: HelperMatchContext, signal?: AbortSignal) {
  return request<HelperListResult>(
    `/api/helpers?${contextParams(new URLSearchParams({ text: '1' }), context)}`,
    { signal },
  );
}

/** One helper's Brief or full body. */
export function readHelper(id: string, depth: HelperDepth = 'brief') {
  return request<HelperText>(`/api/helpers/${encodeURIComponent(id)}?depth=${depth}`);
}

/**
 * One block of guidance inside a token budget, for local models (Prompt Wizard and later prompt
 * assists): explicit ids first, then matches.
 */
export function readHelperContext(input: {
  context?: HelperMatchContext;
  ids?: readonly string[];
  budget?: number;
}) {
  const params = contextParams(new URLSearchParams(), input.context);
  if (input.ids?.length) params.set('ids', input.ids.join(','));
  if (input.budget !== undefined) params.set('budget', String(input.budget));
  return request<HelperContextBlock>(`/api/helpers/context?${params}`);
}

export function rescanHelpers() {
  return request<{ revision: number }>('/api/helpers/rescan', { method: 'POST' });
}

/** Opens the Helpers folder in the file manager; Studio creates it on first use. */
export function revealHelpersFolder() {
  return request<{ ok: true }>('/api/helpers/reveal', { method: 'POST' });
}
