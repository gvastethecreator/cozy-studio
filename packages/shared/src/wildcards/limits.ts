// Wildcard limits (ADR 0021). No imports: the browser, the server and scripts read the same numbers.

/** Characters of one entry after trim; a longer line is skipped. */
export const WILDCARD_MAX_ENTRY_CHARS = 300;
export const WILDCARD_MAX_ENTRIES_PER_LIST = 10_000;
/** Bytes of one list file; a larger file is skipped with a reason. */
export const WILDCARD_MAX_FILE_BYTES = 1024 * 1024;
/** Text one import reads, and the largest ZIP it opens. */
export const WILDCARD_MAX_IMPORT_BYTES = 64 * 1024 * 1024;
export const WILDCARD_MAX_ZIP_BYTES = 80 * 1024 * 1024;
/** The list formats an import reads, alone, in a folder or in a ZIP. */
export const WILDCARD_IMPORT_EXTENSIONS = ['.txt', '.yaml', '.yml', '.json'] as const;
export const WILDCARD_MAX_LISTS_PER_SOURCE = 2_000;
export const WILDCARD_MAX_ENTRIES_PER_SOURCE = 200_000;
/** Lists inside entries inside lists: a deeper chain is a `wildcard_invalid` error. */
export const WILDCARD_MAX_DEPTH = 6;
/** Tokens resolved for one prompt, nested ones included. */
export const WILDCARD_MAX_TOKENS = 200;
/** The prompt limit of the recipe and the job (`MAX_TEXT`). */
export const WILDCARD_MAX_RESOLVED_CHARS = 65_536;
/** Folder levels Studio walks below a collection folder. */
export const WILDCARD_MAX_FOLDER_DEPTH = 8;
/** Entries one multi-pick token (`@{list*n}`) may take. */
export const WILDCARD_MAX_MULTI = 20;
/** Jobs one every-combination batch may make: the batch item limit. */
export const WILDCARD_COMBINATION_JOB_LIMIT = 16;
