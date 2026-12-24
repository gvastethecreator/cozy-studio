# ADR 0019: Workflow extensions

## Status

Accepted (2026-12-10). Amended 2026-12-19. The owner ended the deferral of built-in workflow removal. See [Removal before 1.0.0](#amendment-removal-before-100-2026-12-19).

Amends [ADR 0016](0016-code-extensions.md) (code extensions) and touches [ADR 0011](0011-declarative-extensions-and-style-pack-sources.md) (workflow modules), [ADR 0015](0015-cozy-recipe-image-metadata.md) (embedded recipe) and [ADR 0017](0017-modular-providers.md) (modular providers).

[ADR 0023](0023-3d-model-attachments.md) amendment (2026-12-19). Extension API 1.28.0 allows `model_generate` in `tasks.supported` with `model_output` in `requires.features`. The contribution uses exactly one input image and can leave the prompt empty. Studio selects the GLB output contract and checks provider capabilities at intake.

Implemented so far: the `workflows` contribution in the manifest, the workflow listing, `buildSpec` over IPC, the spec checks before intake and the MCP path (Extension API 1.3.0); the Create slot with the UI `buildSpec` and the first host kit, `host.create.Layout`, `host.create.Results` and `host.ui.ControlDropdown` (1.3.1); `category`, `icon`, `card` and `requires` (provider features in place of the hard-coded provider lists, for built-in workflows too), with extension recipe ids in the picker, the hash route and Library and job labels (1.3.2). `CozyRecipeV2` and load recipe (D-e) are in place: an older `paramsVersion` runs the optional UI `upgradeParams` (same page and 10 s limit as `buildSpec`), a newer one restores the keys that pass the schema, and both name the keys they dropped; **Get** and **Enable** buttons open Settings → Extensions on the extension's entry; the server keeps a label cache by recipe id (`workflow-labels.json`, titles only, 200 entries) that names a workflow in the Library filter, job labels, warnings and agent answers after an uninstall (1.21.0). First-run installation and permission review (D-a) are in place. The rest of the host kit and the run services followed in later minors: provider presets took 1.4.0 (see ADR 0016) and the run services landed as 1.11 to 1.14.

## Context

The user decided that every Create workflow becomes its own extension, so each one can improve and release on its own: Character Lab, Sprite Atlas, Animation Sequence, Camera View, Cinematic Storyboard, Timeline Frame, Character Sheet, Sprite Sheet, Remaster and Visual Perception. Each becomes a code extension in `cozy-extensions`.

ADR 0016 → Three kinds of features originally said the opposite: built-in modules stay for the core Create workflows, and a module moves only when it has its own data, its own runtime or its own view outside Create. This ADR replaces that rule.

What the code shows:

1. A workflow definition is code (`RecipeDefinition`: `directives`, `plan`, `referenceInstruction`, `resolveTask`, …). It runs in the browser (Create builds the spec) and on the server (MCP `studio_generate` builds the spec; intake checks it).
2. Eight of ten workflows have no server code of their own. Sprite Atlas and Animation Sequence have routes, run reconcilers, run folders on disk, `sharp` image work and a GIF encoder, and they write finished files into the Library.
3. Workflows never import the shared Create components. The host mounts them and hands slots and callbacks through `RecipeWorkbenchContext`. A small Create host API is enough.
4. Core files branched on recipe ids, including three provider executors. Those branches had to become manifest data or provider-independent spec fields first (done: `RecipeModule.outputFidelity`, `composer`, `mcp`, `output.fidelity`).

### Is it safe? Is it costly?

- **Safe**, with three conditions this ADR adds: Studio checks every spec an extension produces before intake; run-based workflows get host services for image work and Library output instead of file access; and only the user enables the code.
- **Costly.** It is roughly the size of ADR 0016 phases 1–3 again. The cost drivers are the core decoupling, the Create host kit, the run services for the two run-based workflows, and Character Lab's coupling and assets.
- **Cheapest way to honor it.** Keep the built-in modules running while their extensions are built. An enabled extension that claims the same recipe id replaces the built-in one, so there is no flag day. Port one pilot, then the simple workflows in batches. The [December 19 amendment](#amendment-removal-before-100-2026-12-19) supersedes the deferral and sets the release conditions.

## Decision

### The rule that changes

ADR 0016 → Three kinds of features, third bullet, becomes:

> Every named Create workflow runs through an enabled code extension with a `workflows` contribution. Remove the built-in implementations before 1.0.0. **Default** and **Styles** remain core.

ADR 0011 → Workflow modules: "A module is Studio code … never downloaded" applies only to the remaining built-ins. `CONTEXT.md` **Workflow Module** narrows to the remaining built-ins; **Workflow Extension** names a code extension that contributes Create workflows.

### What stays in core for every workflow

Nothing below moves into an extension:

- Default and Styles, the style compiler (`packages/shared/src/styles/`), style packs and the Create composer (prompt, references, size and aspect, provider and model, style selector, results).
- The Generation Task Spec contract, the `recipe-provider-directives/v1` protocol, job intake, the queue, the worker, providers, finalization, Catalog Entries, the Library, embedded-recipe writing (ADR 0015).
- Provider choice, spend rules, `confirmCreditSpend`, the MCP "plan before you spend" rule and Agent access checks.
- Every ADR 0016 prohibition. A workflow extension never writes Studio SQLite, catalog files or Library folders directly; never moves, archives or deletes images; never reads Provider Secrets, sign-in tokens or `.env.local`; never starts `codex app-server`; and never spends provider usage outside job intake.

### Manifest: the `workflows` contribution

A workflow extension declares each workflow statically, so the picker, discovery, MCP listing, intake checks and Library labels never start a process:

```json
{
  "schemaVersion": 1,
  "id": "cozy.character-sheet",
  "kind": "code",
  "version": "1.0.0",
  "studio": ">=0.4.0",
  "title": "Character Sheet",
  "code": {
    "studioApi": "^1.3.0",
    "server": "server/index.js",
    "ui": { "entry": "ui/index.js", "mode": "module" },
    "permissions": ["workflows.contribute"],
    "contributes": {
      "workflows": [
        {
          "recipeId": "character",
          "labels": {
            "en": { "title": "Character Sheet", "description": "…" },
            "es": { "title": "Hoja de personaje", "description": "…" }
          },
          "paramsVersion": 1,
          "tasks": { "default": "image_generate", "supported": ["image_generate", "image_edit"] },
          "parameters": "schemas/character.params.json",
          "references": { "max": 4 },
          "output": { "fidelity": "standard" },
          "mcp": "generate"
        }
      ]
    }
  }
}
```

- `recipeId` stays the stored id. Jobs, Catalog Entries, embedded recipes and facets keep it, so old data keeps its meaning. **First-party recipe ids are bare** (`character`, `sprite-atlas`) and reserved. Studio accepts a bare id only from an extension of the official publisher that comes from the official source or a dev source; any other one is blocked. Once publisher signing exists (ADR 0016 → Trust), the first-party key replaces the source check. A third-party workflow uses `<extensionId>/<name>`.
- One recipe id has one owner. Enabling a second extension that claims an id another enabled extension owns answers 409 `workflow_in_use` ("conflicts with <id>").
- `labels` hold the title and description in each language, because the shell shows them before any code loads (picker, Library facets, Settings). All other texts live in the UI bundle.
- `parameters` is a JSON Schema (an object schema) for `recipeParams`. Studio checks params against it without starting a process.
- `mcp` is `"generate"` (studio_generate may build this workflow's spec) or `"ui-only"`. An extension without a `server` declares every workflow `ui-only`, because MCP has no browser to build its spec.
- API 1.8.0 adds `composer.sourceFirst` and `composer.aspectFromSource`. Each workspace keeps a draft for each recipe id, so the same draft opens when the user re-enables the extension. `variation` controls how far batch results can differ. `referencePromptFallback` supplies the prompt for a reference-only draft. A workflow with `output.sheetFill` keeps its own fill even with a reference. An explicit transparent output takes precedence.
- **Aliases (API 1.16.0).** A workflow may list existing navigation IDs of its module under `aliases`. Each opens a view of the same recipe. The picker reads the manifest without starting extension code. Studio keeps the existing per-workspace draft, mode controls, shared subject and attachments. A reviewed action list is limited to eight distinct actions in the current mode. Studio shows the actual prompts, source, references and provider and requires a fresh confirmation after any change. Normal generation checks still apply.
- Future additions include `providers.preferred` (only an order hint; a workflow never picks or forces a provider), dock mode, `references.roles` and `output.format`.
- The Extension API goes to **1.3.0** (minor, adds only): permission `workflows.contribute`, the `workflows` contribution, `buildSpec`, and then the Create host kit. Run services took later minors (1.4.0 went to provider presets; the run services landed as 1.11 to 1.14).

### D-a. First-run experience

After removal, a fresh Studio with no extensions has Default and Styles only. The [December 19 amendment](#amendment-removal-before-100-2026-12-19) defines the starter set and supersedes the earlier side-by-side rollout. ADR 0016 requires a user decision to enable downloaded code.

| Option                                                                     | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                             | Fits ADR 0016                                                           | Cost and risk                                                                                              |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| A. Bundle the first-party workflows in each release, on                    | Works offline, same as today                                                                                                                                                                                                                                                                                                                                                                                                                             | No: breaks "never bundled", "starts off", "only the user enables"       | Two copies to update; releases no longer independent                                                       |
| B. Auto-install on first run, like Essentials                              | Studio downloads the first-party set once, with a marker so a later removal is respected                                                                                                                                                                                                                                                                                                                                                                 | Install yes; enable not without a user step                             | Needs network and a configured source                                                                      |
| C. Offer in onboarding                                                     | An onboarding step lists the workflows; the user picks and installs                                                                                                                                                                                                                                                                                                                                                                                      | Yes                                                                     | Users who skip onboarding see a thin Create                                                                |
| **D. B + C: auto-install off, enable with one onboarding click** (decided) | First run downloads the first-party set marked `default: true` in the source index, installed **off** (Essentials pattern, `.default-workflows-offered` marker). Onboarding shows one grouped trust dialog: the workflows, publisher, version, source and the union of permissions, preselected, with **Enable all** and per-item unchecking. Skipping leaves them installed and off; Create shows an **Add workflows** card that opens the same dialog. | Yes: nothing is bundled; installed code stays off until the user clicks | Offline first run: the card says "Workflows download when Studio is online" and offers a local zip install |

The grouped trust dialog is still per extension and per version in the trust store, only shown together. An update that adds a permission still asks again, per extension.

Studio marks a new installation with `.default-workflows-pending` before creating the Library database. It reads only the official code repository through the standard GitHub API. The review dialog lists code entries with `workflowOffer.recipeIds` and `workflowOffer.permissions`. Only entries marked `default: true` download automatically. Studio checks the ZIP digest and compares the manifest with the offer. The host checks the exact installed copy again before granting permissions.

Studio downloads up to 32 archives in sequence, at most 32 MiB in total. A network failure or an empty or incompatible set leaves the pending marker for the next start. One start claims the batch by creating `.default-workflows-offered` exclusively before installation. Later additions and reinstalls require the user to choose **Add workflows**. A local ZIP stays disabled and must use namespaced workflow IDs. The user can review it in Settings.

The upgrade review is independent of the first-run markers. Exclude IDs still registered in Studio and workflows with an enabled owner. A package that covers a pending workflow stays in the offer when a newer version adds recipes. A package that also holds a removed workflow the user had off does not.

Consequences:

- When the built-ins are removed, ADR 0016 "Studio works fully without any code extension" becomes: **Studio's core (Default, Styles, Library, providers, jobs, MCP) works fully without any code extension; named workflows need their extension.**
- **Existing users.** Offer **Enable** for a verified installed copy or **Install and enable** for a missing one. A user who declines keeps their images, jobs and embedded recipes. Load recipe names the missing workflow (D-e).
- Developers keep `STUDIO_EXTENSION_SOURCES=<cozy-extensions>/dist`; each id still needs its one-time Enable.

### D-b. Process cost

ADR 0016 runs one Bun child per enabled extension. Ten workflow extensions plus the Organizer can mean eleven child processes.

What needs a process:

- Create in the browser: no. The definition code runs in the UI bundle (D-d).
- MCP `studio_generate` and `studio_plan_generation` with an extension `recipeId`: yes, the server builds its part of the spec.
- Runs (Sprite Atlas, Animation Sequence): yes, while a run is open or a job of it finishes.
- Intake checks, the picker, `studio_recipes`, Library labels and cards: no; they read the manifest and serve static files.

**Decided:** UI-only extensions are allowed, and each extension with a server gets one child, started lazily and stopped when idle. A spec build over IPC is short. Measure memory in the pilot. If the typical number of live children is a problem, a later ADR may add a shared host for first-party extensions as `code.host: "shared-first-party"`; the manifest reserves the field (`"own"` only for now). A shared host (one process for all extensions) trades isolation for memory; one process per extension keeps the isolation, and short-lived children keep most of the memory benefit.

### D-c. The UI API: the Create slot and the host kit

Workflows live inside Create. The slot is one generic mount point that replaces the hard-coded `switch` in `RecipeRouter.tsx`.

- **Contribution.** `defineUi((host) => ({ workflows: { character: { View } } }))`. The key is the `recipeId` from the manifest. Studio mounts `View` inside Create, in an error boundary; a crash shows an error card with Reload and Disable, and Default keeps working.
- **View props (the config bridge).** `params`, `setParams(next)`, `prompt`, `setPrompt`, `isGenerating`, `generateBlock` (why Generate is disabled), `generate(overrides?)`, `workspaceId`, `providerId` (read only), `language`. `generate` hands the current Create state to the host pipeline; the extension never calls intake from the browser.
- **Slots.** `host.create.Controls`, `Results`, `PrimaryAction`, `OptionsPanel`, `Editor`, `Layout`, and the hook `useWorkflowPrompt`. These are the only places a workflow draws in Create.
- **API 1.8.0.** The view receives `aspectRatio` and `outputBackground`. Passing `editorLabel` to `host.create.Layout` keeps the editor available alongside results. `host.create.ReferencePreview` shows the first reference and its remove button. The view supplies only `removeLabel`.
- **API 1.9.0.** With `composer.sequence: true`, `workflows.contribute`, `catalog.read` and two or more reference slots, Create supplies a scoped `sequence` view. It includes the origin and loaded, live generated frames with an integer index for that origin, workflow and workspace. Studio hydrates details, renders images through `host.create.FrameImage` and accepts selection only from that strip. The view receives ids, indices and state without paths, bytes or other entries. Changing workspace, owner or workflow invalidates the old selection callbacks. A new upload replaces the sequence. Selecting a generated frame keeps the origin as an anchor. For sequence workflows Create and MCP pass `anchor: true` to `buildSpec` only for a reference marked as an anchor by the host.
- **API 1.10.0.** A workflow accepting references can position its annotations over `host.create.SourceImage`, which renders the first reference without exposing the file name, location or bytes. A registered workflow requiring `perception_maps` receives `perception.supported` from the provider registry and `perception.ready` from the active draft. Studio applies the provider's recommended draft settings on entry when available. Later edits persist until the user asks to restore the recommendation through `applyRecommended()`. Provider choice and settings remain with Studio. Intake checks the registered fidelity and provider requirements before queuing. A registered output implies PNG when the format is unspecified. Other explicit formats are refused.
- **Host components (versioned, opaque).** `StyleSelector` (style ids and strength are read-only values; style content and pack data stay private), `References` (ids, roles and thumbnails, never paths or bytes), `SizeAspect`, `ProviderModel` (read only, from the ADR 0017 registry), `Results`, and a small UI kit of customUI primitives.
- **Data (read).** `host.catalog.history(filter)`, `host.catalog.detail(id)`, `host.jobs.status(id)`, `host.events.subscribe('job.*' | 'catalog.*' | 'ext.<id>.*')`, `host.api` bound to `/api/ext/<id>/`, `host.assetUrl(path)`.
- **Private, never exposed.** `GenerationContext`, `WorkspaceContext`, stores, `services/studio-api/` write calls, settings, the style catalog internals, provider settings and credentials, Tailwind classes (ADR 0016: scoped CSS and customUI tokens only), the router.
- **Rule.** A host component is added only when two workflows need it or one workflow cannot work without it. Each addition is a minor API version with a changelog entry.

### D-d. Jobs, specs and run orchestration

**Specs.** The definition becomes a pure module with no I/O that the extension bundles into both its UI and its server bundle, from one source and one version:

- In Create, the UI bundle runs it and hands the result to the host pipeline.
- From API 1.7.0, Create and MCP pass the output background in `input.outputBackground`. This lets a workflow omit backdrop instructions when the user chooses transparency. Studio owns the output setting.
- For MCP, Studio checks `recipeParams` against the manifest schema (filling the schema defaults) and calls `workflows[recipeId].buildSpec(input)` over IPC on the extension's server, with a 10 s deadline. The input holds the recipe id, the task an agent asked for (or null), the prompt, the negative prompt, the checked params and the managed reference ids, never paths or bytes.
- `buildSpec` answers the workflow's part of the spec, not a whole spec: the task, the prompt, the negative prompt, directives in `recipe-provider-directives/v1`, quality texts (`style`, `color`, `materials`, `constraints`, `negative`) and one role (`input` or `reference`) and instruction per reference. Studio refuses any other field, checks each value (task among the manifest's `tasks.supported`, directives for this recipe id within a size cap, bounded texts, one role per supplied reference), and then builds the Generation Task Spec itself: provider, model, size, output, workspace and filing stay with the host.
- Job intake checks every spec for an extension workflow, whoever built it: the task among the manifest's tasks, the params against the manifest schema, the reference count against `references.max`, and the directives. A failure answers 400 `workflow_spec_invalid` and creates no job.
- Provider branches on recipe ids become provider-independent spec fields (`output.fidelity` and later `output.format`, `output.layoutExact`, `output.perceptionMaps`) that providers read.

**Image processing (API 1.11.0).** With `images.process` and `storage`, a server can call `ctx.images.process` to crop, resize, trim to alpha bounds, composite layers or grids, apply a chroma key, quantize, read RGBA or encode PNG, WebP and GIF. Studio runs a closed set of operations with its own image libraries. A source is a file in the extension's data folder or a live catalog id and matching workspace with `catalog.read`. A call may use only one workspace. Files are created in the extension's own folder and stay outside the Library. See [limits and formats](../../packages/shared/src/extensionApi/CHANGELOG.md#1110).

**Run participants (API 1.12.0).** The extension owns run state and logic. Studio owns jobs and Library output. Animation Sequence and Sprite Atlas can transfer independently after a verified copy (API 1.14.0).

- **Run participant contract.** A server workflow declares `"runs": { "paramsKey": "runId" }` with `workflows.contribute`, `workflows.runs` and `storage`. Studio calls `validateDispatch` with the scope, task, provider and parameters before accepting a job. The reconciler calls `onJobsAccepted` before worker dispatch and at recovery, and `onJobSettled` from stored job state. The supervisor wakes the child for these calls and suspends its idle timer while it owns active jobs.
- **Ownership.** Intake discards any caller-supplied `metadata.extensionRun` and records the approved installation, workflow, workspace and run on the job. The installation key survives an update from the same verified source. A local archive must match the prior hash. Reinstalling or changing source gives a new key. A development copy uses its folder identity. Only the matching enabled owner can receive callbacks, read jobs or allow a retry. A stale binding cannot fall through to a built-in participant.
- **Run state** lives in `ExtensionData/<id>/runs/<runId>/` through `ctx.storage`.

**Run actions (API 1.13.0).** A tool declares a specific `runAction`, the matching permission and `write` access. Studio checks Full control at the MCP gateway and again at use. It binds the action to one completed job of this installation, the calling child process, workspace, run and exact file or local plan. The single-use grant expires when the handler returns or after 25 seconds. A generic tool, HTTP route or run callback cannot issue a grant.

- **`ctx.outputs.capture({file})`** adds an output from the same child's image processor. Studio verifies the file and its digest, source workspace and live job output. The shared output finalizer adds a Catalog Entry and stores its receipt atomically. The original stays in place.
- **`ctx.jobs.submit()`** can repeat one completed `dry_run` without assets. Studio selects the same workspace, workflow, parameters and prompt. The normal intake checks the plan again. The batch receipt is scoped to the installation and request identity. The child cannot supply a different provider, prompt or execution policy.
- **Create review (API 1.14.0).** A run view can request `captureOutput` for a specific completed job of its current run. Studio reads the registered bytes, shows the first frame, dimensions, workspace and job, and keeps the review ticket private. A click to save within two minutes invokes the declared capture tool once, against the same process and owner. Dismissing the dialog or leaving the run cancels the review. Agents use their own MCP write authorization. Provider-backed submissions still require the normal generation and spend checks.
- **Frame handoff (API 1.14.0).** The run view can propose a handoff through `generateRunItem`. Only Studio's own confirmation button submits it to Create. Studio previews the provider, image count, prompt and references, rechecks live Catalog ids in the active workspace, and uses the normal provider and spend checks. An extension can neither change the provider nor bypass the review through the generic view's Generate callback.

**Disable or uninstall while jobs exist.**

- Queued and running jobs keep running; their spec is complete and the worker and providers are core.
- New jobs for that recipe id answer 400 `workflow_unavailable` with the extension's name.
- Retry: a job whose spec has no run id can be retried without the extension (the stored spec is replayed). A run-bound job needs the extension enabled.
- Run callbacks that arrive while the extension is off are not queued. When it is enabled again, the extension reconciles from `ctx.jobs.list({ recipeId, workspaceId, runId })`.
- Uninstall keeps `ExtensionData/<id>/` (ADR 0016 lifecycle). A new installation can read its retained files but cannot inherit the previous installation's job authority.

**Existing run folders.** On first enable of the official Animation Sequence or Sprite Atlas extension, Studio backs up and copies the corresponding `.studio/state/<recipeId>/` folder into `ExtensionData/<id>/runs/`. The host verifies counts and hashes and rebases paths only in the copy. Keep the original workspace, inferred from built-in jobs when absent. If it no longer exists, use the single current workspace shared by all referenced images or the default workspace. A prepared run without a workspace or jobs becomes a draft in the default workspace. Live Catalog images in the default Library and registered output directories remain valid in any workspace. Missing or deleted images block only the affected frames or rows. Activation reports the affected runs. Missing required run files and unsafe references still stop activation.

**Finished outputs (amended 2026-12-22).** The built-in writers in 0.3.0 and beta 1 reserved output names outside the run. Only the status record’s GIF path, its matching export and parent folder, or the atlas PNG and JSON manifest pair qualify. Ignore unused reservations. Require the exact name reserved for this run under Library outputs, a registered output directory (including workspace folders) or a registered output source. Never use a root supplied by the run. Reject links, deleted files, wrong formats and files over the extension read limits (32 MiB per image and 1 MiB per manifest). Verify the manifest against the PNG. Copy the original bytes into the staged run and verify the expanded inventory and hashes. Drop the GIF’s obsolete Library URL. Keep the backup and its fingerprint limited to the unchanged run tree.

If a finished output fails these checks, omit it (both files for an atlas), clear stale QA in the copy and report the run so the user can export or compose again. The source frames or strips remain usable. Conflicting references, unfinished jobs and a failed copy verification still stop activation. Studio checks the original fingerprint again on reactivation. If the original changed, both trees stay intact and activation stops. Disabling preserves both copies and leaves the workflow unavailable.

### D-e. Old data and load recipe

The Library never depends on a workflow extension. Nothing in this ADR rewrites, moves or deletes Library data or image files.

| Case                                                  | Library                                                         | Load recipe (ADR 0015 restore)                                                                                 |
| ----------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Extension enabled, same `paramsVersion`               | Normal                                                          | Restores everything                                                                                            |
| Extension enabled, older `paramsVersion` in the image | Normal                                                          | The definition's optional pure `upgradeParams(controls, fromVersion)` runs; unknown keys are dropped and named |
| Extension enabled, newer `paramsVersion` in the image | Normal                                                          | Restores the keys that pass the schema; warns "made with a newer version of <workflow>"                        |
| Installed but disabled                                | Normal                                                          | Restores prompt, style, size and references into Default; warns "Enable <workflow> to restore its settings"    |
| Not installed, a source publishes it                  | Facet label from the last-seen manifest labels, else the raw id | Same partial restore; offers **Get <workflow>**, which opens Settings → Extensions on that entry               |
| Not installed, unknown id                             | Facet shows the raw recipe id                                   | Same partial restore; "Workflow <id> is not available"                                                         |

- Studio keeps a small cache of workflow labels by recipe id, filled from manifests it has seen. It stores no code.
- **Embedded recipe version.** `CozyRecipeV2` adds an optional `workflow: { extensionId, version, paramsVersion }`, and reserves `resolvedPrompt` and `wildcards` for prompt wildcards (ADR 0015 → Version 2). Readers keep parsing v1 (treated as `paramsVersion` 1). It is written only for new images; old files are never rewritten.
- Load recipe never generates or spends, never installs or enables code by itself, and names every part it could not restore.

### D-f. MCP

**Decided:** keep `studio_recipes`, `studio_generate` and `studio_plan_generation` as the core tools; extensions contribute the workflow, and only run tools are extension tools.

- `studio_recipes` lists workflows from the manifests of installed extensions, without starting a process. Each entry adds `extensionId`, `version`, `enabled` and `mcp`. A disabled workflow is listed with `enabled: false` and a hint that the user enables it in Settings → Extensions. With `id`, it returns `parameters` (the JSON Schema), `defaultParams` (the schema defaults) and `maxReferences`.
- `studio_generate` and `studio_plan_generation` keep `recipeId` and `recipeParams`, and follow D-d. Agent access stays `write` for `studio_generate`; `studio_plan_generation` stays free and read-only. A `ui-only` workflow answers 400.
- Run tools, if a run-based workflow wants them later, are manifest-declared extension tools with the extension's `mcpToolPrefix`, each with its access level. Any tool that submits a job declares `write` and goes through intake.
- No MCP tool installs, enables or trusts a workflow extension (ADR 0016). `studio_install_extension` keeps refusing kind `code` with 403 `user_action_required`.
- Errors: `workflow_unavailable` (not installed, disabled or blocked), `workflow_params_invalid` (params fail the schema), `workflow_spec_invalid` (the extension's answer or the spec fails a check; no job), `extension_unavailable` and `deadline_exceeded` (process failed or timed out), and `workflow_in_use` when the user enables a second owner of an id.

### D-g. i18n, assets and tests

- **i18n.** Workflow texts move into the extension under `ext.<id>.*`, English and Spanish at least. Each extension copies the shared option labels it uses (`recipe.option.*`); Studio removes that pool when the last built-in module leaves. Titles and descriptions the shell shows without code are manifest `labels`. Create, the picker, Settings → Extensions, load-recipe warnings, error codes and the **Add workflows** card stay in Studio.
- **Assets.** Workflow cards and runtime assets move into each extension's `assets/`. Studio serves them statically from the installed folder at `/api/ext/<id>/assets/*` without starting a process, under the same path checks as the UI bundle. Build-only sources never enter a release zip or git history in `cozy-extensions` (ADR 0016 keeps the repository small); only final runtime assets go into git, and the extension's README names where the raw sources live. Generated catalogs move with their workflow, with their generator.
- **Tests.** Definition, component and service tests move with each workflow into `cozy-extensions` and run there. Studio keeps the contract side: manifest and `workflows` parsing, spec checks, the run participant bridge, `ctx.images` and `ctx.outputs.capture`, load-recipe resolution, and MCP listing. They use one synthetic fixture workflow extension (`example.fixture-workflow`), never a real one. Core tests that name real recipe ids change to the fixture when the built-in leaves.

### D-h. Order

1. The Extension API workflow contribution (1.3.0): manifest, listing, `buildSpec`, spec checks, MCP. Then the Create slot and host kit (1.3.1 and 1.3.2).
2. Pilot: Character Sheet as an extension, then first run (D-a).
3. The simple workflows in batches.
4. Run services (1.11 to 1.14), then the run-based workflows, then Character Lab.
5. Verify parity, publish and check the eleven public replacements in the official index, then release Studio without the built-in implementations. The [December 19 amendment](#amendment-removal-before-100-2026-12-19) supersedes the deferral.

Build future named workflows as extensions. Data-only presets join the workflow extension that hosts them.

### Amendment: the built-in workflows stay (2026-12-14)

**Superseded on 2026-12-19.**

The owner decided to keep the built-in workflow modules and not to remove them from Studio yet. Removal (the step that ends D-h and the rule in "The rule that changes") is deferred, not cancelled.

- A fresh Studio keeps its built-in workflows and Settings → Styles & workflows still turns them on and off.
- An enabled extension that claims a built-in recipe id still replaces the built-in one.
- The first-run offer, load recipe, and the upgrade view work as written. The upgrade view stays disconnected, because no release removes a built-in workflow.
- Text above that says a built-in "is removed" or that a fresh Studio has Default and Styles only describes the state after a later release removes them.

### Amendment: Removal before 1.0.0 (2026-12-19)

This decision supersedes [“The built-in workflows stay”](#amendment-the-built-in-workflows-stay-2026-12-14) (2026-12-14) and resumes D-h. Remove every named Create workflow from Studio core before the stable 1.0.0 release. This includes workflows hidden from the public. Default and Styles remain core.

A named workflow runs only through an enabled code extension. Keep its stored recipe ID. Publish each replacement offered to users before the removal release. Removing a hidden workflow does not authorize publishing it. Keep unpublished ports in private staging and out of public history and the index until publication is approved.

Apply D-a through D-g. Never return control to a removed module.

- **First run.** Install the seven official starters disabled. Show one permission review with Remaster, Character Sheet, Camera View, Sprite Sheet, Timeline Frame, Visual Perception and Relight preselected. The user can uncheck any item or skip. Only confirmation enables the selected items.
- **Public release.** Publish those seven and four on-demand workflows (Sprite Atlas, Animation Sequence, Character Lab and Cinematic). Verify all eleven through the official source before releasing Studio.
- **Upgrade.** Offer only removed public workflows that were on under the last effective settings. Include enabled defaults even without recorded use. Consult prior usage only for the four on-demand workflows whose default state was never decided. Respect explicit opt-outs and later declines. Install and enable only the items the user approves. Keep failed items available for retry.
- **Release checks.** Require full parity for the seven starter panels, all saved public controls, all five Character Lab aliases and both run migrations. Preserve the existing capabilities of the four on-demand editors. Hold the release for missing behavior or unsafe copies.

Preserve jobs, images, recipes and original run folders. Keep the verified run copy on first enable. If verification fails, stop activation and explain how to recover. Default, Styles and the Library remain available without extensions.

## Platforms

Nothing here changes ADR 0016 → Platforms. Workflow bundles stay JavaScript only; `ctx.images` uses Studio's `sharp`, so no native code ships in an extension. The host migrator uses `node:path` and the existing data roots. Run copies keep forward-slash relative paths in their JSON.

## Consequences

- `CONTEXT.md`: **Workflow Module** narrows; new **Workflow Extension**; **Generation Task Spec** notes that Studio checks an extension's spec before intake.
- `docs/ARCHITECTURE.md`: the generation flow step reads "the workflow definition (core or extension) builds the spec; Studio checks it". Create mounts workflows through one slot once D-c ships.
- ADR 0011 → Workflow modules and ADR 0016 → Three kinds of features carry "Amended by" notes. ADR 0015 gets the v2 note when the `workflow` field ships.
- `docs/agents/mcp.md` and `skills/cozy-studio-mcp/` describe `studio_recipes` with `extensionId`, `enabled`, `mcp`, and the new error codes.
- Default and Styles are core recipes, not modules.
- Each workflow gets its own version, changelog and release in `cozy-extensions`.
- After the built-ins are removed, a user without network on first run has Default and Styles until the workflows download.

## Sources

- VS Code extension host (extensions share one host process): https://code.visualstudio.com/api/advanced-topics/extension-host
- Grafana backend plugins run as subprocesses, restarted on crash: https://grafana.com/developers/plugin-tools/key-concepts/backend-plugins/
- ComfyUI frontend sidebar tabs: https://docs.comfy.org/custom-nodes/js/javascript_sidebar_tabs
- Obsidian `registerView`: https://docs.obsidian.md/Reference/TypeScript+API/Plugin/registerView
