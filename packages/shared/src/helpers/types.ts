// Helpers (ADR 0021): guides for writing prompts. Each is an Agent Skills `SKILL.md` with Cozy
// fields in `metadata` and a `## Brief` section. A helper is read-only guidance: it never changes a
// prompt, a job or a setting by itself.

/** Where a helper comes from: Studio itself, a style pack, a code extension, or the user's folder. */
export type HelperSourceKind = 'core' | 'pack' | 'extension' | 'user';

/** What a helper applies to. `presets` are local preset ids of its own pack (compiled packs only). */
export interface HelperLinks {
  packs: string[];
  categories: string[];
  workflows: string[];
  presets: string[];
}

/** What the index says about one helper, without its text. */
export interface HelperInfo {
  /** `<source>:<name>`, such as `user:hero-briefs` or `<extension id>:<name>`. */
  id: string;
  source: string;
  sourceKind: HelperSourceKind;
  /** The extension version; null for the user's own and the core helper. */
  sourceVersion: string | null;
  name: string;
  title: string;
  description: string;
  links: HelperLinks;
  /** Wildcard list paths (or ids) the helper recommends. */
  wildcards: string[];
  /** False for an imported skill without `## Brief`: its description serves as the Brief. */
  hasBrief: boolean;
  /** Estimated tokens (characters / 4) of the Brief and of the whole body. */
  briefTokens: number;
  fullTokens: number;
  recipeCount: number;
}

/** A helper with its text. */
export interface Helper extends HelperInfo {
  brief: string;
  /** The Markdown body after the front matter. */
  body: string;
  /** Lines of `## Recipes`: prompt patterns, often with wildcard tokens. */
  recipes: string[];
}

export type HelperDepth = 'brief' | 'full';

/** Why the matcher chose a helper, strongest first. */
export type HelperMatchReason =
  | 'pinned'
  | 'requested'
  | 'workflow-default'
  | 'preset'
  | 'category'
  | 'pack'
  | 'workflow'
  | 'list'
  | 'generic';

/**
 * What a caller writes prompts for. Every field is optional; ids are qualified. The user's pins
 * from Settings always count, whoever asks.
 */
export interface HelperMatchContext {
  /** `<packId>/<presetId>` of the applied styles. */
  presetIds?: readonly string[];
  packIds?: readonly string[];
  /** Category names of the applied presets; Studio adds the categories of `presetIds` itself. */
  categories?: readonly string[];
  /** The open or requested workflow. */
  recipeId?: string;
  /** Wildcard lists the prompt uses (paths or `<source>:<path>` ids). */
  lists?: readonly string[];
}

export interface HelperMatch {
  id: string;
  reason: HelperMatchReason;
  score: number;
  /** What matched: the preset, category, pack, workflow or list. */
  on: string | null;
}

/** A matched helper: its info and why it matched. */
export interface HelperMatchSummary extends HelperInfo {
  match: HelperMatch;
}

/** A helper's text at one depth: the Brief (or the description without one) or the full body. */
export interface HelperText {
  helper: HelperInfo;
  depth: HelperDepth;
  /** Estimated tokens of `text`. */
  tokens: number;
  text: string;
  recipes: string[];
}

/** One call that fills a budget: explicit `ids` first, then matches of `context`. */
export interface HelperContextRequest {
  context?: HelperMatchContext;
  ids?: readonly string[];
  /** Estimated tokens, 1 to 8,000; default 800. */
  budget?: number;
}

export type HelperErrorCode = 'helper_not_found' | 'helper_disabled';

/** One block of guidance inside a token budget, for agents and small local models. */
export interface HelperContextBlock {
  budget: number;
  /** Estimated tokens of `text`. */
  tokens: number;
  text: string;
  included: { id: string; depth: HelperDepth; tokens: number; reason: HelperMatchReason }[];
  /** Matches that did not fit, by id. */
  left: string[];
  /** Wildcard lists the included helpers recommend. */
  lists: string[];
}
