// Wildcard resolution at job intake (ADR 0021): once per job, for every caller (Create, MCP,
// workflow extensions, Prompt Wizard). Providers, styles and automatic tags read the resolved text;
// `sourceSpec.metadata.wildcards` keeps the template and the picks for the recipe.
import type { CreateJobRequest, GenerationTaskSpec } from '../../../../packages/shared/src';
import { isRecord } from '../../../../packages/shared/src/types';
import { resolvePrompt } from '../../../../packages/shared/src/wildcards/resolve';
import { convertForeignTokens } from '../../../../packages/shared/src/wildcards/syntax';
import type {
  WildcardIssue,
  WildcardJobMetadata,
  WildcardLookup,
} from '../../../../packages/shared/src/wildcards/types';

/** Negative prompts draw from their own stream, so adding one does not change the prompt's picks. */
const NEGATIVE_SEED_OFFSET = 0x9e3779b9;
const FOREIGN_HINT = /__|<wildcard:|<wc:/;

export interface WildcardIndexReader {
  lookup: WildcardLookup;
  isKnownPath: (path: string) => boolean;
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
  return text.includes('@{') || FOREIGN_HINT.test(text);
}

/**
 * Resolves `prompt` and `negativePrompt` of one request. Item `index` of a batch uses
 * `seed + index`. A request that already carries `sourceSpec.metadata.wildcards` is left alone, so
 * a resent batch or a retried job keeps its picks. A prompt without tokens is returned unchanged.
 */
export function applyWildcards(
  request: CreateJobRequest,
  { reader, seed, index }: { reader: WildcardIndexReader; seed: number; index: number },
): ApplyWildcardsResult {
  const spec = isRecord(request.sourceSpec) ? (request.sourceSpec as GenerationTaskSpec) : null;
  if (readJobWildcards(spec)) return { ok: true, request, wildcards: null };
  const prompt = request.prompt || spec?.prompt || '';
  const negative = typeof spec?.negativePrompt === 'string' ? spec.negativePrompt : null;
  if (!needsResolution(prompt) && !(negative && needsResolution(negative)))
    return { ok: true, request, wildcards: null };

  const convert = (text: string) => convertForeignTokens(text, reader.isKnownPath).text;
  const template = convert(prompt);
  const negativeTemplate = negative === null ? null : convert(negative);
  if (!template.includes('@{') && !negativeTemplate?.includes('@{'))
    return { ok: true, request, wildcards: null };

  const resolved = resolvePrompt(template, { lookup: reader.lookup, seed, index });
  if (resolved.issues.length) return issueError(resolved.issues);
  const resolvedNegative =
    negativeTemplate === null
      ? null
      : resolvePrompt(negativeTemplate, {
          lookup: reader.lookup,
          seed: (seed + NEGATIVE_SEED_OFFSET) >>> 0,
          index,
        });
  if (resolvedNegative?.issues.length) return issueError(resolvedNegative.issues);

  const wildcards: WildcardJobMetadata = {
    template,
    negativeTemplate:
      negativeTemplate !== null && negativeTemplate !== resolvedNegative?.text
        ? negativeTemplate
        : null,
    seed,
    mode: 'perImage',
    index,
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
