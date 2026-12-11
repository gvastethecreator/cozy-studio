# ADR 0021: Wildcards and helpers: core prompt engine, declarative content

## Status

Accepted (2026-12-11). Amends [ADR 0015](0015-cozy-recipe-image-metadata.md) (it fills the recipe's reserved `resolvedPrompt` and `wildcards` fields and adds `depth` to a pick). Later slices amend [ADR 0011](0011-declarative-extensions-and-style-pack-sources.md) (optional list and helper files in an extension) and the [ADR 0016](0016-code-extensions.md) contract (new contributions and permissions).

Slice 1 has shipped: user lists, the `@` editor with chips, resolution at intake, the recipe fields and `studio_wildcards`. Slice 2 has shipped: lists from style packs and code extensions, ranking by applied styles, the browser sheet, Settings → Wildcards, the `wildcard_usage` table and the `perBatch` mode (see [Slice 2](#slice-2-pack-and-extension-lists)). Helpers, chains, the other batch modes and tags come in later slices.

## Context

Users repeat the same prompt with one part changed: a subject, a haircut, a light setup. Other image tools solve this with wildcard files (`__list__`) that pick one line per image. Studio had no way to do it, and a batch of the same prompt gave near-identical images.

Wildcards touch four core seams at once: the Create prompt box, job intake for every caller, the `cozy` recipe and Library tags. A code extension would need a prompt-transform step in intake: an IPC call per job, and recipes that reproduce only while that extension runs. ADR 0019 moved workflow checks into Studio so they run without starting a process; a transform in a child process goes the other way.

## Decision

### Where it lives

- **D1. Core engine, declarative content.** Studio owns the syntax, parser, seeded resolver, limits, index, search, editor, intake step, recipe fields and agent tools (`packages/shared/src/wildcards/`, `apps/local-server/src/wildcards/`). Lists and helpers are content: user files now; style packs and extensions later carry them as static files. The engine never names a pack.
- **D3. User lists are plain files** in the Studio Data Folder: `Wildcards/<collection>/<category>/<list>.txt`. Each top folder is one Wildcard Collection, source id `user.<folder-slug>`; an optional `collection.json` gives its title and kind. One entry per line; a BOM is dropped, `#` starts a full-line comment, `n::text` gives a weight. Studio reads these files and never writes them; it creates the `Wildcards` folder only when the user asks to open it.

### Syntax

- **D2. Cozy tokens are the stored form.** `@{path}`, `@{source:path}`, and `@{path=value}` for a pinned value (`\}` and `\\` escape inside it). `\@{` is a literal `@{`. A list id is `<source>:<path>`; ids are lower case with `/` separators, spaces as `-`, no `.txt`.
- Foreign forms from other tools (`__path__`, `<wildcard:path>`, `<wc:path>`) convert to `@{path}` on paste and at intake, but only when that list exists; other text stays as written.
- An entry may hold tokens (nesting), up to 6 levels and 200 tokens, with a cycle check.

### Editor

- **D4. A contenteditable editor** draws tokens as chips. The prompt string stays the truth: the editor parses it into text and chips and serializes back, with its own undo history. Copy and cut write tokens; paste reads plain text.
- **D6. The `@` menu** lists matching lists and keywords (single entries). A list inserts a chip; a keyword inserts a pinned chip; Alt+Enter inserts the keyword as plain text. The menu is a listbox that never takes focus from the editor.
- A chip for an unknown list shows as missing, and Generate is blocked with the reason as its tooltip.

### Resolution at intake

- Studio resolves the prompt and the negative prompt once, at job intake on the server, for every caller: Create, MCP, workflows and the Prompt Wizard. A workflow extension's tokens stay opaque in its spec; intake resolves the final spec prompt.
- **D5. A new pick per image** (`perImage`): item `i` of a batch uses `seed + i`. The seed is the caller's `wildcards.seed`, otherwise a hash of the batch `requestId`, so a resent batch gets the same picks. The single-job path uses a random seed unless one is given. The generator is mulberry32.
- The batch route resolves each item before automatic filing, so prompt tags read the resolved text. An item that already carries `sourceSpec.metadata.wildcards` is not resolved again, so a retried job keeps its picks.
- Providers, style compilation and `providerPrompt` see the resolved text. `sourceSpec.metadata.wildcards` keeps `{template, negativeTemplate, seed, mode, index, picks}`.
- A short token resolves by precedence: user collections (the most recently changed first), then the packs whose styles the request applies, then other packs by `displayOrder`, then code extensions.
- An unknown list answers 400 `wildcard_unknown` with `missing`; a cycle, depth or size limit answers 400 `wildcard_invalid` with `reason`.

### Recipe

- The recipe stays version 2. `prompt` holds the template (the prompt Create restores), `resolvedPrompt` the text after wildcards and before styles, and `wildcards` `{seed, mode, index, picks}`. A pick is `{token, list, sourceVersion, listHash, value, depth}`; `listHash` is the first 16 hex characters of the SHA-256 of the list's normalized text, and `depth` is 0 for a token written in the prompt (a recipe without it reads as 0).
- The A1111 `parameters` text keeps the resolved prompt on its first line and adds a `Template` field.
- Load from image restores the template, so the next generation makes new picks. A toast offers **Same picks**, which restores the prompt with the depth-0 picks pinned, so it reproduces even if the list changed or is gone. A missing list is named in the restore warning.

### Limits

`packages/shared/src/wildcards/limits.ts` holds them: 300 characters an entry, 10,000 entries and 1 MiB a list, 2,000 lists and 200,000 entries a source, folders 8 deep, 6 nesting levels, 200 tokens and 65,536 resolved characters a prompt. A file over a limit is skipped with a reason that `studio_wildcards` reports.

### Agent surface

- `studio_wildcards` (read) searches lists and keywords, reads a list in pages, and previews a resolution with a seed (`POST /api/wildcards/resolve`), spending nothing.
- `studio_plan_generation` and `studio_generate` take `wildcards: {seed?, mode?}`. The plan resolves every job and returns each job's resolved prompt and picks with the seed it used; passing that seed to `studio_generate` gives the same picks.
- WebMCP mirrors `studio_wildcards` and adds `page_insert_wildcard`, which inserts a chip at the caret of the open Create prompt.
- Rescan and Open folder are UI only.

### Helpers and later slices

- **D7, D7b. Helpers** are guides for writing prompts: each is an Agent Skills `SKILL.md` in its own folder, with Cozy fields in `metadata` and a required `## Brief`.
- **D8.** Applied styles suggest helpers; workflows, extensions and agents can also invoke them, automatically or by id.
- **D9.** Slice 1 ships first. Helpers, pack lists, Extension API 1.5.0 (`contributes.wildcards`, `contributes.helpers`, `ctx.wildcards`, `ctx.helpers`) and their migrations come in later slices, each recorded here when it lands.

### Slice 2: pack and extension lists

- **Sources.** A style pack ships lists in the file its manifest names in `files.wildcards`; `stylePack.wildcardsCount` is an optional count for badges. A code extension names one file in `code.contributes.wildcards`. Both files use the compiled format `{schemaVersion: 1, lists: [{path, title?, description?, kind?, entries, links?, tags?}]}`: an entry is a string (`3::text` sets a weight) or `{text, weight}`, and `links` names the pack's own preset ids (`presets`) and category names (`categories`) the list suits. The source id is the extension id, and each pick's `sourceVersion` is the extension version. Studio reads the files and starts no process. The source loader rereads them when an extension is installed, removed, enabled, disabled or updated, at most once every 2 s.
- **Extension API.** `contributes.wildcards` is part of Extension API 1.5.0, which ships whole with helpers in slice 3. Until then Studio reads the field internally and the published API stays 1.4.0.
- **Ranking.** Match quality comes first. Among equal matches, a list linked to an applied preset ranks first, then one linked to its category, then any list of an applied pack, then favorites, then lists used in the last 14 days. The `@` menu shows the lists that suit the applied styles in their own group, **For your styles**, above the other lists. Create sends the applied styles as `presetIds` (`<packId>/<presetId>`), `packIds` and `categories`; intake reads them from the request's style layers.
- **Usage.** Migration 41 adds `wildcard_usage` (`list_id`, `uses`, `last_used_at`, `favorite`). Intake records one use per top-level list of each accepted job. A favorite is a star in the browser sheet (`POST /api/wildcards/favorites`, UI only). The table holds ranking state only, never entries.
- **Browser sheet.** **All wildcards…** at the end of the `@` menu, and **Open list** in a chip's popover, open a sheet with every list by source and category, search, favorites and the entries of one list. It inserts a list, or one value as a pinned chip. It never writes a list file; **Rescan** and **Open folder** are there too.
- **Settings → Wildcards.** `wildcards.enabled` turns the `@` menu off (tokens still resolve), `wildcards.disabledSources` leaves sources out of menus and prompts, and `wildcards.batchMode` sets the default mode. Agents change them with `studio_update_settings`.
- **`perBatch`.** Every image of a batch gets the picks of index 0. It moved forward from slice 4; `everyCombination` stays there.
- **Negative prompt.** The negative prompt uses the same editor, so its tokens show as chips.
- **Agent surface.** `studio_wildcards` takes `presetIds`, `packIds` and `categories`, returns `forStyles` and each source's `kind`, `version`, `packId` and `enabled`, and uses them for `resolve` too. `studio_generate` and `studio_plan_generation` take `wildcards.mode: perBatch`.

## Consequences

- No migration and no Extension API change in slice 1. The index lives in memory, rebuilt when the folder's signature changes.
- Every caller gets the same resolution, and a recipe reproduces without any extension running.
- The contenteditable editor is the main risk (IME, caret beside a chip, undo). The fallback is CodeMirror 6 behind the same props.
- Pinned picks carry their values in the prompt, so Same picks works even after a list is edited or removed.
