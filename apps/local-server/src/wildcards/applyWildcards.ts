import { buildStylesDirectives } from '../../../../lib/recipeModules/styles';
// Wildcard resolution at job intake (ADR 0021): once per job, for every caller (Create, MCP,
// workflow extensions). Providers, styles and automatic tags read the resolved text;
// `sourceSpec.metadata.wildcards` keeps the template and the picks for the recipe.
import type { CreateJobRequest, GenerationTaskSpec } from '../../../../packages/shared/src';
import { isRecord } from '../../../../packages/shared/src/types';
import { serverText } from '../../../../packages/shared/src/serverMessages';
import { WILDCARD_COMBINATION_JOB_LIMIT } from '../../../../packages/shared/src/wildcards/limits';
import {
  mapInstructions,
  mayHaveWildcards,
} from '../../../../packages/shared/src/wildcards/fields';
import { requestRankContext } from '../../../../packages/shared/src/wildcards/rank';
import { instructionPlan, resolvePrompt } from '../../../../packages/shared/src/wildcards/resolve';
import {
  convertForeignTokens,
  hasWildcardSyntax,
  parseWildcardListId,
} from '../../../../packages/shared/src/wildcards/syntax';
import type {
  WildcardDefaultMode,
  WildcardFolderLookup,
  WildcardIssue,
  WildcardJobMetadata,
  WildcardLookup,
  WildcardMode,
  WildcardRankContext,
  WildcardSelection,
} from '../../../../packages/shared/src/wildcards/types';

/** Negative prompts draw from their own stream, so adding one does not change the prompt's picks. */
const NEGATIVE_SEED_OFFSET = 0x9e3779b9;

export interface WildcardIndexReader {
  lookup: WildcardLookup;
  /** A lookup that prefers lists of the packs whose styles the request applies. */
  lookupFor?: (context?: WildcardRankContext) => WildcardLookup;
  /** The same for `@{folder/*}` tokens. */
  lookupFolderFor?: (context?: WildcardRankContext) => WildcardFolderLookup;
  isKnownPath: (path: string, folder: boolean) => boolean;
  /** The batch mode Settings chose, for requests that do not name one. */
  defaultMode?: () => WildcardDefaultMode;
  /** Rereads pack and extension lists when an extension changed. */
  refresh?: () => Promise<void>;
  /** One use per list for each accepted job. */
  recordUses?: (listIds: readonly string[]) => void;
}

/** Keep each choice tied to its actual list. Never split a legacy value on commas. */
function selectionsOf(
  wildcards: WildcardJobMetadata | null,
  topLevel = false,
): WildcardSelection[] {
  if (!Array.isArray(wildcards?.picks)) return [];
  const fields = Array.isArray(wildcards.fields)
    ? wildcards.fields.flatMap((field) => (Array.isArray(field?.picks) ? field.picks : []))
    : [];
  return [...wildcards.picks, ...fields].flatMap((pick) => {
    if (!pick || (topLevel && pick.depth)) return [];
    return (Array.isArray(pick.selections) ? pick.selections : [pick]).filter(
      (item) => typeof item?.list === 'string' && !item.list.startsWith('{'),
    );
  });
}

/** Only positive, literal picks whose exact source still opts in can introduce new tags. */
export function wildcardTagValues(wildcards: WildcardJobMetadata | null, lookup: WildcardLookup) {
  return selectionsOf(wildcards).flatMap((pick) => {
    if (pick.asTag !== true || typeof pick.value !== 'string') return [];
    const ref = parseWildcardListId(pick.list);
    const list = ref?.source ? lookup(ref) : null;
    return list?.tags && list.id === pick.list && list.listHash === pick.listHash
      ? [pick.value]
      : [];
  });
}

/** The top-level lists a job's prompt drew from, for usage ranking. */
export function wildcardListsUsed(wildcards: WildcardJobMetadata | null) {
  return [...new Set(selectionsOf(wildcards, true).map((pick) => pick.list))];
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
          errorText: serverText('wildcard.missing', { lists: missing.join(', ') }),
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

export const needsResolution = mayHaveWildcards;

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
    paths,
    seed,
    index,
    batchSize = 1,
    preview = false,
  }: {
    reader: WildcardIndexReader;
    paths?: readonly string[];
    seed: number;
    index: number;
    /** Items in the batch; every-combination needs one item per combination. */
    batchSize?: number;
    /** A plan: skips the job count confirmation, which only a real batch needs. */
    preview?: boolean;
  },
): ApplyWildcardsResult {
  const spec = isRecord(request.sourceSpec) ? (request.sourceSpec as GenerationTaskSpec) : null;
  const instructions = paths ?? (spec?.recipeId === 'styles' ? 'styles' : undefined);
  if (!instructions && readJobWildcards(spec)) return { ok: true, request, wildcards: null };
  const prompt = request.prompt || spec?.prompt || '';
  const negative = typeof spec?.negativePrompt === 'string' ? spec.negativePrompt : null;
  if (!instructions && !needsResolution(prompt) && !(negative && needsResolution(negative)))
    return { ok: true, request, wildcards: null };

  const mode: WildcardMode = request.wildcards?.mode ?? reader.defaultMode?.() ?? 'perImage';
  const roll = mode === 'perBatch' ? 0 : index;
  const context = requestRankContext(spec);
  const lookup = reader.lookupFor?.(context) ?? reader.lookup;
  const folder = reader.lookupFolderFor?.(context);
  const convert = (text: string) => convertForeignTokens(text, reader.isKnownPath).text;
  const template = convert(prompt);
  const negativeTemplate = negative === null ? null : convert(negative);
  const fields: { path: string; template: string }[] = [];
  const params = spec?.recipeParams ?? null;
  if (instructions && params)
    mapInstructions(
      params,
      instructions,
      (path, text) => {
        fields.push({ path, template: convert(text) });
        return text;
      },
      prompt,
    );
  const inputs = [
    template,
    ...(instructions && negativeTemplate ? [negativeTemplate] : []),
    ...fields.map((field) => field.template),
  ];
  if (!inputs.some(hasWildcardSyntax) && !(negativeTemplate && hasWildcardSyntax(negativeTemplate)))
    return { ok: true, request, wildcards: null };

  const plan = instructionPlan(inputs, { lookup, folder });
  let combination: number | undefined;
  if (mode === 'everyCombination') {
    const { count, tooMany } = plan;
    if (tooMany)
      return combinationError(
        'wildcard_combinations',
        `This prompt has ${count >= 1_000_000 ? 'over 1,000,000' : count} combinations and a batch holds at most ${WILDCARD_COMBINATION_JOB_LIMIT} jobs. Pin a value or use fewer choices.`,
        {
          combinations: count,
          limit: WILDCARD_COMBINATION_JOB_LIMIT,
          errorText: serverText(count >= 1_000_000 ? 'wildcard.million' : 'wildcard.limit', {
            count,
            limit: WILDCARD_COMBINATION_JOB_LIMIT,
          }),
        },
      );
    if (count !== batchSize)
      return combinationError(
        'wildcard_combinations',
        `This prompt has ${count} combinations, so the batch needs exactly ${count} items, not ${batchSize}.`,
        {
          combinations: count,
          limit: WILDCARD_COMBINATION_JOB_LIMIT,
          errorText: serverText('wildcard.batch', { count, batchSize }),
        },
      );
    if (!preview && request.wildcards?.confirmJobs !== count)
      return combinationError(
        'wildcard_unconfirmed',
        `Every combination makes ${count} jobs. Confirm that count (wildcards.confirmJobs: ${count}) before anything runs.`,
        { combinations: count, jobs: count, errorText: serverText('wildcard.confirm', { count }) },
      );
    combination = index;
  }

  const results = plan.resolve(seed, roll, combination);
  const issues = results.flatMap((item) => item.issues);
  if (issues.length) return issueError(issues);
  const resolved = results[0]!;
  const resolvedNegative = !negativeTemplate
    ? null
    : instructions
      ? results[1]!
      : resolvePrompt(negativeTemplate, {
          lookup,
          folder,
          seed: (seed + NEGATIVE_SEED_OFFSET) >>> 0,
          index: roll,
        });
  if (resolvedNegative?.issues.length) return issueError(resolvedNegative.issues);
  const choices = fields.map((field, i) => {
    const result = results[inputs.length - fields.length + i]!;
    return { ...field, resolved: result.text, picks: result.picks };
  });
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
    ...(choices.length && { fields: choices }),
    ...(resolvedNegative?.picks.length && { negativePicks: resolvedNegative.picks }),
  };
  if (!spec) return { ok: true, request: { ...request, prompt: resolved.text }, wildcards };

  let cursor = 0;
  const recipeParams =
    params && instructions
      ? mapInstructions(
          params,
          instructions,
          () => choices[cursor++]!.resolved,
          prompt,
          resolved.text,
          resolvedNegative?.text,
        )
      : params;
  const style = instructions === 'styles' && recipeParams;
  return {
    ok: true,
    request: {
      ...request,
      ...(request.prompt && { prompt: resolved.text }),
      sourceSpec: {
        ...spec,
        prompt: paths || spec.prompt === prompt || !spec.prompt ? resolved.text : spec.prompt,
        negativePrompt: resolvedNegative ? resolvedNegative.text : spec.negativePrompt,
        recipeParams: style ? params : recipeParams,
        ...(style &&
          spec.quality &&
          typeof style.colorTone === 'string' && {
            quality: { ...spec.quality, color: style.colorTone },
          }),
        metadata: {
          ...spec.metadata,
          wildcards,
          ...(style && {
            recipeProviderDirectives: buildStylesDirectives(style),
            ...(isRecord(style.describedStyle) && {
              describedStyleDirectives: buildStylesDirectives(style, style.describedStyle),
            }),
          }),
        },
      },
    },
    wildcards,
  };
}
