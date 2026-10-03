# Cozy Studio Workflow Skills

This file describes local repo workflows for people and agents. It is not a glossary.
Canonical terms live in `CONTEXT.md`.

## Initial Cozy Studio Setup

1. Use the repo-local skill `skills/cozy-studio-setup/SKILL.md` to prepare a new checkout or repair a blocked welcome screen.
2. The copyable onboarding prompt must point to that skill and pass an app-readiness snapshot.
   Include repo, local API, Studio Library, `.env.local`, supported scripts, Bun/Codex diagnostic metadata, Codex Runtime Doctor capability, app-server, Local Codex Session, and readiness.
3. Automated setup must use supported repo commands: `bun install` when needed, `bun run studio:init`, `bun run dev`, `/api/health`, `/api/codex/session`, and `/api/app-server/start`.
4. If Codex CLI path, diagnostic metadata, or app-server support is unclear, run `bun run runtime:doctor`.
   Capability and app readiness decide setup, not an exact tool release.
5. If ChatGPT Sign in is missing, stop and ask the user to Sign in from Studio Settings.
   Then select the ChatGPT provider. Do not mark readiness complete without that session.
   Do not run `codex login` or start app-server unless the user explicitly wants the Codex provider.
6. Keep Provider Secrets out of SQLite, catalog metadata, logs, screenshots, docs, and committed files.
7. Close with `bun run test`, `bun run check`, and `bun run build`.
   For onboarding or frontend changes, also add visual verification.

## Update Dependencies And Basic CI

1. Treat `package.json`, `bun.lock`, `.github/workflows/ci.yml`, `README.md`, and `CONTRIBUTING.md` as the auditable baseline.
2. For dependency-update work, resolve current package metadata before editing.
   Use `npm view <package> version` for npm packages and official GitHub tags for actions.
3. Keep `packageManager`, CI, and the local runtime on the same Bun baseline.
4. If `vite`, `oxlint`, or `oxfmt` change, sync direct dependencies and `overrides`.
5. Use Bun to change dependencies and the lockfile.
   Do not edit `bun.lock` by hand.
6. Close with `bun install --frozen-lockfile`, `bun run check`, `bun run test`, and `bun run build`.
   Basic CI must follow the same contract.

## Add Or Change A Generation Provider

1. Keep Codex-first product semantics.
2. Add provider capability and settings behind Provider Boundary.
3. Keep Provider Secrets outside Studio Settings and SQLite.
4. Add a provider-specific compiler fixture before enabling execution.
5. Compile Generation Task Specs into compact provider-specific Compiled Provider Inputs.
6. Keep inline image data, API keys, provider endpoints, and secret-like metadata out of compiled payloads.
7. Return the same local contract as Codex jobs: job state, Local Asset, Catalog Entry, metadata, logs, and diagnostics.
8. Add tests for provider selection, input compilation, and failure reporting.
9. Keep provider capability `hasAdapter` false until a concrete executor can produce or import Local Assets.
10. Add a concrete executor module only after tests prove it returns the same Local Asset contract as Codex jobs.
    Then wire its explicit built-in case in `apps/local-server/src/providers/externalProvider.ts`.
11. For Google image API, use `apps/local-server/src/providers/googleExecutor.ts`.
    It accepts `GOOGLE_API_KEY`, `GEMINI_API_KEY`, or `NANO_BANANA_API_KEY` from backend env only.
    It calls Gemini `generateContent` and stores inline image output as Local Assets.
    It must not serialize secrets or input image bytes into transcripts.
12. For Google `image_edit`, require an `input` or `external_output` asset with `localPath`.
    Import hosted `sourceUrl` assets into local managed storage before execution.
13. For fal.ai, use `apps/local-server/src/providers/falExecutor.ts`.
    It accepts `FAL_KEY` or `FAL_API_KEY` from backend env only.
    It retries transient request or download failures and writes assets and transcripts into the Studio Library.
    It records no-secret transcript diagnostics.
    It must not serialize secrets into Provider Inputs, logs, transcripts, or API responses.
14. For fal.ai task assets, use `apps/local-server/src/providers/falAssetInputs.ts`.
    Hosted `sourceUrl` refs can map to `image_url`, `mask_url`, `control_image_url`, and `reference_image_urls`.
    Local `localPath` refs upload through `apps/local-server/src/providers/falStorageUpload.ts`.
    Compact Provider Inputs omit inline asset bytes.
    Import those bytes as `localPath` or `sourceUrl` before execution.
15. For fal.ai `image_edit`, require an `input` or `external_output` asset before network execution.
    Do not let edit jobs run as text-only generation by accident.

Do not add provider-specific task names such as `fal_spritesheet` or `comfy_texture`.
Use provider-agnostic Generation Tasks plus provider settings.

## Add Or Change A Recipe Module

1. Each recipe has one file, `lib/recipeModules/<id>.ts`. It holds the metadata (title, description, default task, supported tasks and providers) and the parameter schema (group, control, default, options, min/max/step, required flags).
2. The same file owns the recipe behavior: task choice, reference roles and instructions, variation scope, derived params, prompt fragments, and Recipe Provider Directives. Directives are the only recipe text sent to providers.
3. Register the recipe in `lib/recipeModules/registry.ts`. The spec builder in `taskSpec.ts` is generic; do not add recipe switches there.
4. Put form requirements and output summaries in `packages/shared/src/recipePolicies/<id>.ts`. The server checks them too.
5. Put startup rules (output background, reference limits) in `lib/recipeModules/composerRules.ts`. Keep that file light: the entry chunk loads it.
6. Workflows with runs (Animation Sequence, Sprite Atlas) reconcile on the server through a workflow run participant. The browser only shows run state.
7. Avoid putting provider-ready prompt text inside React components.
8. Keep UI as parameter collection and preview.
9. Let providers compile task specs into their own payloads.
10. Store rich task spec for traceability.
    Send compact provider input for execution.

A Recipe Module is not a React page.
The page can host the UI.
The workflow contract must stay pure and testable.

Run `bun run recipes:catalog -- --query=<text> --limit=20` to inspect Recipe Modules by text.
Add `--task=<task>`, `--provider=<provider_id>`, `--parameter=<param_id>`, `--examples`, or `--json` for agent-ready output.
Run `bun run recipes:verify` before closing broad recipe work.
The command reports Recipe Module catalog coverage, default task support, and provider coverage.
It also reports duplicate parameter ids, enum options, slider types, and required or default conflicts.
It reports provider-independent examples, React surface boundaries, and prompt evaluation.
Run `bun run recipes:examples:verify` when changing future asset-task blueprints.
Examples must stay `example_only`, provider-independent, and Codex-first (`codex`, `dry_run`) until UI, builders, and adapters are explicit.
Run `bun run recipes:source:verify` when changing recipe UI or module plumbing.
It blocks React recipe surfaces from importing task-spec builders, Recipe Provider Directives, or provider compilers.
Run `bun run recipes:evaluate:live -- --recipe=<id> --out=logs/recipe-prompt-quality` to plan a live Codex quality comparison without creating jobs.
Add `--execute` to queue real legacy-vs-directives jobs through the local backend.
Record JSON plus Markdown review templates.
Keep only job or catalog refs plus transcript paths in the repo-local report.

## Build Or Change Animation Sequence Workflow

1. Keep `animation-sequence` frame-by-frame.
   Do not add native video generation or provider-specific video task names.
2. Store run folders under the Studio Library at `outputs/animation-sequence/<runId>`.
3. Generate frames through provider-independent `image_generate` and `image_edit` tasks.
4. Keep frame planning, derived params, prompt fragments, provider directives, and contracts in tested non-React helpers.
5. The UI can prepare runs, inspect prompts, queue a selected frame, sync generated Catalog images, attach a frame, export GIF, and run QA.
6. GIF is the minimum export.
   Normal export must require every planned frame unless an explicit force path is added and tested.
7. Frame attachment must use managed Catalog images or backend-validated paths inside the Studio Library.
8. Do not write generated frames, GIFs, run JSON, logs, or Studio Library data to the repository.
9. Keep QA explicit.
   Missing frames, missing GIF, dimension issues, and blocked frames must be visible in run state.

Focused validation:

```bash
bun run test -- packages/shared/src/animationSequenceContracts.test.ts lib/recipeModules apps/local-server/src/animationGifEncoder.test.ts apps/local-server/src/animationSequenceRoutes.test.ts apps/local-server/src/animationSequenceRunReconciler.test.ts
bun run recipes:catalog -- --query=animation --limit=20
bun run recipes:verify
bun run recipes:source:verify
```

## Build Or Change Sprite Atlas Workflow

1. Use the repo-local skill `skills/sprite-atlas-builder/SKILL.md`.
2. Keep `spritesheet` as the quick one-shot grid recipe.
   Use `sprite-atlas` for runtime-ready atlas runs.
3. Store run folders under the Studio Library at `outputs/sprite-atlas/<runId>`.
4. The UI can prepare runs, create handoff jobs, import real row strips, compose fixture smoke atlases, and run QA.
   It must not create fake row art for user-facing completion.
5. Row generation handoff jobs must point to `sprite-request.json`, `prompts/<row>.txt`, `references/layout-guides/<row>.png`, optional identity anchor, and the expected raw row output.
6. Blocked generation must write structured blocked sidecars with `reasonKind`, `userMessage`, and `suggestion`.
7. Use `manifest.json.frame_layout` as runtime source of truth.
   Do not infer frame rectangles from alpha at runtime.
8. Treat deterministic fixture atlases as workflow smoke evidence only.
   Representative art validation requires imagegen-backed row sources.

Focused validation:

```bash
bun run test -- packages/shared/src/spriteAtlasContracts.test.ts lib/recipeModules.test.ts apps/local-server/src/spriteAtlasRoutes.test.ts
bun run recipes:verify
```

## Add Or Change A Style Preset

Style packs, presets, cards and curation live in the private `cozy-styles-dev` repository next to this checkout, not in Studio. Its README covers authoring, validation, card generation and releases. Studio loads style packs only as installed Cozy Extensions (ADR 0011).

In Studio, import manifest contracts from `components/recipes/styles/manifestTypes.ts` and runtime or UI contracts from `components/recipes/styles/runtimeTypes.ts`. Use `StyleRuntimePack`, `StyleRuntimePreset`, `STYLE_RUNTIME_PACK_SUMMARIES`, `loadStyleRuntimePack()` and `loadStyleRuntimePacks()` for new code.

Run `bun run styles:render:verify` after changing Styles UI grouping or virtualized rendering. It measures mounted, eager and placeholder sections per installed pack from `styleBrowserRenderPlan`. For major Styles UI changes, check `fixture_pack` in the browser, or run `bun run styles:browser:verify -- --url=http://localhost:17222/#recipe-styles`.

## Audit Token Usage

1. Compare Generation Task Spec size vs Compiled Provider Input size.
2. Move stable boilerplate into Provider Session Contract.
3. Remove repeated prompt instructions before reducing creative detail.
4. Keep source spec complete for traceability.
5. Log or expose compact input only when safe and useful for debugging.
6. Keep Codex imagegen stable instructions in `apps/local-server/src/codex/imagegenContract.ts`.
   Provider compilers and Codex threads must reuse that contract instead of copying boilerplate.
7. Change Recipe Provider Directives only after a focused test proves the compact payload still carries required task detail.
8. Prefer filtered tooling commands (`bun run test -- <file>`, `bun run check -- <file>`) while iterating so broad gates run only at closeout.
9. Use `createProviderInputMetrics()` when adding token or size diagnostics.
   Keep source spec size, compiled input size, compiled payload size, asset count, inline-asset state, and Provider Session Contract id consistent.
10. Treat inline asset bytes as a preflight signal, not debug data.
    Never serialize inline image bytes into Compiled Provider Input logs.

Token savings must come from better compilation, not weaker recipes.

Run `bun run providers:audit` to inspect Recipe Module and provider conformance rows.
The report includes source spec size, compiled payload size, prompt estimates, Recipe Provider Directives coverage, and inline-data or secret leak checks.
Run `bun run providers:verify` before changing provider compilers or the legacy Recipe Context fallback for old stored specs.
Run `bun run providers:source:verify` after backend route, worker, or provider-boundary changes.
It blocks route handlers and non-provider backend modules from importing provider compilers, shared hosted result internals, or concrete hosted or local executors.
Run `bun run providers:preflight` before external adapter work.
It reports Provider Secret source names and local runtime endpoint state without exposing secret values.
Settings reads the same non-secret contract through `/api/providers/preflight`.

Use `apps/local-server/src/providers/externalProvider.ts` as the adapter shell for hosted or local providers.
It can compile inputs and fail with preflight diagnostics.
Only a concrete executor makes a provider executable.
Grok Imagine, Google, fal.ai, and ComfyUI are explicit built-in cases.
Do not add a runtime registry unless the product gains a real plugin contract.

For Grok Imagine, use `apps/local-server/src/providers/grokImagineInput.ts`, `grokImagineExecutor.ts`, `apps/local-server/src/grokRuntimeDoctor.ts`, and `packages/shared/src/grokImagineContract.ts`.

- Reuse the CLI-owned `grok login`.
- Never add `XAI_API_KEY` to Studio Settings.
- Parse the live `grok models` list, including `Default model:` and dash bullets.
- Use the Runtime Doctor default model when `GROK_IMAGE_MODEL` and Settings do not override.
- Omit `--model` when the compiled model is empty.
- Run one fresh strict headless session per Job with only `image_gen` or `image_edit`.
- Disable memory, web, plans, and subagents.
- Require exact one-image validation.
- Do not retry automatically after a possibly billable call.
- Home and Styles are the current Grok product slice.
- Styles accepts up to five managed local Library images.
- Those references can cross into `image_edit`.
- Reject unsupported ratios, missing models, remote-only assets, and non-Grok recipes at job intake and in the Generate dock.
- Copy generated session media into the Library.
- Leave Grok-owned session history untouched.
- The verified CLI floor is Grok Build 0.2.114.
- This checkout is proven against 1.0.4.

Use `apps/local-server/src/providers/externalProviderResults.ts` for hosted image result handling before adding provider-specific download or transcript code.
Keep retry policy, image URL extraction, mime or ext inference, asset writes, transcript writes, and secret redaction shared.
Do this unless a provider truly needs a different contract.

For ComfyUI, use `apps/local-server/src/providers/comfyExecutor.ts`.
It requires `COMFY_API_URL` or `COMFYUI_API_URL` plus `COMFY_WORKFLOW_TEMPLATE_PATH`.
The template must be a Comfy workflow JSON with `{{prompt}}` and optional `{{negativePrompt}}` placeholders.
The executor submits `/prompt`, polls `/history/{prompt_id}`, imports the first `/view` image into the Studio Library, and records only compact no-secret diagnostics.

## Audit And Compact Local Storage

1. Start with Studio Settings -> Storage Maintenance for interactive work, or `bun run storage:audit` for automation.
   It reports database size, WAL/SHM size, row counts, oversized JSON fields, and inline `data:image` markers.
   It also reports missing thumbnails, reference dedupe stats, tooling-log size, and Studio Library directory sizes.
   It does not print prompts, transcript text, secrets, or inline image data.
2. Use `bun run storage:compact` for dry-run planning only.
   It reports how many historical inline image payloads the plan omits and whether adjacent `localPath` files make them recoverable.
3. Write compaction is intentionally guarded.
   Stop the local server.
   Review the dry-run output.
   Then run `bun run storage:compact -- --write --confirm=compact-inline-payloads`.
   Add `--vacuum` only after a successful write plan if you want SQLite file-size reclamation.
4. Use `bun run storage:thumbnails:backfill` to dry-run missing historical catalog thumbnail rows in bounded batches.
   Write mode requires `--write --confirm=backfill-thumbnails`.
   Review source-missing counts before writing because those rows need orphan cleanup instead of thumbnail generation.
5. Compaction can make old inline-only assets non-retryable when no local reference can be reconstructed.
   The command marks omitted payloads explicitly instead of pretending the bytes still exist.
6. Do not run write compaction as a release gate or automatic migration.
7. Do not delete duplicate reference files until a content-addressed Reference Store exists.
8. Use Storage Maintenance or `bun run tooling:logs:prune` when repo-local `logs/tooling` history needs manual cleanup.
   Normal tooling runs prune timestamped logs automatically.

## Harden Generation Queue

1. Validate `Generation Task Spec` before enqueue when a job carries `sourceSpec`.
2. Local queued jobs with `metadata.workspaceId` or `metadata.batchId` must use `batch-*` batch ids and `spec-batch-*` spec ids.
3. After backend reference persistence, provider execution must not receive inline `data:image/*;base64` task assets.
   Assets must be hydrated to `localPath` or accepted `sourceUrl`.
4. Return normalized validation fields (`code`, `field`, `reason`, `issues`) so UI and agents can diagnose without backend stack traces.
5. Keep reference persistence in `apps/local-server/src/referenceManager.ts`.
   Do not let route handlers or providers write ad-hoc reference files.

Focused coverage:

```bash
bun run test -- packages/shared/src/generationContracts.test.ts apps/local-server/src/jobRoutes.test.ts
bun run check -- packages/shared/src/generationContracts.ts packages/shared/src/generationContracts.test.ts apps/local-server/src/jobRoutes.ts apps/local-server/src/jobRoutes.test.ts
```

## Improve Generation Quality

1. Keep quality semantics in provider-independent `Generation Task Spec.quality`, not React surfaces.
2. Use compact quality presets (`image_general`, `image_edit`, `style_reference`, `sprite_sheet`, `texture`, `product_or_ui_asset`) to add intent without restoring huge Recipe Context prompts.
3. Providers compile quality sections with `composeGenerationQualityPromptSections()` before recipe directives.
   Then they keep stable output rules in Provider Session Contract.
4. Do not duplicate the base prompt or `negativePrompt` inside quality fields.
   Only add real structured hints such as style, color, constraints, and reference-role instructions.
5. For live evidence, run dry evaluation first and store only job, catalog, or transcript refs plus reviewer notes.
6. The repo-local `skills/imagegen/SKILL.md` must understand recipe-generated jobs with or without UI.
   Plain Codex prompts plus recipe id, preset, task, and params are valid.
   `/imagine` is not required.
   The skill must preserve each Recipe Module output shape instead of flattening everything into generic image generation.

Focused validation:

```bash
bun run test -- packages/shared/src/generationContracts.test.ts lib/recipeModules.test.ts apps/local-server/src/providers/codexProvider.test.ts apps/local-server/src/providers/externalProviderInputs.test.ts scripts/evaluate-recipe-prompts.test.ts
bun run providers:verify
bun run recipes:verify
```

## Add UI Or Settings Configuration

1. Ask: is this Bootstrap Configuration, Studio Settings, or Provider Secret?
2. Bootstrap Configuration: `.env.local`, ports, initial library path, and dev flags.
3. Studio Settings: editable non-secret preferences stored with Studio Library.
4. Provider Secret: backend-only secret source, never SQLite or catalog.
5. Expose secret state as configured, missing, or invalid only.
6. Expose runtime preflight source names only.
   Never show actual secret values or endpoint values.
7. Open settings from Command Center.
8. Keep Studio Library roots clean.
   Internal state belongs in `.studio/`.
   Generated images and exports belong in `outputs/`.
9. Output organization preferences can control subfolders by date, provider, model, or recipe and file-name templates.
   Keep defaults readable.
   Do not expose secret or provider endpoint values.

## Work With Output Folders

1. Detect likely External Output Sources.
2. Let the user register the source.
3. Registration only records path intent.
   It must not import, delete, move, tag, or catalog files by itself.
4. Import selected image files by copying them into Studio Library before catalog, delete, move, or tag.
5. Run catalog operations only on managed Local Assets.
6. Preserve the original external folder unless the user explicitly asks for cleanup.

## Maintain The Catalog-First UI

1. Treat Image Catalog / Catalog Entries as the durable read model.
2. Render grid, trash, job results, and workspace views from Catalog Entries rather than browser batch state.
3. Put Catalog Entry grouping and filtering in `lib/studioCatalogView.ts`.
4. Put Catalog Entry UI image materialization in `lib/studioCatalogImageAdapter.ts`.
   Derive the legacy workspace JSON shape only in `lib/studioLegacyWorkspaceSnapshotExport.ts` when exporting.
5. Do not read `catalog-cache`, `GlobalContext`, or `useIndexedDBStorage` from `useCatalog`.
6. Run `bun run catalog:source:verify` after changing catalog or grid read paths.

## UI Cleanup

1. Global status and entry points go to Command Center.
2. Heavy detail panels become Demand-Mounted Surfaces.
3. Do not keep hidden diagnostics, activity, provider internals, or animated effects mounted.
4. Keep toolbar scannable: summaries and commands, not full settings.
5. Make sure that rendered UI works after substantial visual changes.
6. Run `bun run ui:chunks:verify` after bundle-splitting work.
   `bun run build` already runs the same guard after the UI build.
7. Run `bun run ui:source:verify` after changing demand-mounted UI boundaries.
   It blocks known heavy imports from returning to startup or source shells.
   `bun run validate:full` runs it before build.

Current chunk budgets:

- `index-*`: max 500 KB
- `StudioGenerationDock-*`: max 80 KB, loaded only when the generation dock is visible
- `localGenerationRun-*`: max 80 KB, loaded only when generation starts
- `StylesRecipe-*`: max 80 KB
- `StylePresetCatalogSearchSurface-*`: max 20 KB
- `CameraAnglesRecipe-*`: max 40 KB
- `three.module-*`: max 800 KB, demand-loaded Camera viewport only
- `jszip.min-*`: max 120 KB, demand-loaded ZIP export only
