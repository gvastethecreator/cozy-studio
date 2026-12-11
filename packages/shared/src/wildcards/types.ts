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

/** What the index says about one list, without its entries. */
export interface WildcardListInfo {
  /** `<source>:<path>`. */
  id: string;
  source: string;
  path: string;
  title: string;
  description: string | null;
  kind: WildcardListKind;
  entryCount: number;
  /** First 16 hex characters of the SHA-256 of the normalized entries. */
  listHash: string;
  /** The extension version for pack and extension lists; null for the user's own. */
  sourceVersion: string | null;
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
}

export type PromptSegment =
  | { type: 'text'; raw: string; text: string; start: number; end: number }
  | { type: 'token'; raw: string; token: WildcardToken; start: number; end: number };

/** The entry Studio chose for one token of one job. */
export interface WildcardPick {
  token: string;
  /** `<source>:<path>`, or the path alone when the list was not found. */
  list: string;
  sourceVersion: string | null;
  listHash: string;
  /** The text the token became, its nested tokens resolved. */
  value: string;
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

export type WildcardMode = 'perImage';

/** What intake stores in `sourceSpec.metadata.wildcards`; the recipe reads it back. */
export interface WildcardJobMetadata {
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
}
