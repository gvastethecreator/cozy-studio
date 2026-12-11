// Wildcard resolution at job intake (ADR 0021): once per job, for every caller (Create, MCP,
// workflow extensions, Prompt Wizard). Providers, styles and automatic tags read the resolved text;
// `sourceSpec.metadata.wildcards` keeps the template and the picks for the recipe.
import type { CreateJobRequest, GenerationTaskSpec } from '../../../../packages/shared/src';
import { isRecord } from '../../../../packages/shared/src/types';
import { WILDCARD_COMBINATION_JOB_LIMIT } from '../../../../packages/shared/src/wildcards/limits';
import {
  countCombinations,
  resolvePrompt,
} from '../../../../packages/shared/src/wildcards/resolve';
import {
  convertForeignTokens,
  hasWildcardSyntax,
} from '../../../../packages/shared/src/wildcards/syntax';
import type {
  WildcardDefaultMode,
  WildcardFolderLookup,
  WildcardIssue,
  WildcardJobMetadata,
  WildcardLookup,
  WildcardMode,
  WildcardRankContext,
} from '../../../../packages/shared/src/wildcards/types';

/** Negative prompts draw from their own stream, so adding one does not change the prompt's picks. */
const NEGATIVE_SEED_OFFSET = 0x9e3779b9;
const FOREIGN_HINT = /__|<wildcard:|<wc:/;

export interface WildcardIndexReader {
  lookup: WildcardLookup;
  /** A lookup that prefers lists of the packs whose styles the request applies. */
  lookupFor?: (context?: WildcardRankContext) => WildcardLookup;
  /** The same for `@{folder/*}` tokens. */
  lookupFolderFor?: (context?: WildcardRankContext) => WildcardFolderLookup;
  isKnownPath: (path: string) => boolean;
  /** The batch mode Settings chose, for requests that do not name one. */
  defaultMode?: () => WildcardDefaultMode;
  /** Rereads pack and extension lists when an extension changed. */
  refresh?: () => Promise<void>;
  /** One use per list for each accepted job. */
  recordUses?: (listIds: readonly string[]) => void;
}

function readText(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * The styles a request applies, from the Create draft or its compiled layers: `<packId>/<presetId>`
 * ids, pack ids and categories. Pack lists linked to them win a short token and rank first.
 */
export function requestRankContext(spec: unknown): WildcardRankContext | undefined {
  const params = isRecord(spec) && isRecord(spec.recipeParams) ? spec.recipeParams : null;
  if (!params) return undefined;
  const presetIds = new Set<string>();
  const packIds = new Set<string>();
  const categories = new Set<string>();
  const add = (packId: string | null, presetId: string | null, category: string | null) => {
    if (packId) packIds.add(packId);
    if (packId && presetId) presetIds.add(`${packId}/${presetId}`);
    if (category) categories.add(category.toLowerCase());
  };
  const draft = Array.isArray(params.selectedStyleDraft) ? params.selectedStyleDraft : [];
  for (const slot of draft.filter(isRecord)) {
    if (slot.enabled === false) continue;
    const preset = isRecord(slot.preset) ? slot.preset : {};
    add(readText(slot.packId), readText(preset.id), readText(preset.category));
  }
  if (!draft.length) {
    const layers = Array.isArray(params.selectedStyles) ? params.selectedStyles : [];
    for (const layer of layers.filter(isRecord)) {
      if (layer.enabled === false) continue;
      add(readText(layer.packId), readText(layer.presetId), readText(layer.category));
    }
  }
  if (!packIds.size && !categories.size) return undefined;
  return {
    presetIds: [...presetIds],
    packIds: [...packIds],
    categories: [...categories],
  };
}

/** The top-level lists a job's prompt drew from, for usage ranking. */
export function wildcardListsUsed(wildcards: WildcardJobMetadata | null) {
  return wildcards
    ? [
        ...new Set(
          wildcards.picks
            .filter((pick) => !pick.depth && !pick.list.startsWith('{'))
            .map((pick) => pick.list),
        ),
      ]
    : [];
}

export type ApplyWildcardsResult =
  | { ok: true; request: CreateJobRequest; wildcards: WildcardJobMetadata | null }
  | { ok: false; error: { status: 400; body: Record<string, unknown> } };

export function readJobWildcards(spec: unknown): WildcardJobMetadata | null {
  if (!isRecord(spec) || !isRecord(spec.metadata)) return null;
  const value = spec.metadata.wildcards;
  return isRecord(value) && typeof value.template === 'string'
    ? (value as unknown as WildcardJobMetadata)
    : null;
}

function issueError(issues: WildcardIssue[]): ApplyWildcardsResult {
  const unknown = issues.filter((issue) => issue.code === 'wildcard_unknown');
  if (unknown.length) {
    const missing = unknown.map((issue) => issue.list ?? '');
    return {
      ok: false,
      error: {
        status: 400,
        body: {
          error: `Unknown wildcard list: ${missing.join(', ')}. Add the list or remove the token.`,
          code: 'wildcard_unknown',
          missing,
        },
      },
    };
  }
  return {
    ok: false,
    error: {
      status: 400,
      body: { error: issues[0]!.reason, code: 'wildcard_invalid', reason: issues[0]!.reason },
    },
  };
}

function needsResolution(text: string) {
  return hasWildcardSyntax(text) || FOREIGN_HINT.test(text);
}

function combinationError(
  code: 'wildcard_combinations' | 'wildcard_unconfirmed',
  error: string,
  extra: Record<string, unknown>,
): ApplyWildcardsResult {
  return { ok: false, error: { status: 400, body: { error, code, ...extra } } };
}

/**
 * Resolves `prompt` and `negativePrompt` of one request. Item `index` of a batch uses
 * `seed + index` per image, or the batch's one roll (`index` 0) per batch. A request that already carries `sourceSpec.metadata.wildcards` is left alone, so
 * a resent batch or a retried job keeps its picks. A prompt without tokens is returned unchanged.
 */
export function applyWildcards(
  request: CreateJobRequest,
  {
    reader,
    seed,
    index,
    batchSize = 1,
    preview = false,
  }: {
    reader: WildcardIndexReader;
    seed: number;
    index: number;
    /** Items in the batch; every-combination needs one item per combination. */
    batchSize?: number;
    /** A plan: skips the job count confirmation, which only a real batch needs. */
    preview?: boolean;
  },
): ApplyWildcardsResult {
  const spec = isRecord(request.sourceSpec) ? (request.sourceSpec as GenerationTaskSpec) : null;
  if (readJobWildcards(spec)) return { ok: true, request, wildcards: null };
  const prompt = request.prompt || spec?.prompt || '';
  const negative = typeof spec?.negativePrompt === 'string' ? spec.negativePrompt : null;
  if (!needsResolution(prompt) && !(negative && needsResolution(negative)))
    return { ok: true, request, wildcards: null };

  const mode: WildcardMode = request.wildcards?.mode ?? reader.defaultMode?.() ?? 'perImage';
  const roll = mode === 'perBatch' ? 0 : index;
  const context = requestRankContext(spec);
  const lookup = reader.lookupFor?.(context) ?? reader.lookup;
  const folder = reader.lookupFolderFor?.(context);
  const convert = (text: string) => convertForeignTokens(text, reader.isKnownPath).text;
  const template = convert(prompt);
  const negativeTemplate = negative === null ? null : convert(negative);
  if (!hasWildcardSyntax(template) && !(negativeTemplate && hasWildcardSyntax(negativeTemplate)))
    return { ok: true, request, wildcards: null };

  let combination: number | undefined;
  if (mode === 'everyCombination') {
    const { count, tooMany } = countCombinations(template, { lookup, folder });
    if (tooMany)
      return combinationError(
        'wildcard_combinations',
        `This prompt has ${count >= 1_000_000 ? 'over 1,000,000' : count} combinations and a batch holds at most ${WILDCARD_COMBINATION_JOB_LIMIT} jobs. Pin a value or use fewer choices.`,
        { combinations: count, limit: WILDCARD_COMBINATION_JOB_LIMIT },
      );
    if (count !== batchSize)
      return combinationError(
        'wildcard_combinations',
        `This prompt has ${count} combinations, so the batch needs exactly ${count} items, not ${batchSize}.`,
        { combinations: count, limit: WILDCARD_COMBINATION_JOB_LIMIT },
      );
    if (!preview && request.wildcards?.confirmJobs !== count)
      return combinationError(
        'wildcard_unconfirmed',
        `Every combination makes ${count} jobs. Confirm that count (wildcards.confirmJobs: ${count}) before anything runs.`,
        { combinations: count, jobs: count },
      );
    combination = index;
  }

  const resolved = resolvePrompt(template, { lookup, folder, seed, index: roll, combination });
  if (resolved.issues.length) return issueError(resolved.issues);
  const resolvedNegative =
    negativeTemplate === null
      ? null
      : resolvePrompt(negativeTemplate, {
          lookup,
          folder,
          seed: (seed + NEGATIVE_SEED_OFFSET) >>> 0,
          index: roll,
        });
  if (resolvedNegative?.issues.length) return issueError(resolvedNegative.issues);

  const wildcards: WildcardJobMetadata = {
    template,
    negativeTemplate:
      negativeTemplate !== null && negativeTemplate !== resolvedNegative?.text
        ? negativeTemplate
        : null,
    seed,
    mode,
    index: roll,
    picks: resolved.picks,
  };
  if (!spec) return { ok: true, request: { ...request, prompt: resolved.text }, wildcards };

  // An Intentional style plan already holds the user's prompt inside its compiled text.
  const params = spec.recipeParams;
  const effective = typeof params?.effectivePrompt === 'string' ? params.effectivePrompt : null;
  const recipeParams =
    params && effective?.includes(template)
      ? { ...params, effectivePrompt: effective.replace(template, () => resolved.text) }
      : params;
  return {
    ok: true,
    request: {
      ...request,
      ...(request.prompt && { prompt: resolved.text }),
      sourceSpec: {
        ...spec,
        prompt: spec.prompt === prompt || !spec.prompt ? resolved.text : spec.prompt,
        negativePrompt: resolvedNegative ? resolvedNegative.text : spec.negativePrompt,
        recipeParams,
        metadata: { ...spec.metadata, wildcards },
      },
    },
    wildcards,
  };
}
