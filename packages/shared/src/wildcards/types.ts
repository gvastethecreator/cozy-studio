// Wildcards (ADR 0021): named keyword lists that a prompt names with `@{list}` tokens.

/** A token names a list by path, optionally with its source (`user.my-lists:head/haircuts`). */
export interface WildcardListRef {
  /** `user.<slug>` or an extension id; null means "find it by precedence". */
  source: string | null;
  /** Normalized `category/name` path. */
  path: string;
}

export interface WildcardEntry {
  text: string;
  weight: number;
}

export type WildcardListKind = 'list' | 'template';

/** Where a list comes from: a user collection, a style pack, or a code extension. */
export type WildcardSourceKind = 'user' | 'pack' | 'extension';

/** Complete user file including comments and weights. The revision covers every byte. */
export interface WildcardListText {
  id: string;
  source: string;
  path: string;
  text: string;
  revision: string;
}

export interface WildcardSaveInput {
  /** An existing user.<slug> source id or a new collection name. */
  collection: string;
  /** List path within the collection, without the .txt suffix. */
  path: string;
  text: string;
  /** Omit only when creating a list. */
  revision?: string;
}

export interface WildcardSaveResult extends Omit<WildcardListText, 'text'> {
  created: boolean;
  entryCount: number;
}

export interface WildcardImportResult {
  source: string;
  listCount: number;
  entryCount: number;
  /**
   * Calls to other lists in the entries (`__name__`, `<wildcard:name>`) that match no list of the
   * import. They stay as literal text in the entries.
   */
  unresolvedCalls: number;
}

/** Styles a pack list suits: local preset ids of its own pack, and category names. */
export interface WildcardListLinks {
  presets: string[];
  categories: string[];
}

/** What the index says about one list, without its entries. */
export interface WildcardListInfo {
  /** `<source>:<path>`. */
  id: string;
  source: string;
  path: string;
  title: string;
  description: string | null;
  kind: WildcardListKind;
  /** Only an explicit opt-in makes the list a source of automatic Library tags. */
  tags?: boolean;
  entryCount: number;
  /** First 16 hex characters of the SHA-256 of the normalized entries. */
  listHash: string;
  /** The extension version for pack and extension lists; null for the user's own. */
  sourceVersion: string | null;
  /** Pack lists only: the presets and categories the list suits. */
  links?: WildcardListLinks;
}

/** A list with its entries, as the resolver reads it. */
export interface WildcardList extends WildcardListInfo {
  entries: WildcardEntry[];
}

export type WildcardLookup = (ref: WildcardListRef) => WildcardList | null;

/** One `@{…}` token in a prompt. */
export interface WildcardToken extends WildcardListRef {
  /** The token as written, `@{…}` included. */
  raw: string;
  /** A pinned pick (`@{list=value}`), unescaped; null picks at random. */
  value: string | null;
  /** `@{$name=list}` binds the pick to `name`; `@{$name}` (`reuse`) repeats it. Null otherwise. */
  variable: string | null;
  reuse: boolean;
  /** `@{folder/*}`: `path` is the folder and the pick comes from any list below it. */
  folder: boolean;
  /** How many different entries the token takes (`@{list*2}`, `@{list*1-3}`); 1 and 1 by default. */
  min: number;
  max: number;
}

/** One option of an inline `{a|b}` choice. `text` is prompt text: it may hold tokens. */
export interface WildcardChoiceOption {
  weight: number;
  text: string;
}

export type PromptSegment =
  | { type: 'text'; raw: string; text: string; start: number; end: number }
  | { type: 'token'; raw: string; token: WildcardToken; start: number; end: number }
  | { type: 'choice'; raw: string; options: WildcardChoiceOption[]; start: number; end: number };

/** An entry and its actual source, including a folder pick from a mix of lists. */
export interface WildcardSelection {
  /** `<source>:<path>`, or the path alone when the list was not found. */
  list: string;
  sourceVersion: string | null;
  listHash: string;
  /** The text the token became, its nested tokens resolved. */
  value: string;
  /** Intake only. An opted-in list contributed the literal value directly. */
  asTag?: true;
}

/** The entry Studio chose for one token of one job. */
export interface WildcardPick extends WildcardSelection {
  token: string;
  /** Separate choices for a multi-pick. Older records have only the joined value. */
  selections?: WildcardSelection[];
  /** 0 for a token of the prompt itself, 1 and more for tokens inside entries. */
  depth: number;
}

export type WildcardErrorCode = 'wildcard_unknown' | 'wildcard_invalid';

export interface WildcardIssue {
  code: WildcardErrorCode;
  /** The missing list path for `wildcard_unknown`. */
  list?: string;
  reason: string;
}

export interface WildcardResolveResult {
  text: string;
  picks: WildcardPick[];
  issues: WildcardIssue[];
}

/**
 * `perImage`: item `i` of a batch picks with `seed + i`. `perBatch`: every item shares the picks.
 * `everyCombination`: item `i` takes combination `i` of the prompt's choices; it is never a
 * default, and every batch that uses it names and confirms its job count.
 */
export type WildcardMode = 'perImage' | 'perBatch' | 'everyCombination';

/** The modes Settings may keep as the default. */
export type WildcardDefaultMode = Exclude<WildcardMode, 'everyCombination'>;

export const WILDCARD_MODES: readonly WildcardMode[] = ['perImage', 'perBatch', 'everyCombination'];

/** The list ids of picks that come from no list. */
export const INLINE_CHOICE_LIST = '{inline}';
export const VARIABLE_REUSE_LIST = '{variable}';

/** Finds the lists below a folder (`@{head/*}`): `ref.path` is the folder. */
export type WildcardFolderLookup = (ref: WildcardListRef) => WildcardList[];

/**
 * The styles Create or an agent has applied, to rank the lists that suit them first. `presetIds`
 * are `<packId>/<presetId>`; categories are the presets' category names.
 */
export interface WildcardRankContext {
  presetIds?: readonly string[];
  packIds?: readonly string[];
  categories?: readonly string[];
  /** Lists the active helpers recommend (paths or ids): they join "For your styles". */
  lists?: readonly string[];
}

/** What intake stores in `sourceSpec.metadata.wildcards`; the recipe reads it back. */
export interface WildcardJobMetadata {
  fields?: { path: string; template: string; resolved: string; picks: WildcardPick[] }[];
  negativePicks?: WildcardPick[];
  template: string;
  negativeTemplate: string | null;
  seed: number;
  mode: WildcardMode;
  index: number;
  picks: WildcardPick[];
}

/** The optional `wildcards` input of a job request. */
export interface WildcardRequestOptions {
  seed?: number;
  mode?: WildcardMode;
  /** `everyCombination` only: the job count the caller confirmed. It must equal the batch size. */
  confirmJobs?: number;
}

/** What adding the starter lists did: lists copied, and lists already there and left alone. */
export interface WildcardStarterResult {
  source: string;
  added: number;
  kept: number;
}
