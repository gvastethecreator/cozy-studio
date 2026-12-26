# ADR 0021: Wildcards and helpers: core prompt engine, declarative content

## Status

Accepted (2026-12-11). Amends [ADR 0015](0015-cozy-recipe-image-metadata.md) (it fills the recipe's reserved `resolvedPrompt` and `wildcards` fields and adds `depth` to a pick). It amends [ADR 0011](0011-declarative-extensions-and-style-pack-sources.md) (optional list and helper files in an extension) and the [ADR 0016](0016-code-extensions.md) contract (new contributions and permissions, Extension API 1.5.0).

Slice 1 has shipped: user lists, the `@` editor with chips, resolution at intake, the recipe fields and `studio_wildcards`. Slice 2 has shipped: lists from style packs and code extensions, ranking by applied styles, the browser sheet, Settings → Wildcards, the `wildcard_usage` table and the `perBatch` mode (see [Slice 2](#slice-2-pack-and-extension-lists)). Slice 3 has shipped: helpers and Extension API 1.5.0 (see [Slice 3](#slice-3-helpers)). Slice 4 has shipped: variables, multi-picks, folder tokens, inline choices, `everyCombination` and Prompt Templates (see [Slice 4](#slice-4-chains-templates-and-more-syntax)). Slice 5 starts with automatic tags from lists that opt in.

## Context

Users repeat the same prompt with one part changed: a subject, a haircut, a light setup. Other image tools solve this with wildcard files (`__list__`) that pick one line per image. Studio had no way to do it, and a batch of the same prompt gave near-identical images.

Wildcards touch four core seams at once: the Create prompt box, job intake for every caller, the `cozy` recipe and Library tags. A code extension would need a prompt-transform step in intake: an IPC call per job, and recipes that reproduce only while that extension runs. ADR 0019 moved workflow checks into Studio so they run without starting a process; a transform in a child process goes the other way.

## Decision

### Where it lives

- **D1. Core engine, declarative content.** Studio owns the syntax, parser, seeded resolver, limits, index, search, editor, intake step, recipe fields and agent tools (`packages/shared/src/wildcards/`, `apps/local-server/src/wildcards/`). Lists and helpers are content: user files now; style packs and extensions later carry them as static files. The engine never names a pack.
- **D3. User lists are plain files** in the Studio Data Folder: `Wildcards/<collection>/<category>/<list>.txt`. Each top folder is one Wildcard Collection, source id `user.<folder-slug>`; an optional `collection.json` gives its title and kind. One entry per line; a BOM is dropped, `#` starts a full-line comment, `n::text` gives a weight. Studio writes user lists only on request. Pack and extension lists stay read-only.

- **Starter lists.** Studio ships a `Starter` collection of common prompt terms in `apps/local-server/src/wildcards/starter/`. Nothing is written until the user (**Add starter lists** in Settings → Wildcards) or an agent (`studio_add_starter_wildcards`) asks. Then Studio copies only the missing files into `Wildcards/starter/`, and they are user lists from then on.

### Syntax

- **D2. Cozy tokens are the stored form.** `@{path}`, `@{source:path}`, and `@{path=value}` for a pinned value (`\}` and `\\` escape inside it). `\@{` is a literal `@{`. A list id is `<source>:<path>`; ids are lower case with `/` separators, spaces as `-`, no `.txt`.
- Foreign forms from other tools (`__path__`, `<wildcard:path>`, `<wc:path>`) convert to `@{path}` on paste and at intake, when that list exists. `__path/*__` converts to `@{path/*}` when that folder contains indexed lists. Unknown references stay as written.
- An entry may hold tokens (nesting), up to 6 levels and 200 tokens, with a cycle check.

### Editor

- **D4. A contenteditable editor** draws tokens as chips. The prompt string stays the truth: the editor parses it into text and chips and serializes back, with its own undo history. Copy and cut write tokens; paste reads plain text. Click a chip or focus it with Tab and press Enter or Space to edit its expression. Enter applies a single valid token and Escape returns to the prompt without changing it. A comma typed immediately after insertion goes before the automatic space.
- **D6. The `@` menu** lists matching lists and keywords (single entries). A list inserts a chip; a keyword inserts a pinned chip; Alt+Enter inserts the keyword as plain text. The menu is a listbox that never takes focus from the editor.
- A chip for an unknown list shows as missing, and Generate is blocked with the reason as its tooltip.

### Resolution at intake

- Studio resolves the prompt and the negative prompt once, at job intake on the server, for every caller: Create, MCP, workflows and extensions. A workflow extension's tokens stay opaque in its spec; intake resolves the final spec prompt.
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
- **Extension API.** `contributes.wildcards` is part of Extension API 1.5.0, which shipped whole with helpers in slice 3.
- **Ranking.** Match quality comes first. Among equal matches, a list linked to an applied preset ranks first, then one linked to its category, then any list of an applied pack, then favorites, then lists used in the last 14 days. The `@` menu shows the lists that suit the applied styles in their own group, **For your styles**, above the other lists. Create sends the applied styles as `presetIds` (`<packId>/<presetId>`), `packIds` and `categories`; intake reads them from the request's style layers.
- **Usage.** Migration 41 adds `wildcard_usage` (`list_id`, `uses`, `last_used_at`, `favorite`). Intake records one use per top-level list of each accepted job. A favorite is a star in the browser sheet (`POST /api/wildcards/favorites`, UI only). The table holds ranking state only, never entries.
- **Browser sheet.** **All wildcards…** at the end of the `@` menu, and **Open list** in a chip's popover, open a sheet with every list by source and category, search, favorites and the entries of one list. It inserts a list, pins an individual value or expands a template entry into editable prompt text. **Rescan** and **Open folder** are there too.
- **Settings → Wildcards.** `wildcards.enabled` turns the `@` menu off (tokens still resolve), `wildcards.disabledSources` leaves sources out of menus and prompts, and `wildcards.batchMode` sets the default mode. Agents change them with `studio_update_settings`.
- **`perBatch`.** Every image of a batch gets the picks of index 0. It moved forward from slice 4; `everyCombination` stays there.
- **Negative prompt.** The negative prompt uses the same editor, so its tokens show as chips.
- **Agent surface.** `studio_wildcards` takes `presetIds`, `packIds` and `categories`, returns `forStyles` and each source's `kind`, `version`, `packId` and `enabled`, and uses them for `resolve` too. `studio_generate` and `studio_plan_generation` take `wildcards.mode: perBatch`.

### Slice 3: helpers

- **Format.** A helper is an Agent Skills `SKILL.md` in a folder of the same name: front matter `name` (1 to 64 lower-case letters, digits and single hyphens) and `description` (at most 300 characters in Cozy), and `metadata` keys `cozy-title`, `cozy-packs`, `cozy-categories`, `cozy-workflows` and `cozy-wildcards` (comma lists). The body has a `## Brief` (at most 150 words) and may have `## Recipes`, one prompt line each. Tokens are estimated as characters / 4; a body over 5,000 tokens (4,000 in a pack) is skipped with a reason, never cut. Studio reads `SKILL.md` only: `references/`, scripts and `allowed-tools` are ignored.
- **Sources.** The user's `<Studio Data Folder>/Helpers/<name>/SKILL.md` (source `user`); a style pack's compiled file named in `files.helpers` (`{schemaVersion: 1, helpers: [{name, description, title?, links?, wildcards?, body}]}`, a Brief required, linked to its own pack); a code extension's `code.contributes.helpers` paths; and one core helper, `core:writing-image-prompts`, that names no pack. A user or extension helper without a Brief uses its description. Ids are `<source>:<name>`. The index rereads the user folder when its signature changes and extensions as wildcard sources do, at most once every 2 s.
- **Matcher.** One `matchHelpers` for every caller. Explicit helpers come first: pins (7), then ids asked for and a workflow's `helpers` defaults (6). Then automatic matches: the applied preset (5), its category (4), its pack (3), the open workflow (3) and a list in the prompt (1). The generic core helper (0) shows only when nothing else matches. A helper the user turned off never matches; asked for by id it answers 409 `helper_disabled`, and an unknown id 404 `helper_not_found`. Pins live in settings (`helpers.pinned`, at most 10) and apply to every caller.
- **Budget block.** `GET /api/helpers/context` (and `studio_helpers` with `budget`, 1 to 8,000, default 800) returns one text: the applied presets' optional `useWhen`, `avoidWhen` and `examples` (read from the pack's runtime file), then Briefs in order while they fit, then full bodies in place of Briefs while they fit, then the lists the included helpers recommend. Small models never choose; Studio does, with the matcher.
- **Create.** A book button next to the prompt shows the count of suggested helpers; its popover shows each Brief, the match reason, a pin and the recipe lines with **Use**, which inserts the line at the caret with its chips. Nothing is added by itself. Lists the active helpers recommend join **For your styles** in the `@` menu.
- **Settings → Helpers.** Every helper by source, with its size, a pin and an on/off switch (`helpers.disabled`), plus **Rescan** and **Open folder**. Agents change both lists with `studio_update_settings`.
- **Agent surface.** `studio_helpers` lists matches, reads helpers by id (`depth: brief|full`) or returns the budget block. `studio_find_styles` adds each preset's `helperIds` and notes and a top-level `helpers` hint list; `studio_plan_generation` adds `helpers` hints from the styles, the workflow and the prompt's lists; `studio_recipes` lists a workflow's default helpers. WebMCP mirrors `studio_helpers` as untrusted output, and `page_state` adds `activeHelpers` (ids and pins).
- **Extension API 1.5.0.** `contributes.wildcards`, `contributes.helpers`, `workflows[].helpers`, `ctx.wildcards` (permission `wildcards.read`), `ctx.helpers` and `host.helpers` (permission `helpers.read`), and error codes `not_found` and `helper_disabled`. See the [ADR 0016 amendment](0016-code-extensions.md#amendment-wildcards-and-helpers-extension-api-150).
- **No migration.** Helpers live in files and settings; the index is in memory.

### Slice 4: chains, templates and more syntax

- **Syntax.** `@{$name=list}` binds a pick that `@{$name}` repeats (one scope per resolved prompt; a use before the definition is `wildcard_invalid`). `@{list*n}` and `@{list*a-b}` take different entries joined by `, ` (at most 20). `@{folder/*}` picks from every list below a folder, each path once, from the source a short token would pick. `{a|b}` and `{2::a|b}` pick an inline option; only braces with a top-level `|` count, options may hold tokens, and `\{`, `\}`, `\|` are literals. The parser returns `text`, `token` and `choice` segments.
- **Picks.** An inline choice records a pick with the list id `{inline}`, a variable reuse `{variable}`. "Same picks" turns a plain token into a pinned token and every other form into the text it made.
- **`everyCombination`.** Item `i` of a batch takes combination `i`. The prompt's own choice points (unpinned tokens and variable definitions by entry, folders by entry of all their lists, inline choices by option) form a mixed-radix number, first point slowest; weights, multi-picks, reuses and anything inside entries stay random per job from the seed. The batch must hold exactly one item per combination and at most 16 (`wildcard_combinations`). Intake refuses a real batch until `wildcards.confirmJobs` equals the job count (`wildcard_unconfirmed`, which carries `jobs`); a plan skips that check and shows the count, so agents plan first and Create asks in a dialog with the count and, for ChatGPT, the credit estimate. Settings never keeps this mode as a default.
- **Prompt Templates.** A list with `kind: "template"` in `collection.json` holds whole prompts. As a token it behaves like any list. Selecting an individual template from the `@` menu, browser sheet or chip samples inserts its text as editable chips. The query used to open the sheet is excluded when saving. **Save prompt as template** (`POST /api/wildcards/templates`, `studio_save_prompt_template`) appends one line to `templates/saved` of a user collection and registers it as a template list. It never rewrites or removes a line, and refuses to touch an unreadable `collection.json`.
- **Create.** A picks control (each image, whole batch, every combination) shows beside the count while the prompt has wildcard syntax and lasts for the open view. A prompt that names a missing list or an undefined variable says so under the prompt as soon as it does, not only after Generate. `page_insert_wildcard` refuses an unknown list.
- **No migration, no Extension API change.**

### Slice 5: Library tags

- In a user collection, `{"lists":{"colors":{"tags":true}}}` in `collection.json` opts the colors list into automatic tags. Pack and extension lists use the same boolean on each list. The default is off.
- When `autoTagGenerated` is on and the job has no explicit filing, workflow and style tags come first, then literal picks of opted-in lists, then existing workspace tags mentioned in the resolved prompt. The same eight-tag limit covers all three. Studio uses the Library hashtag rules and skips invalid or overlong values (more than 64 characters).
- Only positive picks count. A pinned value uses its resolved list. Each nested pick uses its own source. A template cannot turn the words it gets from another list into tags. A multi-pick keeps its joined value for replay and adds `selections` with the list id, source version, list hash and value of each choice. Old records keep exactly the data they recorded.

- **Manual suggestions.** In Tags and collections, **Suggest from a list** opens enabled lists on demand, with opted-in lists first. The user can also choose an ordinary list without automatic tags. Template lists, entries containing wildcard syntax and invalid hashtags are excluded. Suggestions only edit the draft until **Add tags** is pressed.
- **Catalog.** The `wildcard` filter on `studio_catalog` and the catalog rows and ids routes accepts a list path across sources or its exact `source:path` id, optionally followed by `=value` for an exact pick. It reads only positive picks recorded by the job, including nested and individual multi-picks. For copies with no job, ZIP restore, image conversion with metadata, and External Output Source import (up to 64 MiB) index only list/value pairs from an embedded Cozy Recipe. This local index is stripped from catalog responses and ZIP manifests. A search never opens images, consults current lists or guesses from tags. Earlier copies without an index and images without a recorded recipe cannot match.

## Consequences

- No migration and no Extension API change in slice 1. The index lives in memory, rebuilt when the folder's signature changes.
- Every caller gets the same resolution, and a recipe reproduces without any extension running.
- The contenteditable editor is the main risk (IME, caret beside a chip, undo). The fallback is CodeMirror 6 behind the same props.
- Pinned picks carry their values in the prompt, so Same picks works even after a list is edited or removed.

## Slice 6. User list editing

Settings → Wildcards → Manage lists and the Create wildcard browser use the same editor. `GET /api/wildcards/text?id=…` returns one user file with comments, weights and a SHA-256 revision of the complete UTF-8 file. `POST /api/wildcards/save` creates a new list when the revision is omitted. Replacing a list requires the matching revision. A conflict leaves the file intact so the user can reconcile the text or save a copy.

Before replacing a file, Studio stores its original text under `.studio/.trash/wildcards/<source>/<unique id>/<original relative path>` in the Studio Data Folder. To recover it, copy the text from that file into the list editor and save. The editor checks the current revision again. `studio_wildcards` with `raw: true` and `studio_save_wildcards` provide the same operations to agents. Saving needs Organize or Full control.

### Collection transfer

`POST /api/wildcards/import` and `studio_import_wildcards` accept a new collection name and an absolute path inside an Allowed import folder. Agents need Organize or Full control. The server returns the new source id and counts without the local path. Studio validates the collection before writing it to a hidden staging directory under Wildcards. One rename makes it visible. An existing collection name, unsafe path, link or duplicate normalized list id stops the import.

The page never sends a path. The user picks or drops one file or one folder, and `POST /api/wildcards/import/upload?collection=…` receives the content as multipart form data: each part is one file and the part name is its path inside the picked folder. Picking it is the consent, so Allowed import folders do not apply. The request body is limited before Studio reads it, and the same name, size, format and staging rules follow.

Folders and ZIPs can include TXT lists, a root `collection.json` and Dynamic Prompts JSON or YAML. A single TXT, JSON or YAML file also works. Each nested key gives a folder or list name. A top-level array takes the file name. Arrays contain single-line strings, including `3::iris`, or objects such as `{"text":"iris","weight":3}`. Studio reads plain data only. It rejects YAML anchors, aliases, tags and directives before parsing with Bun.

Each input text file and each generated list is limited to 1 MiB. Input and generated text each have a 64 MiB budget. A ZIP can be up to 80 MiB. A transfer can contain up to 20,001 files and directories, with up to eight folder levels, 2,000 lists and 200,000 entries per collection. Each list can hold up to 10,000 entries of up to 300 characters.

Manage lists downloads a user collection with `GET /api/wildcards/export?source=user.<slug>`. The ZIP preserves TXT files and collection metadata. Import it under a new name to recover a copy. WebMCP offers neither imports nor downloads.

## Slice 7. Workflow instructions (Extension API 1.43.0)

A workflow can declare `instructionFields`, a list of paths relative to `recipeParams`. A path selects a string (`brief`), one indexed entry (`subjects[selected]`), a property of that entry (`layers[selected].brief`), numeric cells within a grid (`cells[grid*]`), or a property of each item (`points[*].label`). Only `points:json[*].label` decodes a JSON list. The label is the entire scope of that declaration. Options, identifiers, files and other leaves stay untouched. A workflow with `conditionalInstructions: true` returns the active subset in its checked proposal, including an empty list when the reviewed prompt already carries the instructions.

Create and MCP may need a preliminary proposal for the task and review. Intake looks up the enabled owner independently. For conditional fields it asks the server builder for the active paths. Studio resolves the original inputs once and runs the checked server builder with those values. It discards proposed directives and quality text and refuses a changed task. Run approval still sees the original controls. Prepared frames and rows carry a base prompt so their builder can render every copy from one choice. Styles binds its user inputs to the positions recorded by its compiler. Pack prose stays literal.

A workflow that prepares a saved run can use the existing `wildcards.read` permission and `ctx.wildcards.resolve` when it creates the run. Animation Sequence and Sprite Atlas resolve the prompt and shared instruction fields before writing the plan. They store the chosen text in the contract or base prompt and retain the templates for New choices. This action prepares a separate run. Every variant, retry, correction and reopened step uses the saved text. A frame or row edit may introduce its own choices at intake. Loading an older run never rerolls or rewrites it. This uses API 1.43.0 without a new contract.

For opted-in workflows and Styles, `everyCombination` counts the prompt, exclusions and active fields in that order, each parsed separately. A copy adds no choice. Equal tokens in different inputs are independent. The same mixed-radix plan drives Create, MCP and intake, with one seed, a maximum of 16 and confirmation of the actual job count. Fixed-size run steps retain their own dispatch rules. Without a declaration the existing prompt and exclusion behavior applies.

Recipe v2 keeps the original controls. Optional `wildcards.fields` records each concrete path, template, resolved text and picks. `negativePicks` records exclusion choices. Same picks uses the installed declaration and stored values. Retry replays the stored job. Older images and recipes remain readable without rewriting them or changing the database.
