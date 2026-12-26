# Extension API changelog

The version is `STUDIO_EXTENSION_API_VERSION` in `manifest.ts`. A minor version only adds; a major version may remove ([ADR 0016](../../../../docs/adr/0016-code-extensions.md)).

## 1.44.0

- Workflow UI parts can return a short localized fix from `generationIssue({ params, prompt, references, outputBackground })`. Studio shows it under Generate and blocks submission before confirmation. Return `null` when ready. Share the check with `buildSpec` for server and agent requests.

## 1.43.0

- A workflow can declare `instructionFields` in its manifest. Studio resolves the active text inputs before the final server `buildSpec`. Use `conditionalInstructions: true` when the proposal must return an active subset of those paths. Keep the original prompt separate from generated copies. See [ADR 0021, slice 7](../../../../docs/adr/0021-wildcards-and-helpers.md#slice-7-workflow-instructions-extension-api-1430).
- `host.ui.InstructionEditor` provides Create’s wildcard menu and chips in a two- or three-line field. Extensions using either addition require `code.studioApi` of `^1.43.0`.

## 1.42.0

- Declare `code.contributes.promptAction: true` and supply `promptAction` in the UI parts to render inside Create. The component receives the current prompt, style and reference presence, the workflow name when available, and `openSettings()`. Call `replace(text)` from the original render. If it returns false, show the proposal and require a new action to apply it. The editor records a single edit and supplies `undo` until the next edit.
- An MCP write tool with `textRequest: true` and `analysis.run` can call `ctx.analysis.requestText` once during a Full control invocation. This uses provider quota. Studio validates a text-only chat input, checks access again and applies credit policy. No image, timeout override or credit confirmation is accepted. UI turns still require a fresh user action.

## 1.41.0

- Workflows can declare `runs.agent.captureTool` and implement `runs.operate` for free planning, durable steps, attachment, cancellation and export. A handoff goes through normal job intake. Run jobs can include a bounded error. Older participants remain valid.

## 1.40.0

- `rail.icon`, a workflow `icon` and the release `icon` accept `banner`, `box`, `eye`, `shapes`, `message` and `volume`, so similar extensions can look different. An older Studio shows its neutral icon, so a manifest can name one without raising `studioApi`.

## 1.39.0

- A server with `catalog.read` can set `contributes.librarySearch`. Studio posts a workspaceId, query (text or imageId), candidateIds and limit to `search/rank`. Return an array of ranked IDs. The first enabled contributor serves the Library. Return [RankedStatus](../catalogRanked.ts) from POST `search/status` with a workspaceId, and POST `search/action` with workspaceId and action. Require `confirm: "purge-index"` to purge. An optional modelId prompts the user to download before activation. Emit `index_changed` with workspaceId and changedCount after an indexing batch.
- Use `ctx.catalog.indexPage(workspaceId, offsetOrId)` for file identities and `rgb(workspaceId, id, edge)` for square pixels. Search contributors with storage can call `ctx.storage.searchStore()` for a catalog-specific index file.
- Files runtimes can pin exact npm release archives. The owning server can read a verified file with `ctx.runtime.file(name)` and follow the download job in `ctx.runtime.status()`. The existing official catalog baseline stays at 1.38.

## 1.38.0

- When present, `neonModels` and `neonModel` on the Neon generation provider describe available choices and the default. Pass the selected `neonModel` with the generation request. Use the analysis client list for chat and vision models. Studio holds both credentials.

- A Studio dock with `composer.sourceFirst` and at least one reference slot can declare `composer.sourceRequired` with a short message in `en` and optionally `es`. Create asks for an image even when the prompt has text. Keep validating the source in `buildSpec` for all callers.
- Use `dock.RangeField` for an integer slider and number input, `ChoiceTiles.changed` to mark an adjusted preset, and `AdvancedRow.auto` with `active` and `onAuto` to restore one setting.

## 1.37.0

- Runtime catalogs accept spaces encoded as `%20` in the file path of a Hugging Face URL pinned to a full commit. Keep the local `fileName` free of spaces. The host still checks every redirect, file size and SHA-256.

## 1.36.0

- A source editor with `workflows.pixels` can opt into `reviewedEdit.steps`. Call `reviewSteps` with one to four named edits with distinct IDs and at most 64 MiB of data URLs in total. Studio shows each prompt, attachment and background, the total image count, provider and destination before submitting one PNG at a time. Optional `clearMask` fills the editable area with gray before sending a masked input.
- `WorkflowStepOutcome.results` contains only completed steps. Each `image.read()` returns bounded RGBA pixels for that result while the selection and view remain active. Studio stops on cancellation or failure. Only a confirmed failed job offers `retry()`, which requests fresh approval for that step alone.

## 1.35.0

- A source pixel editor can declare `reviewedEdit` and call `reviewEdit` with its current input handle id, controls, prompt and one to four variants. Studio snapshots the selected image, chooses the closest source aspect and reviews the checked proposal before sending PNG edits through Create. A cancelled or stale review returns false. With a workflow dock, Studio tracks the batch and asks again before retrying failed variants.
- Opt in with `guide: true` or `mask: true` and two reference slots. Supply one RGBA8 guide (or its restored handle id) or a matching black and white mask. White marks editable pixels. Each image is limited to 8,192 pixels per side, 16 megapixels and 32 MiB encoded. The first role must be input. A guide can only be a reference. Studio owns mask handling.
- `output.backgroundRules` matches checked controls in order in Studio and MCP. Set `ifUnset: true` for legacy defaults. Run items can pass `outputBackground` as `workflow` or `transparent`. Explicit MCP choices override all rules.

## 1.34.0

- Set `studioApi` to `^1.34.0`. Request `workflows.pixels` alongside `workflows.contribute` and declare `sourcePixels: "input"` on a source-first editor with a UI entry and a reference slot. Use `"input-and-guide"` and two slots to recover an old input and its saved guide. Other references, masks, runs and frame sequences are outside this permission.
- In the mounted view, `sourcePixels?.input` and the optional `sourcePixels?.guide` each have an opaque `id` and a `read({ maxEdge, signal })` method. Call `read()` for full size. Read one copy at a time per handle. The result has `width`, `height` and upright `rgba` bytes. A smaller long edge preserves the aspect ratio. PNG, JPEG and WebP sources are limited to 32 MiB, 8192 pixels per side and 16,777,216 pixels total.
- Discard derived previews when the handle changes. Cancel work with an AbortSignal. Changing the selection, workspace, owner or view invalidates old readers. A read grants no Library browsing, file paths, generation or model setup.
- A guide is the second reference of a restored input/reference pair for the same editor and workspace. It stays with that input in memory, outside shared attachments. Reload the recipe to recover it after restarting Studio. Local inference remains in the extension. Use the existing Model Files runtime for optional weights and handle a missing file without starting a download.

## 1.33.0

- Declare `views` for reviewed workflows. Each view has a unique `mode`, optional schema controls in `defaults` and the IDs of its available `actions`. Omit actions for a preview. Use `requiresSource`, `aspectParam` and `sheetFillParam` for a required image, canvas ratio control and nonempty fill color. Explicit transparency wins.
- Map every navigation ID in `aliases` to one view with `alias`, localized `labels` and an optional `card` under `assets/`. The two names are `#recipe-<alias>` and `#recipe-<recipeId>/<mode>`. Use `setParams({mode})` on the main route. Modes share the subject and references and keep separate controls, prompts, ratios, output backgrounds and counts. Pass a localized `label` with each `reviewActions` request. Studio checks the mode, action and schema before review.
- A workflow using the Studio dock can declare `composer.trackedAction` with `title`, `single`, `many` and `edit` under `en` and optionally `es`. Use `output.names` with `one` and `many` in the same languages for the output count.
- Ordinary Studio docks with references can use `replaceSource(file)` and `host.create.dock.SourceStage` with `title`, `alt` and optional `allowPrompt`. Replacement preserves subsequent references. The stage offers recovery after an image fails to load. Custom previews can use `SourceImage.onError()`. These additions return no image data.

## 1.32.0

- Declare `code.contributes.viewActions` with an `id`, `labels` in English and Spanish, `target` (`main` or `dock`) and `placements` (`header`, `create`, `reference`, `image`, `viewer`, `selection`, `drop` or `page`). The UI returns `views.main` and optionally `views.dock`. Read `handoff.id` once per action. The dock receives the current selection and a close callback. A view with `keepMounted: true` stays mounted after its first visit until disabled. Check `active` before showing dialogs.
- Dock, page and image actions require `catalog.read`. A page action needs `mcpToolPrefix` and can list allowed `intents`. Its WebMCP name is `page_open_` plus the prefix and action id with hyphens changed to underscores. This opens UI only. With `catalog.read`, `imageBadge: {path, labels}` uses an extension GET route returning `{imageIds}`. Call `host.library.changed()` to refresh.
- Use `host.open` for a viewer, comparison, variation, Create draft, Styles, Jobs, toast or your own view. A view can open in a new tab with `#ext/<id>?project=<id>&session=<id>`. Both ids are optional and use up to 128 letters, digits, underscores or hyphens. Your extension checks that the session belongs to the project.
- `host.styles.search`, `directions` and `Picker` use installed presets. `draft` opens the Styles editor and offers a return link. Studio records the extension id when the user saves. Existing style sources stay intact.
- Tool errors can also carry HTTP 408 or 413. Studio returns a JSON object of up to 16,384 characters as `details` with a valid status and code.

## 1.31.0

- A UI with `generation.submit` and `catalog.read` can use `host.generation`. Call `providers()` for readiness and the default, and `workspaces()` to select a destination. No settings, credentials or local paths are returned. Codex is excluded.
- Pass the native user event to `ensureWorkspace(event, name)` or `importReference(event, workspaceId, file)`. The latter sends one PNG, JPEG or WebP through Studio’s reference handoff. Use catalog ids for all references.
- Call `plan({workspaceId, providerId, task, prompt, referenceIds, aspectRatio, imageSize, count, tags, collection})` for 1–16 images. Tasks are `image_generate` and `image_edit`. Planning queues nothing. If policy requires credit confirmation the preview has no items and sets `creditConfirmationRequired`.
- Save the returned `request` before calling `submit(request)`. Studio shows the batch in the active extension view and handles credit consent separately. Declining the review returns null. After an uncertain reply, repeat the same saved request. A new plan has a new id.
- Use its `{requestId, workspaceId}` as the receipt for `batch(receipt)`, `results(receipt)` and `cancel(event, receipt)`. Cancellation only targets active jobs from that batch. `subscribe(receipts, refresh)` reports matching batch ids on job or image changes and all watched ids on subscribe, reconnect and revision gaps. Call the returned function to unsubscribe.
- This UI permission grants no server or MCP job submission. Agents still use `studio_generate` through normal intake.

## 1.30.0

- For split GGUF weights, list part 1 as `model`, then put parts 2 to 16 in `shards` in order. Pin every file. On a confirmed download, Studio checks a complete set of weights and projector in the selected folder and uses matching files in place. Removing the model leaves those originals alone. Studio still manages the engine.
- Set `vramMiB` and a lower `cpuExpertsMinMiB` for models that support CPU experts. On GPU builds Studio checks free memory. Only when the user chooses offload, call `ctx.runtime.start(id, {cpuExperts: true})`. Both modes wait for running ComfyUI jobs. While waiting, `ctx.runtime.status().process.wait` reports `reason` (`comfy` or `vram`), `freeMiB` and `requiredMiB`. Unknown values are null.
- With `catalog.read`, `ctx.catalog.source(id)` returns the image id, prompt, aspect ratio, recipe id and style names, or null for a missing or deleted image. Imported inputs have no prompt.
- With `images.process` and `storage`, call `ctx.images.process({op: 'analysisCopy', source, maxEdge})` for upright WebP bytes in memory. Pass a file, a catalog source with `catalog.read`, or `{bytes}` from `ctx.catalog.imageBytes(id)`. Static input limits still apply. The long edge fits within 64–2048 pixels without enlargement. The copy stays out of the Library.

## 1.29.0

- With `analysis.run`, call `host.analysis.authorize(event, input)` on a user action. Pass only the returned id to `ctx.analysis.run(id)`. Use `ctx.analysis.list()` for capabilities and `ctx.analysis.cancel(id)` to stop. A credit challenge requires another user action with `{confirmationId}`.

## 1.28.0

- Workflows can declare `model_generate` with `requires.features: ['model_output']`. Give one input image and an optional prompt.
- Providers with `model_output` can return `{ image, model: { format: 'glb', bytes } }` for that task. The static preview limit stays 16 MiB. The self-contained GLB limit is 256 MiB.
- With `catalog.read`, `host.catalog.detail(id)` exposes the model's format, byte size and statistics, or a null model.

## 1.27.0

- Run workflows with a workflow dock can declare `runs.queue` to review an ordered list once with `reviewRun`. Studio checks usage before each item and stops on a change of workspace, provider or run. The view owns progress, stop and retry.
- A workflow can supply pixel `dimensions` in its spec contribution. Studio validates both sides and the pixel budget before dry run uses them.

## 1.26.0

- Read and organize tools can opt into WebMCP with `webMcp: true`. Studio registers them while their extension is enabled and Agent access allows the call. The same MCP gateway validates both clients.

## 1.25.0

- A run workflow may set `runs.singleDispatch: true`. Each handoff requires one item with `runItemId` and a unique `dispatchId` starting with `batch-`. Use that dispatch id as the batch request id. Studio applies its usual provider checks and spending preferences.

## 1.24.0

- Use `host.create.dock.Layout` with `title`, `stage` and `controls` below the stage. Set `composer.dock` to the owner of the prompt, primary action and results. Omit it for the existing layout.
- With `"studio"`, pass an `icon`, optional `stageActions`, a `primary` row and optional `advanced` settings with `changed` and `onReset`. Studio provides the rail and results. The view can call `focusPrompt()` and `setAspectRatio(ratio)` and use the host upload.
- With `"workflow"`, pass the whole `rail` and optional `action` with `content`, `execute` and `disabled`. The workflow handles results in its stage. Studio renders `controls` as the whole dock.

## 1.23.0

- `labels.es` (`{title, description?}`) at the top of `extension.json` gives the extension's name and summary in Spanish. Studio shows it when its interface is in Spanish: Settings → Extensions, the trust dialog, the rail, the Library actions and the workflow offer. `title` and `description` stay the English texts and the fallback. The trust dialog always shows the extension id and publisher as they are.
- A release index entry may carry the same `labels`, so Studio can show an extension in Spanish before it is installed. For a workflow offer they must match the manifest inside the archive.
- An older Studio ignores the field, so a manifest may use it without raising `studioApi`.

## 1.22.0

- `table` joins the workflow icons (`code.contributes.workflows[].icon`). An older Studio shows its neutral icon for it, so a manifest may name it without raising `studioApi`.
- An extension without a rail view shows the icon of its first workflow beside its Library actions, in place of the puzzle piece.

## 1.21.0

- A workflow's Create part (`ExtensionUiWorkflow`) may export an optional pure `upgradeParams(controls, fromVersion)`. Load recipe calls it when an image was made with an older `paramsVersion`, in the page and with the same 10 second limit as the UI `buildSpec`. Return the controls in the current shape. A throw or an answer that is not an object makes Studio keep only the saved keys that still fit the schema and say so. Studio checks the answer against the schema again and drops, and names, any key the schema does not have.
- Load recipe with a newer `paramsVersion` restores the keys that fit the schema and says the image was made with a newer version of the workflow. Nothing is installed or enabled by it; for a workflow that is not installed or is off, its warning offers a button that opens Settings → Extensions on that entry.
- `GET /api/code-extensions` adds `workflowLabels`: the last label Studio saw for each workflow id, so names survive an uninstall. It holds titles only, at most 200 entries.

## 1.20.0

- New permission `library.save`. It needs a `ui` entry and `catalog.read`. The extension's own view calls `host.library.saveResult({file, workspaceId, sourceImageId, title?, relation?})` with one static PNG (32 MiB, 8192 pixels a side and 16 million pixels at most). Studio opens its own dialog with a preview, the workspace and the source image. The user's click there is the only grant; the call resolves `{catalogId}`, or `null` when the user declines or dismisses it. A caller without the permission is refused with `permission_denied`.
- The result goes through the shared output finalizer and becomes a normal Catalog Entry. Studio keeps the PNG bytes as they are, with their transparency. The original is never changed, moved or replaced. The entry records `derivedFrom: {catalogId, relation?}` in its generation config, so the detail panel shows one small link to the source; it shows nothing when the source is gone. A local file has `sourceImageId: null` and no link.
- `ExtensionCatalogImage.name` is a readable name for an image: its title, else its file name without folder or extension, never a path. A view can use it to title a result ("still-life cutout"); Studio shows the title in its dialog and stores it as the entry's title.
- The view cannot read or forge the confirmation: the review id stays in Studio's page, is single use, expires after 120 seconds and is bound to the extension, the exact bytes (SHA-256), the workspace and the source. Agents cannot call it.

## 1.19.0

- `code.runtime.kind` accepts `"files"` next to `"llama-server"`. A `files` runtime has no engine and no projector: `runtime/catalog.json` has `schemaVersion` and `models`, and each model lists 1 to 16 `files` (`url`, `fileName`, `size`, `sha256`) under the same pinned-URL rules, plus `id`, `label` and `license`. It needs the `runtime` permission and a `ui` entry. Download, resume, SHA-256 check, folder choice, confirmation and removal are the host's, as for an engine runtime. `ctx.runtime.start` and `stop` answer `runtime_unavailable`; `status()` keeps working with `engineInstalled: false`.
- The extension's own UI reads a verified file with `api.fetch('runtime/files/<fileName>')` (`GET /api/ext/<id>/runtime/files/<fileName>`). Studio serves only a catalog file name that passed its size and SHA-256 check, never a partial file, with `Range`, `nosniff` and no path. An unknown name, a file that is not installed and another extension's id all answer 404. Check the SHA-256 again in the UI before you build a session.
- The same UI reads `api.json('runtime')` (models with `installed` and `files`, and the running download, without folders or paths) and starts or stops a download with `api.json('runtime/download', {method:'POST', ...})` and `runtime/cancel`. The user's click is the confirmation; the catalog fixes what is fetched, and the folder stays in Settings → Extensions. Agents still ask with `studio_request_extension_runtime`.
- `scissors` joins the rail icons (`code.contributes.rail.icon`) and `host.icons`.
- `ExtensionRuntimeStatus` adds `kind` and, per model, `files` (the catalog file names).

## 1.18.0

- Dedicated first-party servers may declare `providers[providerId].execute(input, signal)`. Studio sends one projected request and only the references that job authorized. Return one static PNG, JPEG or WebP as a `Uint8Array` within 120 seconds. Studio checks its size, dimensions and decoding.
- `ctx.credentials.status(slot)` and `ctx.credentials.fetch(slot, request)` are bound to the active worker call. Fetch any result through the same approved broker. See [ADR 0017](../../../../docs/adr/0017-modular-providers.md#level-3-provider-extensions-and-the-credential-broker) for limits.
- Require API 1.18.0 or newer in the provider manifest. Only verified first-party packages can be enabled after destination review. Studio lists approved providers without loading their code and allows Default jobs once every approved key is configured.

## 1.17.0

- Settings can review `code.contributes.providers` for verified first-party packages. This release only displays destinations. It blocks activation, provider selection and credential access, including for a previously trusted extension.
- A dedicated server declares exactly `providers.contribute` and `credentials.broker`. Each provider has a scoped ID, a static `providers/<name>.json` descriptor and credential slots. See [ADR 0017](../../../../docs/adr/0017-modular-providers.md#level-3-provider-extensions-and-the-credential-broker) for the policy and the planned execution boundary.

## 1.16.0

- Workflows opening existing Studio views may declare their registered navigation IDs in `aliases`. The picker and both hash forms open those views even when the built-in module is off. Studio supplies `aliasView` when an alias was used. The main entry opens the last selected mode. All views share a subject and references within one workspace, with separate actions, controls and prompts per mode. Use `setParams({mode})` from the main entry to switch views, or pass the complete projected parameters to edit.
- With `composer.sourceFirst`, `replaceSource(file)` replaces the primary image and `addReferences(files)` appends references up to the declared limit. `host.create.SourceImage` can draw the requested `index` (zero is the source) with an optional `removeLabel`. Removing the primary image also clears its references.
- Use `reviewActions([{params, prompt, outputBackground}])` to ask Studio to review one action or up to eight distinct actions from the current view. A single action uses the Studio image count. A group requests one image per action before wildcard expansion. Only Studio's confirmation submits the requests. Changing provider, draft, references, workspace or view dismisses the review.

## 1.15.0

- `ctx.images.process({op:'copy', source:{imageId, workspaceId}})` preserves a live catalog image's original bytes and metadata in a new private file. It returns the relative file name, SHA-256, byte length, MIME type and oriented dimensions. It requires `catalog.read`, `storage` and `images.process`. Only static PNG, JPEG or WebP within the existing image limits are accepted. Studio does not register copies for output capture.

## 1.14.0

- `ctx.images.process` accepts up to 8,388,608 pixels across a GIF, enough for eight 1024 × 1024 frames. The 120-frame limit and other image limits still apply.

- A run view requests one handoff with `generateRunItem({runId, params, prompt, referenceImageIds, variants})`. Include the item id and dispatch id in `params`. For corrections, put the current image first. Studio resolves live Catalog ids from the active workspace with `catalog.read`, then adds shared references up to the workflow's limit. Studio shows the provider, image count, prompt and references before the user chooses Generate. The promise returns true when Studio sends the request to Create, false on dismissal or a change of context. Normal generation checks still apply. Run views cannot use the direct `generate()` shortcut.
- To correlate frames and variants across recovery, include `runItemId` (one frame), `dispatchId` (one handoff shared by its variants) and `correctionMode` (boolean) in the parameter schema and validated params. Studio returns these optional fields in `onJobsAccepted`, `onJobSettled` and `ctx.jobs.list`. Both ids follow the same character and length rules as `runId`.
- A run view with an `outputs.capture` write tool can call `captureOutput({runId, jobId, file})` for its selected run and workspace. Studio shows a preview of that exact registered output and asks the user to save it. A cancellation returns `null`. Approval calls the same server tool with a one-use grant and returns `{catalogId}`. A stale file, changed owner or expired review requires a new review. This action cannot submit jobs.
- Only verified official installations can take over the built-in Animation Sequence and Sprite Atlas workflows. Studio verifies each run copy separately before enabling its extension. Existing jobs keep their original owner. For the atlas, use the row id as `runItemId` and share one `dispatchId` across that row's variants.

## 1.13.0

- A run workflow can declare a server tool with `access: "write"`, `runAction: "outputs.capture"` or `runAction: "jobs.submit"` and the matching permission. Keep the tool's `input` schema in sync with [Studio's fixed arguments](../../../../docs/mcp/contract.md#workflow-run-actions). Studio serves and enforces that schema. The host authorizes one call within the MCP handler for a completed job of that installation. Ordinary tools, routes and lifecycle callbacks have no grant.
- `ctx.outputs.capture({file})` also requires `images.process`. It adds the exact approved image to the job's workspace and returns `{catalogId}`. Use a recent PNG, WebP or GIF from `ctx.images.process` in this child. The 128 most recent registered outputs are eligible for up to 15 minutes. An image derived from a catalog source must stay in its workspace.
- `ctx.jobs.submit()` returns `{jobId}` for one local follow-up. Only a completed `dry_run` without input assets can be repeated. Studio fixes the plan and provider before invoking the handler. Await the operation before returning. The MCP caller receives only the Studio receipt.

## 1.12.0

- A server workflow declaring `"runs": { "paramsKey": "runId" }` requires `workflows.contribute`, `workflows.runs` and `storage`. Set `studioApi` to `^1.12.0`. Include `runId` in the parameter schema. It starts with an ASCII letter or digit and accepts letters, digits, underscores and hyphens up to 128 characters.
- Implement `workflows[recipeId].runs`. The read-only `validateDispatch({ recipeId, workspaceId, runId, providerId, task, params })` returns `null` or a refusal message of up to 500 characters. `onJobsAccepted(jobs)` runs before workers start and again for open jobs at recovery. Handle repeats by job id and attempt. `onJobSettled(job)` returns whether the run changed. Each callback has a ten-second deadline.
- `ctx.jobs.list({recipeId, workspaceId, runId, after?})` returns `{jobs, next}` for that installation only. Pass `next` as `after` until it is null. Each page has at most 100 jobs in id order. Jobs include those three identifiers, job id, attempt, status, provider id and catalog id. This does not grant a global event subscription or permission to submit jobs.

## 1.11.0

- A server declaring `"studioApi": "^1.11.0"`, `images.process` and `storage` can call `ctx.images.process(input)`. New permissions require approval. Supply a relative `{ file }` in the extension's data folder or a live `{ imageId, workspaceId }` with `catalog.read`. All catalog sources in one call must belong to the same workspace.
- Use `crop`, `resize`, `trim`, `composite` (layers or grid), `chromaKey` or `quantize` on static PNG, JPEG or WebP images. These produce a new PNG in the extension's data folder. `readRgba` returns 8-bit RGBA pixels. `encode` writes PNG or lossless WebP from a source or pixels, or GIF from equal-sized frames. File results include a relative name, dimensions, MIME type and byte count. No operation adds an entry to the Library.
- Await each call. The host processes one request at a time and rejects concurrent requests with `extension_unavailable`. Limits are 32 MiB per file, 128 MiB of input, 8192 pixels per side, 16 Mi pixels per image and 4 Mi pixels per RGBA transfer or entire GIF (up to 120 frames, raised to 8 Mi pixels in 1.14.0). Composites accept up to 32 Mi input pixels across 64 layers or 256 grid cells. See [the request and result types](images.ts).

## 1.10.0

- `host.create.SourceImage` displays the first reference at its natural aspect ratio. A workflow that accepts references can supply `alt` and `className` and draw its own annotation overlay. Studio keeps the source file, name and location private.
- A workflow declaring `output.fidelity: "registered"` and `requires.features: ["perception_maps"]` receives `perception` in Create. `supported` checks the active provider's capabilities. `ready` describes the recommended draft settings. Studio applies them on provider entry when available and exposes `applyRecommended()` to restore them after manual changes. This never switches providers or updates provider defaults.
- Job intake checks the provider requirements, registration and lossless PNG format for registered maps, including direct submissions. Declare `"studioApi": "^1.10.0"` to use the new view APIs.

## 1.9.0

- A workflow with `composer.sequence: true` declares `"studioApi": "^1.9.0"`, `workflows.contribute`, `catalog.read` and at least two reference slots. Create supplies `sequence` for the active workspace, workflow and origin.
- `sequence.frames` lists loaded frame ids, indices and the origin flag. Use `sequence.select(id)` to replace the reference and keep the origin as an anchor. `sequence.upload(file)` starts a new sequence. `sequence.focusPrompt()` opens the prompt editor. The view can retry or load more history.
- `host.create.FrameImage` renders a loaded frame by id or the current reference while its index is unknown. Studio keeps image locations private. For sequence workflows, `buildSpec` receives `anchor: true` on references marked as anchors.

## 1.8.0

- A workflow can set `composer.sourceFirst` to label its source and `composer.aspectFromSource` to match the canvas to a new source. Studio keeps the draft by workspace and recipe id.
- `variation` controls how much a batch may change (`open`, `details` or `none`). `referencePromptFallback` supplies the prompt when a Create draft has references and no text.
- `output.sheetFill` uses an opaque fill even with reference images. Choosing transparency still takes precedence. The view receives the effective `outputBackground` and the canvas `aspectRatio`.
- `host.create.Layout` accepts `editorLabel` for the editor and results tabs. `host.create.ReferencePreview` displays the first reference with a remove button labeled by `removeLabel`. Studio keeps the image and its location private.
- Extensions that use these additions declare `"studioApi": "^1.8.0"`.

## 1.7.0

- Create and MCP pass the selected output background (`auto`, `opaque` or `transparent`) to workflow definitions in `WorkflowBuildInput.outputBackground`. A workflow can omit conflicting background instructions. Studio still controls the output.
- Extensions that depend on this field declare `"studioApi": "^1.7.0"`.

## 1.6.0

ComfyUI launcher ([ADR 0016](../../../../docs/adr/0016-code-extensions.md) → Amendment: ComfyUI launcher).

- Permission `comfy.launch` and `ctx.comfy`: `installs()` answers each detected install with an opaque `installId`, `label`, `flavor` (`portable`, `git` or `desktop`), `version`, `granted`, `startable` and `running` (`{url, owner}` or null). `start(installId, {profile?, idleMinutes?})` answers `{state: 'running', handle, url, attached}` after `/system_stats` answers, or `{state: 'user_action_required', reason: 'grant' | 'desktop', requestId, message}`. `openDesktop(installId)` answers `{state: 'opened'}` or the same grant answer. `status(handle)` answers the server or null; `stop(handle)` stops it with its process tree.
- `profile` is `default`, `lowvram` or `cpu`; `idleMinutes` is 1 to 240 (default 15). Studio builds the rest of the command line; any other option is refused.
- Error codes, as the `code` of a failed call: `unknown_install`, `argument_refused`, `path_refused`, `python_not_found`, `not_owned`, `busy`, `start_failed`, `desktop_not_found`.
- `code.contributes.comfyLauncher: true` (needs a `server` and `comfy.launch`) and the server part `comfyLauncher.start(input)`: Create's Start ComfyUI calls it with `{}` over IPC.
- The extension list carries `comfyLauncher`.
- An extension that uses any of these declares `"studioApi": "^1.6.0"`.

## 1.5.0

Wildcards and helpers ([ADR 0021](../../../../docs/adr/0021-wildcards-and-helpers.md)).

- `code.contributes.wildcards`: a relative `.json` path to one wildcard list file (`schemaVersion: 1`, `lists`). Studio reads it from enabled extensions without starting a process.
- `code.contributes.helpers`: 1 to 32 relative `<name>/SKILL.md` paths. Each is an Agent Skills file whose `name` matches its folder, with a `description` of at most 300 characters and an optional `## Brief`; without one, the description stands in. Cozy reads `metadata` keys `cozy-title`, `cozy-packs`, `cozy-categories`, `cozy-workflows` and `cozy-wildcards` (comma lists) and the `## Recipes` lines. A body over 5,000 tokens (characters / 4) is skipped, never cut. Other files in the folder, such as scripts, are never read or run. The helper id is `<extension id>:<name>`.
- `workflows[].helpers`: up to 10 helper ids (`<source>:<name>`) a workflow uses by default. Studio adds them as explicit helpers whenever that workflow is open in Create or named in a request, and `studio_recipes` lists them.
- Permission `wildcards.read` and `ctx.wildcards`: `search({q?, limit?, presetIds?, packIds?, categories?})` answers `{forStyles, lists, keywords}`; `get(listId, {offset?, limit?})` answers one page of at most 500 entries; `resolve(prompt, {seed?, count?, presetIds?, packIds?, categories?})` answers a preview roll with no job and no spend.
- Permission `helpers.read` and `ctx.helpers`: `match(context?)` answers the helpers that apply, explicit and pinned ones first, each with `match: {reason, score, on}`; `get(id, {depth?})` answers the Brief (default) or the full body; `context({context?, ids?, budget?})` answers one block inside a token budget (1 to 8,000, default 800). A context is `{presetIds?, packIds?, categories?, recipeId?, lists?}`.
- `host.helpers`: the same three calls from a UI bundle, under the same permission.
- Error codes `not_found` (unknown list or helper id) and `helper_disabled` (409, a helper the user turned off in Settings → Helpers).
- An extension that uses any of these declares `"studioApi": "^1.5.0"`.

## 1.4.0

Provider presets ([ADR 0016](../../../../docs/adr/0016-code-extensions.md) and [ADR 0017](../../../../docs/adr/0017-modular-providers.md) amendments).

- Permission `providers.presets` and `code.contributes.providerPresets`: 1 to 32 presets, each with an `id`, a `file` (a `.cozy-provider.json` of kind `comfy-workflow` with its `workflow` and a `preset` block: `id`, `version`, `task`, `profile`, `minVramGb`, `license`, optional `licenseUrl`, `commercial`) and `labels` (`en`, optional `es`).
- `code.contributes.modelSets`: one model catalog (`parseComfyModelCatalog`): `schemaVersion: 1` and `files`, each with `name`, `directory` (a ComfyUI models folder), `url` (`https://huggingface.co`), `size`, `sha256`, `license` and `commercial`. A preset's `modelFiles` name catalog files.
- An extension that contributes provider presets may have no `server` and no `ui`: Studio reads its files and runs no code.
- `parseProviderPresetFile` checks a preset with the custom provider validator and the catalog; Settings lists presets of enabled extensions that hold the permission, and an invalid one shows its issues.
- An extension that contributes presets declares `"studioApi": "^1.4.0"`.

## 1.3.2

Workflow presentation from the manifest ([ADR 0019](../../../../docs/adr/0019-workflow-extensions.md)).

- Optional workflow fields `category`, `icon` and `card`. `category` is a picker group from Studio's closed list (`create`, `character`, `story`, `animation`, `game-assets`); an unknown or missing one shows under `create`. `icon` is a key from `CODE_EXTENSION_WORKFLOW_ICONS`; an unknown one shows a neutral icon. `card` is a `.webp`, `.png` or `.jpg` image under `assets/` (4:3, such as 640×480), served without a process.
- Create's picker lists the workflows of enabled extensions with their own recipe ids, in their category, with the manifest title, description, icon and card. A workflow that takes over a built-in id keeps that workflow's place and card.
- The hash route `#recipe-<recipeId>` opens an extension workflow. When its extension is off or missing, Create says so in place of the view.
- Library cards, job rows and the Create header name extension workflows by their manifest title, in English or Spanish.
- Optional workflow `requires`: `features` from `PROVIDER_FEATURES` (`multi_reference`, `precise_edit`, `exact_layout`, `perception_maps`) and `minInputImages`. A provider runs the workflow when it is tested, has every feature and takes enough input images; Create and `studio_generate` refuse any other provider with `unsupported_recipe_provider`. Omitted, every tested provider runs it.
- Built-in workflows declare the same `requires`; provider manifests declare `facts.features`, and custom providers only the features the user declares. Their provider lists stay as before.
- `studio_recipes` adds `category` to each summary and `requires` where a workflow has one; an extension workflow with `requires` adds the built-in `supportedProviders` that meet it.

## 1.3.1

Workflow extensions, the Create slot ([ADR 0019](../../../../docs/adr/0019-workflow-extensions.md) → D-c).

- UI `workflows[recipeId]`: `View` and `buildSpec`. When an enabled extension owns a recipe id, Create mounts its `View` in place of the built-in view, inside an error boundary; a crash shows an error card with Reload and Disable. On Generate, Studio builds the spec as for Default, runs the UI `buildSpec` (the same pure function as on the server), checks the answer as for MCP and applies it. Intake checks the spec again.
- View props: `params` (schema defaults filled in), `setParams`, `prompt`, `setPrompt`, `references` (a count), `isGenerating`, `generateBlock`, `generate()`, `workspaceId`, `providerId` (read only) and `language`.
- Host kit: `host.create.Layout` (`controls` in Create's parameter dock, `children` in the canvas), `host.create.Results` and `host.ui.ControlDropdown` (`title`, `value`, `options` of `{value, label}`, `onSelect`, optional `tooltip` and `icon`).
- The extension list carries `workflows`: each manifest workflow with its parameter `schema` (null when unreadable).
- Create's spec path skips the workflow for edits of one image from the viewer; those jobs keep the plain edit spec.

## 1.3.0

Workflow extensions, part one ([ADR 0019](../../../../docs/adr/0019-workflow-extensions.md)).

- Permission `workflows.contribute` and `code.contributes.workflows`: each Create workflow is declared statically with `recipeId`, `labels` (`en`, optional `es`), `paramsVersion`, `tasks` (`default`, `supported`), `parameters` (a JSON Schema path), optional `references.max` and `output.fidelity`, and `mcp` (`generate` or `ui-only`). Studio lists workflows, checks params and serves workflow assets without starting a process.
- Recipe ids: a bare id (`character`) is reserved for first-party extensions from the official source or a dev source; any other extension uses `<extensionId>/<name>`. One enabled extension owns each id; enabling a second claimant answers 409 `workflow_in_use`.
- An extension without a `server` declares every workflow `mcp: "ui-only"`.
- Server `workflows[recipeId].buildSpec(input)`: a pure function. Studio calls it over IPC with a 10 s deadline for `studio_generate` and `studio_plan_generation`, checks the answer (`WorkflowSpecContribution`: task, prompt, negative prompt, `recipe-provider-directives/v1` directives, quality texts, one role per reference; any other field is refused) and builds the Generation Task Spec itself. A workflow never picks a provider or a model.
- Job intake checks every spec for an extension workflow, whoever built it: the task, the params against the schema, the reference count and the directives.
- Error codes `workflow_unavailable`, `workflow_spec_invalid` and `workflow_in_use`.
- An extension that contributes workflows declares `"studioApi": "^1.3.0"`.

## 1.2.0

- `code.contributes.imageNames`: names one of the extension's own tools with `read` access. Studio's Library rename dialog calls it with `{imageIds}` (at most 4 images per call) and reads `{names: [{imageId, name}]}`; a name is the image's new title, and Studio makes the file name from it. The user reviews every name before anything is renamed.
- The extension list carries `imageNames`, the tool name or null.

## 1.1.0

- `ctx.runtime` with the `runtime` permission: `status()`, `start(modelId?)` and `stop()`. Studio starts the pinned `llama-server` of the extension's `runtime/catalog.json` on loopback and returns its URL and a per-start key. The extension never downloads, never sees the model folder and never starts the engine itself.
- `runtime/catalog.json` format (`parseRuntimeCatalog` in `runtime.ts`): one engine list per platform and the GGUF models, each file pinned by URL, size and SHA-256.
- `ctx.catalog.imageBytes(id, { maxEdge })`: a JPEG copy fitted inside `maxEdge` pixels (64 to 2048), upright, with transparency on white. A local vision model reads it; without `maxEdge` the call returns the file as before.
- UI `host.openSettings()`: opens Settings → Extensions, where the user downloads or deletes the model.
- Catalog models may carry a `summary` (`en`, optional `es`) that Settings shows next to the size and memory.
- An extension that needs `ctx.runtime` declares `"studioApi": "^1.1.0"`; Studio 1.0.0 blocks it with "needs a newer Studio".

## 1.0.0

- First version: manifest `code` block, `ctx.storage`, `ctx.settings`, `ctx.catalog`, `ctx.events`, `ctx.log`, MCP tools from the manifest, UI `host`.
