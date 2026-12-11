// One matcher for every path (ADR 0021): Create, MCP, extensions and workflows ask the same
// question, "which helpers apply here", and get the same ranked answer.
import { normalizeListId } from '../../../../packages/shared/src/wildcards/syntax';
import { CORE_HELPER_ID } from '../../../../packages/shared/src/helpers/coreHelper';
import { estimateTokens } from '../../../../packages/shared/src/helpers/skillFile';
import type {
  Helper,
  HelperContextBlock,
  HelperDepth,
  HelperMatch,
  HelperMatchContext,
  HelperMatchReason,
  HelperSourceKind,
} from '../../../../packages/shared/src/helpers/types';

/** Scores of ADR 0021: user pins and workflow defaults are explicit and come first. */
export const HELPER_SCORE: Record<HelperMatchReason, number> = {
  pinned: 7,
  requested: 6,
  'workflow-default': 6,
  preset: 5,
  category: 4,
  pack: 3,
  workflow: 3,
  list: 1,
  generic: 0,
};

const KIND_ORDER: Record<HelperSourceKind, number> = { pack: 0, extension: 1, user: 2, core: 3 };
const EXPLICIT: ReadonlySet<HelperMatchReason> = new Set([
  'pinned',
  'requested',
  'workflow-default',
]);

export interface HelperMatchOptions {
  /** Ids the user turned off: never matched. */
  disabled: ReadonlySet<string>;
  /** The user's pins from Settings. */
  pinned: readonly string[];
  /** The `helpers` of the open or requested workflow's manifest entry. */
  workflowDefaults: readonly string[];
  /** Extension id ↔ style pack id, so `cozy-packs` may name either. */
  packAliases: ReadonlyMap<string, string>;
  /** The style pack id of each pack source, by source id. */
  sourcePackIds: ReadonlyMap<string, string>;
}

/** List paths without their source, lower case. */
function listPaths(ids: readonly string[]) {
  return new Set(
    ids.map((id) => {
      const colon = id.indexOf(':');
      return normalizeListId(colon >= 0 ? id.slice(colon + 1) : id);
    }),
  );
}

function automaticMatch(
  helper: Helper,
  context: HelperMatchContext,
  packs: ReadonlySet<string>,
  lists: ReadonlySet<string>,
  options: HelperMatchOptions,
): HelperMatch | null {
  const owners = new Set([helper.source]);
  const ownPack = options.sourcePackIds.get(helper.source);
  if (ownPack) owners.add(ownPack);
  const make = (reason: HelperMatchReason, on: string): HelperMatch => ({
    id: helper.id,
    reason,
    score: HELPER_SCORE[reason],
    on,
  });
  if (helper.links.presets.length)
    for (const id of context.presetIds ?? []) {
      const slash = id.lastIndexOf('/');
      if (
        slash > 0 &&
        owners.has(id.slice(0, slash)) &&
        helper.links.presets.includes(id.slice(slash + 1))
      )
        return make('preset', id);
    }
  for (const category of context.categories ?? [])
    if (helper.links.categories.includes(category.toLowerCase())) return make('category', category);
  for (const pack of helper.links.packs) {
    if (packs.has(pack)) return make('pack', pack);
    const alias = options.packAliases.get(pack);
    if (alias && packs.has(alias)) return make('pack', alias);
  }
  if (context.recipeId && helper.links.workflows.includes(context.recipeId))
    return make('workflow', context.recipeId);
  for (const list of helper.wildcards) {
    const listPath = normalizeListId(list.includes(':') ? list.slice(list.indexOf(':') + 1) : list);
    if (lists.has(listPath)) return make('list', listPath);
  }
  return null;
}

/**
 * Helpers that apply to `context`, strongest first: the user's pins, the workflow's own defaults,
 * then automatic matches by score (preset 5, category 4, pack or workflow 3, list 1). The core
 * helper (score 0) comes only when nothing else matched. A disabled helper never matches.
 */
export function matchHelpers(
  helpers: readonly Helper[],
  context: HelperMatchContext,
  options: HelperMatchOptions,
): HelperMatch[] {
  const byId = new Map(helpers.map((helper) => [helper.id, helper]));
  const usable = (id: string) => byId.has(id) && !options.disabled.has(id);
  const result: HelperMatch[] = [];
  const seen = new Set<string>();
  const add = (match: HelperMatch) => {
    if (seen.has(match.id)) return;
    seen.add(match.id);
    result.push(match);
  };
  for (const id of options.pinned)
    if (usable(id)) add({ id, reason: 'pinned', score: HELPER_SCORE.pinned, on: null });
  for (const id of options.workflowDefaults)
    if (usable(id))
      add({
        id,
        reason: 'workflow-default',
        score: HELPER_SCORE['workflow-default'],
        on: context.recipeId ?? null,
      });
  const packs = new Set(context.packIds ?? []);
  for (const id of context.presetIds ?? []) {
    const slash = id.lastIndexOf('/');
    if (slash > 0) packs.add(id.slice(0, slash));
  }
  const lists = listPaths(context.lists ?? []);
  const automatic: { match: HelperMatch; helper: Helper }[] = [];
  for (const helper of helpers) {
    if (seen.has(helper.id) || options.disabled.has(helper.id) || helper.sourceKind === 'core')
      continue;
    const match = automaticMatch(helper, context, packs, lists, options);
    if (match) automatic.push({ match, helper });
  }
  automatic.sort(
    (a, b) =>
      b.match.score - a.match.score ||
      KIND_ORDER[a.helper.sourceKind] - KIND_ORDER[b.helper.sourceKind] ||
      a.helper.title.localeCompare(b.helper.title),
  );
  for (const { match } of automatic) add(match);
  if (!result.length && usable(CORE_HELPER_ID))
    add({ id: CORE_HELPER_ID, reason: 'generic', score: HELPER_SCORE.generic, on: null });
  return result;
}

export const isExplicitMatch = (match: HelperMatch) => EXPLICIT.has(match.reason);

/** Per-preset notes the context block starts with, when the pack provides them. */
export interface PresetNote {
  presetId: string;
  name: string | null;
  useWhen: string | null;
  avoidWhen: string | null;
  examples: string[];
}

function section(helper: Helper, depth: HelperDepth) {
  const text = depth === 'full' ? helper.body : helper.brief;
  return `### ${helper.title} (${helper.id}, ${depth})\n${text}`;
}

function presetLine(note: PresetNote) {
  const parts = [
    note.useWhen && `use when ${note.useWhen}`,
    note.avoidWhen && `avoid when ${note.avoidWhen}`,
    note.examples.length > 0 && `example subjects: ${note.examples.join('; ')}`,
  ].filter(Boolean);
  return parts.length
    ? `- ${note.name ?? note.presetId} (${note.presetId}): ${parts.join('; ')}`
    : null;
}

/**
 * One block inside `budget` estimated tokens: preset notes, then the Brief of each helper in
 * order (explicit ids, then matches), then, while room is left, full bodies in the same order,
 * then the lists those helpers recommend. Nothing is cut: a part that does not fit is left out.
 */
export function buildHelperContextBlock(
  ordered: readonly { helper: Helper; reason: HelperMatchReason; depth?: HelperDepth }[],
  budget: number,
  presetNotes: readonly PresetNote[] = [],
): HelperContextBlock {
  const parts: string[] = [];
  let used = 0;
  const fits = (text: string) => used + estimateTokens(`${text}\n\n`) <= budget;
  const push = (text: string) => {
    parts.push(text);
    used += estimateTokens(`${text}\n\n`);
  };
  const notes = presetNotes.map(presetLine).filter((line): line is string => Boolean(line));
  if (notes.length) {
    const kept: string[] = [];
    for (const line of notes) if (fits(['Style notes:', ...kept, line].join('\n'))) kept.push(line);
    if (kept.length) push(['Style notes:', ...kept].join('\n'));
  }
  const included: { helper: Helper; reason: HelperMatchReason; depth: HelperDepth; at: number }[] =
    [];
  const left: string[] = [];
  for (const item of ordered) {
    const text = section(item.helper, 'brief');
    if (!fits(text)) {
      left.push(item.helper.id);
      continue;
    }
    push(text);
    included.push({
      helper: item.helper,
      reason: item.reason,
      depth: 'brief',
      at: parts.length - 1,
    });
  }
  // Full bodies replace Briefs in order while they fit, those asked for `full` first.
  const wantsFull = (item: (typeof included)[number]) =>
    ordered.find((entry) => entry.helper === item.helper)?.depth === 'full';
  const upgrade = [...included.filter(wantsFull), ...included.filter((item) => !wantsFull(item))];
  for (const item of upgrade) {
    if (item.helper.body.trim() === item.helper.brief.trim()) continue;
    const brief = parts[item.at]!;
    const full = section(item.helper, 'full');
    const next = used - estimateTokens(`${brief}\n\n`) + estimateTokens(`${full}\n\n`);
    if (next > budget) continue;
    parts[item.at] = full;
    used = next;
    item.depth = 'full';
  }
  const lists = [...new Set(included.flatMap(({ helper }) => helper.wildcards))].slice(0, 12);
  if (lists.length) {
    const line = `Wildcard lists: ${lists.map((list) => `@{${list}}`).join(', ')}`;
    if (fits(line)) push(line);
  }
  const text = parts.join('\n\n');
  return {
    budget,
    tokens: estimateTokens(text),
    text,
    included: included.map(({ helper, depth, reason }) => ({
      id: helper.id,
      depth,
      reason,
      tokens: estimateTokens(section(helper, depth)),
    })),
    left,
    lists,
  };
}
