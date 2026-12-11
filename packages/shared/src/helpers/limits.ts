// Helper limits (ADR 0021). No imports: the browser, the server and scripts read the same numbers.

/** Characters of a helper's `description`; the Agent Skills standard allows 1,024, Cozy 300. */
export const HELPER_MAX_DESCRIPTION_CHARS = 300;
/** Words of the `## Brief` section: about 250 tokens, all a small local model gets. */
export const HELPER_MAX_BRIEF_WORDS = 150;
/** Estimated tokens of the whole body; a longer helper is skipped with a reason, never cut. */
export const HELPER_MAX_BODY_TOKENS = 5_000;
/** The same limit for a style pack's helpers, which ride along with every prompt for its styles. */
export const HELPER_MAX_PACK_BODY_TOKENS = 4_000;
/** Bytes of one `SKILL.md` or one compiled `helpers.json`. */
export const HELPER_MAX_FILE_BYTES = 256 * 1024;
/** Helpers one source may hold. */
export const HELPER_MAX_PER_SOURCE = 200;
/** Recipe lines kept from `## Recipes`, and characters of one line. */
export const HELPER_MAX_RECIPES = 24;
export const HELPER_MAX_RECIPE_CHARS = 600;
/** A qualified helper id: `<source>:<name>`. */
export const HELPER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,199}:[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Helper ids in one request. */
export const HELPER_MAX_IDS = 10;
/** Token budget of one context block. */
export const HELPER_MAX_BUDGET = 8_000;
export const HELPER_DEFAULT_BUDGET = 800;
/** Helpers a hint (`studio_plan_generation`, `studio_find_styles`) names. */
export const HELPER_HINT_COUNT = 3;
