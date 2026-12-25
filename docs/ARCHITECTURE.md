# Architecture

Cozy Studio is a local-first image studio. The React/Vite UI is the main product surface. A local Bun/Hono backend keeps state in SQLite, serves managed assets and sends live events over SSE. Provider adapters own execution. Only the optional Codex route uses `codex app-server`.

This page owns the product boundaries and contracts. [Design](DESIGN.md) owns visual and interaction rules. [CONTEXT.md](../CONTEXT.md) defines the terms. `package.json` owns the versions.

```mermaid
graph TD
    UI["React/Vite UI"] --> COMMAND["Command Center"]
    UI --> PIPE["useGenerationPipeline"]
    UI --> RUNTIME["useStudioRuntime"]
    PIPE --> RUN["Local Generation Run"]
    RUNTIME --> SYNC["Local Studio Sync"]
    RUN --> API["Bun/Hono local API :17223"]
    SYNC --> API
    API --> EVENTS["GET /api/events (SSE)"]
    EVENTS --> RUN
    EVENTS --> SYNC
    API --> CATALOG["/api/catalog + /library/*"]
    API --> SETTINGS["Studio Settings"]
    API --> DB["SQLite .studio/studio.sqlite"]
    API --> LIB["Studio data folder + output folders"]
    API --> PROVIDERS["Provider Boundary"]
    PROVIDERS --> CODEX["Codex Product Runtime"]
    CODEX --> CX["codex app-server ws://127.0.0.1:17224"]
    CX --> TURN["Codex image turns"]
    PROVIDERS --> CHATGPT["ChatGPT subscription HTTP adapter"]
    CHATGPT --> RESPONSE["HTTP request + SSE image response"]
    PROVIDERS --> GROK["Grok Imagine adapter"]
    GROK --> GHTTP["Authenticated xAI HTTP"]
    GROK --> GCLI["Grok Build CLI under fallback policy"]
    PROVIDERS --> NEON["Neon AI Gateway"]
    PROVIDERS --> FAL["fal.ai hosted API"]
    PROVIDERS --> OPENAI["OpenAI Images API"]
    PROVIDERS --> REPLICATE["Replicate hosted API"]
    PROVIDERS --> GOOGLE["Google Gemini image API"]
    PROVIDERS --> COMFY["ComfyUI local runtime"]
    PROVIDERS --> AGY["Antigravity headless CLI"]
```

## Product shape

- **Local-first:** SQLite state, references, transcripts, thumbnails and logs live in the Studio data folder. Generated images go to the output folder captured at intake, which can be outside the Studio data folder. User data stays outside the repository.
- **Catalog-first:** the Image Catalog is the durable and UI truth for images. The former workspace snapshot shape exists only as an explicit export.
- **Provider-aware:** built-in providers run behind backend adapters and do not change the product center. ChatGPT uses its subscription HTTP endpoint and creates no Codex threads. Codex uses local `codex app-server`.

### Shell navigation

`StudioNavigationRail` renders the primary destinations and shell actions from the same controller projection as `HeaderToolbar`. The header is contextual. `AppContent` places both next to the workbench, so the existing Create resize observer measures the available workspace after both navigation and operations rails. Settings domain requests and style hashes keep their existing contracts. Jobs stays demand-mounted; its last list selection is a browser-session preference. Workspaces uses a right-side customUI Sheet. The workspace order is persisted atomically by `PUT /api/workspaces/order` and the SQLite `display_order` field (migration 27); the catalog workspace summary returns up to three recent entries for thumbnail-only previews. Tags and collections are read through their existing workspace-scoped endpoints.

## Frontend seams

- **Shell:** `hooks/useStudioShell.ts` composes the shell. The cross-domain policies live in `hooks/useGenerationQueueController.ts`, `hooks/useCatalogModalDetailHydration.ts` and `hooks/useStudioReset.ts`.
- **Runtime:** `hooks/useStudioRuntime.ts` combines backend health, onboarding, diagnostics and readiness. ChatGPT and Codex usage come from their own sessions. One never fills in for the other.
- **Backend calls:** every call goes through `services/studio-api/` (typed HTTP and errors) or `services/studioEventSource.ts` (the one shared SSE connection). `hooks/useLocalStudioSync.ts` mirrors jobs, logs and catalog changes.
- **WebMCP:** where the browser has `document.modelContext`, `hooks/useStudioWebMcp.ts` loads `lib/webMcp.ts` on demand and registers page tools for browser agents. Studio tools go through `services/studio-api/mcp.ts` to the MCP gateway, so Agent access applies; page tools change only the view. See `docs/agents/mcp.md`.
- **Catalog:** `hooks/useCatalog.ts` owns catalog reads, mutations, trash and refresh scopes. `lib/catalogRequestGate.ts` ties each read to a view generation, so a stale response cannot publish into a newer view.
- **Catalog images:** `lib/studioCatalogView.ts` and `lib/studioCatalogImageAdapter.ts` turn Catalog Entries into UI images.
- **Ranked Library search** appears for an enabled server with `contributes.librarySearch`. The first enabled contributor answers `search/status` and `search/rank` via the host proxy. The Library sends controls to `search/action`. Model downloads use the files runtime with explicit confirmation. The extension owns its engine, index, progress and recovery.
- **Read access** uses GET and POST on `/api/catalog/ranked`. Studio filters live workspace outputs before ranking, checks the returned IDs again, excludes the example and pages up to 100. MCP and WebMCP use `studio_catalog`. The query stays in memory.
- **Originals:** the image viewer loads the original asset. When it is missing, the viewer shows an error, never a reduced substitute. Thumbnail drags carry only a Catalog Entry ID.
- The image actions menu opens originals through their asset URLs. Studio's own page can ask `POST /api/catalog/:id/open-folder` to open the containing folder. The server resolves the Catalog Entry inside its registered storage folder before launching the file manager.
- **Generation:** `services/localGenerationRun.ts` submits an atomic Persistent Job batch and returns catalog-derived results with a complete or partial status.
- **Export:** `lib/studioLegacyWorkspaceSnapshotExport.ts` derives the export-only legacy workspace JSON. There is no browser batch store, import or recovery path.
- **Library Archive:** `useWorkspaceArchive` in Settings > Workspaces uses the workspace API to export originals and metadata as a ZIP, or import it into a new workspace. This does not import the legacy snapshot shape.
- **Routes.** `components/shell/StudioViewport.tsx` demand-loads Library, Create and Styles. Enabled extensions can request `keepMounted` to keep their view state between visits.
- **Style Packs.** The Styles tab and Create catalog share the installed Style Pack registry. Default Create keeps structured style layers. Named workflows put a preset's visual directions in their editable prompt. Provider card variants never replace the default card or the Style Preset Manifest.
- **URL state:** `hooks/useLibraryUrlState.ts` owns the Library query parameters. `WorkspaceContext` resolves the URL workspace only after the workspace list loads. An unknown ID becomes `default`.

## Backend seams

All paths are under `apps/local-server/src/`. `appFactory.ts` composes the route modules, and each module owns its domain.

- The Claude Code adapter checks the native CLI session before sending reference bytes. The status and analysis commands use the same CLI and profile. The browser receives a status and can prompt the user to sign in through Claude Code.
- Private Ollama requires 0.40.19 or newer. The adapter validates the selected installed vision model and sends images to its local manifest digest. Cloud tags and remote model metadata block the request before any image is sent.
- `jobRoutes.ts` and `persistentJobIntake.ts` own job intake. Intake runs `validateWorkflowSpec`, the check every client runs, so a spec whose workflow does not support its task, provider or params answers 400 (`workflow_task_unsupported`, `workflow_provider_unsupported`, `workflow_params_invalid`). `providerExecutionPolicy.ts` resolves the execution fields: the explicit request, then the selected provider's default, then the bootstrap fallback.
- `catalog.ts`, `catalogCollections.ts` and `catalogTags.ts` own Catalog Entries and the workspace-scoped collections and tags. A rename updates membership in one transaction. `db/` holds the SQLite connection, the migrations and the domain stores.
- Smart Collections store a validated filter, not image memberships. Catalog reads combine that rule with the request filters; counts evaluate the same rule. `GET /api/catalog/facets` supplies the provider, workflow and style values present in the workspace.
- `catalogOrganize.ts` groups the newest 5000 images in no manual collection (`listSuggestionImages` in `catalog.ts`, tagged or not). `catalogPromptGroups.ts` first groups them by how their full prompts start, then style and workflow metadata and words of short prompts fill the rest, at most 20 groups. `GET /api/catalog/suggestions` returns editable proposals without provider calls or writes, and `studio_suggest_groups` returns the same groups to agents. With `source=references` it groups the imported references (Catalog Entries with `origin = 'input'`, in no collection) only by the first word of their file name that is not a number or a hash, and the dialog offers that source when the workspace has references. References that no file name group takes are then grouped by look (`visualGroups.ts`, newest 2000). `referenceGroups.ts` reads the stored vectors without starting an extension or a download. The index lists references first, but search ranks only the outputs that the catalog query passes to it. The UI applies each selected group through the atomic organize command and undoes its operation IDs newest first.
- `GET /api/catalog/unorganized-counts` returns the unorganized image count of every workspace that has any, in one grouped query. `studio_status` reads it instead of one count per workspace.
- `wildcards/userLists.ts` checks each user list revision and copies the previous file to Studio Trash before replacing it. `wildcards/transfer.ts` imports lists through a staging directory, from Allowed import folders (agents) or from the content the user picked in the page, and exports user collections as ZIPs. It shares `zipEntries.ts` with Library Archive to validate ZIP paths, sizes and integrity before publishing files.
- `libraryArchive.ts` owns the versioned archive manifest, streamed export and bounded import. `libraryArchiveRoutes.ts` exposes `GET /api/workspaces/:id/export` and `POST /api/workspaces/import`. Import remaps image and batch IDs, writes originals under `outputs/imports/<workspaceId>/`, and commits the workspace and metadata in one transaction. Failure removes only files written by that request.
- `managedAssetPolicy.ts` validates provider assets against the storage folders that the job captured (`JobLibraryContext`). `workerAssetFinalizer.ts` owns recoverable file, Asset, Catalog and job finalization.
- `worker.ts` runs one Effect `ManagedRuntime`. SQLite stays the job authority. The global and per-provider limits choose which jobs run. Capacity is released only after cleanup and finalization finish.
- `providers/providerEffect.ts` defines the typed failure boundary. Every HTTP body, SSE reader, CLI process, temporary folder and Codex RPC listener has explicit cleanup. Retries stay inside the operations that allow them. Studio never retries a whole job.
- `codex/sessionPool.ts` shares Codex sessions and serializes turns. Each job keeps its captured transport.
- Each built-in provider has a Provider Manifest in `packages/shared/src/providers/<id>.ts`, listed by `packages/shared/src/providers/registry.ts`, and an adapter folder `providers/<id>/` listed by `providers/registry.ts` (ADR 0017). The adapter (`providers/adapter.ts`) holds the worker target, the input compiler, the execution defaults, the executor, for env-configured providers their env readiness, and the provider hooks: job intake checks (`intake`), retry checks (`retry`), the Library metadata of its images (`catalogMetadata`) and its job event fields. `persistentJobIntake.ts`, `jobRoutes.ts` and `worker.ts` call the hooks and keep only the generic checks. `PROVIDER_FACTS` (labels, input and output limits, transparency, sizes) and `BUILT_IN_PROVIDER_CAPABILITIES` in `packages/shared/src/providerCapabilities.ts` are projections of the manifests; the UI derives its provider chrome from them. The manifest's `ui` field picks the Settings execution defaults panel (generic fields or a built-in panel), the Create composer kind, the output formats and the rules that show model- or operation-dependent controls (`controlRules`, read by `resolveProviderComposerControls`). `ProviderExecutionDefaultsFields.tsx`, `lib/composerProviderProjection.ts`, the toolbar and `lib/studioGenerationRequest.ts` read it instead of checking provider ids; the composer kind also decides which provider fields a job carries. `providers/runtimeConfig.ts` and the runtime doctors in the Grok, Antigravity and Codex folders own preflight. `providers/secretStore.ts` is the Provider Secret Store: `Bun.secrets` (service `Cozy Studio`, name `provider/<id>/<slot>`), or `provider-secrets.json` next to the sign-in store when the OS store fails or `STUDIO_SECRET_STORE=file`. Startup loads the saved keys into memory, so preflight stays synchronous. An adapter's `apiKey` declares its Settings key field and the environment variables that win over it; executors and the xAI token reader read keys through `resolveProviderSecret`. `GET /api/providers/secrets` returns the source and a masked hint, and only the Settings UI saves and removes keys. Comfy runs and preflight read `COMFY_API_URL`, then the URL saved on the ComfyUI card. `providerRuntimeSnapshot.ts` builds preflights, capabilities and the execution blocker from one set of runtime reports for `/api/providers` and job intake. `providers/providerInputCompiler.ts`, `providers/externalProvider.ts`, `providers/providerExecutionDefaults.ts` and `workerRouting.ts` read the adapter registry.

- Each Studio instance supplies its approved provider adapters to API requests and the worker through `providers/registry.ts`. `providers/extension.ts` checks the job snapshot, projects authorized reference bytes and hands a single result to the external image finalizer. `extensions/host/providerSecrets.ts` binds keys to the approved policy. Only the worker may invoke the provider and its [credential broker](adr/0017-modular-providers.md#level-3-provider-extensions-and-the-credential-broker).

### Agent gateway

`mcpRoutes.ts` exposes validated tools through the loopback gateway and the stdio bridge in `scripts/studio-mcp.ts`. The **Agent access (MCP)** setting gates every call. [Studio MCP](agents/mcp.md) owns the tools, the access levels, the import limits and the agent HTTP route allowlist.

`referenceImport.ts` owns reference imports:

- It reads files only inside the realpath-resolved `mcpAllowedImportRoots`. An empty list turns off file import. Parent traversal and symlink escapes are rejected.
- Imports need write access, are stored as WebP and keep the source and stored digests.
- A replay reuses the saved catalog identity and starts no job. Providers receive only managed Catalog Entry references.

### Updates

`appFactory.ts` selects one update controller for the process. `repositoryUpdates.ts` fast-forwards a clean `main` checkout; `releaseUpdates.ts` stages portable releases. Both use `/api/updates` and the existing mutation guard. Every POST under `/api/updates` needs `Content-Type: application/json`, also `/stop` and `/restart`, which read no body: a cross-site form cannot send that header, so it guards these routes against CSRF. A request without it gets a 415 that names the header.

- Git defaults to the Commits channel and may select Releases. The portable source always uses Releases. A channel change invalidates the checked update; Apply must match the checked source, channel and token.
- Both refuse while jobs are queued or running and block mutations while applying. A failed Git dependency install keeps its retry lock. After installation, the backend exits with code 75, and its managed launcher restarts the processes it owns.
- Portable updates require the matching target asset and its SHA-256 digest. Extraction is bounded and confined to the ZIP's `Cozy Studio/app/` entries. The staged manifest must match the checked version and target. Before apply and each cleanup, fresh protected roots include the Library, registered image destinations and External Output Sources, installed extensions and explicitly configured extension sources. Cleanup rejects overlaps with those roots, links, database files and `.studio` state before removing an app copy.
- A published release can carry animated scenes for its notes. `release/showcase/` is their source and `release:showcase:check` gates the release; `release.yml` attaches the built file as `Cozy-Studio-Showcase.json` ([Releasing](RELEASING.md#update-showcase)). The shared validator in `packages/shared/src/updateShowcase.ts` accepts only script-free SVG from an allowlist, and the server and the page both use it. After a check, `releaseShowcase.ts` downloads the asset of the new release and of up to two skipped ones in the background. It requires HTTPS, the asset's `sha256:` digest, at most 256 KB and one 10 s limit, and compares the digest before parsing. It caches the exact bytes under the Studio Data Folder in `cache/update-showcase/`, named by digest. The status lists each version and digest, and `GET /api/updates/showcase` returns the checked files. The page validates them again and draws each scene only as an image with a `data:` address. Any failure writes one log line and leaves the dialog with the plain release notes. `studio_updates` gives agents the scene text, never the art, and marks it as untrusted.
- The portable root launcher manages exit 75 and swaps only the `app/` folder. The default data folder sits beside it. A new app keeps `.update-pending` until the server listens; a failed start restores `app.previous` and preserves the failed copy. Existing recovery folders are never overwritten by the launcher. Other unmanaged launch modes can check for updates but cannot update or restart.
- The browser remembers the highest stable installed version and the last guide shown for each update source. It waits for the UI and server versions to match and for setup and other dialogs to close. A version increase, a portable swap on first observation, or the exact commit after a managed Git update and restart can open the guide once. A first install or an available update only establishes the baseline. Users can reopen the guide from Settings → Version & help → What’s new.
- Edit the local highlights in `lib/studioUpdateGuide.ts` and both language dictionaries. The guide takes its version from the build. Change its `edition` when shipping new highlights at the same version. A minor item needs just a title and description. Interactive examples in `components/StudioUpdateGuide.tsx` use bundled artwork and temporary state. Only an explicit link opens a Settings row.

## Generation flow

1. The UI collects the prompt, workflow, attachments, provider, batch count and workspace. `useGenerationPipeline` hands them to the local generation runner. No browser queue owns the job lifecycle.
2. The runner builds a provider-independent Generation Task Spec. Studio owns Default and Styles. Active styles select the `styles` contract. For a named workflow, Studio checks the enabled owner’s contribution against its definition before intake ([ADR 0019](adr/0019-workflow-extensions.md)).
3. Intake resolves Wildcard Tokens in the prompt and the negative prompt once per job, before automatic filing: providers see the resolved text and the job keeps the template and picks ([ADR 0021](adr/0021-wildcards-and-helpers.md)). The backend captures each item's storage folders (`JobLibraryContext`: the Studio data folder and the output folder) and execution policy. It commits the requested count, the ordered membership and all jobs in one SQLite transaction before dispatch.
4. The Provider Boundary compiles each spec into provider-specific input. New Codex jobs capture `codex app-server`, and new ChatGPT jobs capture subscription HTTP. Historical jobs keep their captured contract. Other providers run only when a concrete preflight passes.
5. Completed jobs write Local Assets to the output folder, and Catalog Entries, transcripts and logs to the Studio data folder. HTTP results keep their original pixels. A different returned aspect ratio is an `asset.dimensions.info` event, not a reason for review.
6. The UI refreshes `/api/catalog` by job ID and shows catalog-derived images.

### 3D model results

A `model_generate` job takes one input image and an optional prompt. Workflows require `model_output`. An approved Extension API 1.28.0 provider can return one static preview and one GLB. The child bounds the IPC payload before sending it. The host checks the preview (16 MiB limit) and the self-contained GLB (256 MiB limit) before writing either. A missing model fails the job. A GLB that fails validation leaves the preview and an `asset.model.rejected` warning.

The worker checkpoints the staged file alongside its preview. The finalizer checks the file and stores it by SHA-256 in `.studio/models/`. A single transaction registers the Catalog Entry and its Model Attachment. The Library uses the preview and loads the model on demand. With `catalog.read`, an extension view can read model statistics through `host.catalog.detail(id)`. Only Studio manages files in the Model Store.

Library Archives with models use version 4 and include each distinct GLB once. Archives without models stay at version 3. See [ADR 0023](adr/0023-3d-model-attachments.md) for recovery, purge and import rules.

## Jobs and batches

- `/api/jobs/batches` takes a client request identity. The same payload with the same identity returns the same accepted batch. The same identity with different content is a conflict. A lost acknowledgement triggers reconciliation, not a new generation.
- `job_batches` and `job_batch_members` define the requested membership. Intake queues every accepted member before it sends notifications, so an observer error cannot leave a batch partly dispatched.
- `/api/jobs/batches/plan` runs the same intake and returns each item's provider, model and prompt. It creates no job, calls no provider and rejects inline references.
- Retry failed sends the observed attempt numbers and a request identity. SQLite requeues only the matching attempts that are still failed and archives each earlier snapshot in `job_attempts`. Cancelled or uncertain items do not qualify.
- `/api/jobs/{id}/status` is the compact read that observers use to reconcile. An observation failure is not a job failure.
- A `needs_review` job offers inspection, or Resume when it has a known remote identity. It never authorizes a new provider submission.

## Persistence

- SQLite is the durable source of truth for jobs, cataloged assets, storage folders, workspaces, settings, events and system logs. Browser storage keeps only bounded preferences and input state.
- `apps/local-server/src/db/migrations.ts` builds a new database from the schema version 20 baseline, then runs the later ordered migrations. Each start runs pending steps in one transaction and records them in `schema_migrations`. Studio opens schema version 20 (every release since v0.1.1) and later. It refuses an older database before any write; the user opens that database once in Studio v0.2.0, which updates it, and then in this Studio.
- Workspace is the top-level catalog scope. Each workspace has exactly one Library: its Catalog Entries, tags and collections ([ADR 0012](adr/0012-one-library-per-workspace.md)). Tags are per workspace (`catalog_tags` key `(workspace_id, name)`). Project routes, contracts, columns and tables are retired.
- Builds older than migration 27 ignore `display_order`; workspaces they create get position 0.
- Workspace delete (`DELETE /api/workspaces/:id`) first rejects Default (400) and an unknown id (404). Then it moves the live images to the trash through the soft-delete path (`archiveByFilter`). If an image fails to move, it answers 500 with `failed` and keeps the workspace, its tags and its collections. Then one transaction checks for new live images (409 when one arrived) and deletes the tags, the collections and the workspace row.
- `PATCH /api/catalog/:id` takes `isFavorite` and `workspaceId` only. Tag and collection changes go through `POST /api/catalog/commands/organize` (`organizeCatalogImages`): up to 2000 images in one transaction, all checks before the first write, nothing deleted.
- `catalog_organize_history` holds organize changes. Each changed organize call records its actual pairs and source in the same transaction; unchanged calls return a null operation ID. History keeps 20 changes per workspace and is removed with the workspace. `GET /api/catalog/commands/organize/history` reads it; `POST /api/catalog/commands/organize/:operationId/undo` restores the newest active change, preserving prior membership. Repeating Undo is safe; a newer active change returns 409. Created collections stay in place.
- A non-null `catalog_collections.rule_json` identifies a Smart Collection. Generation cannot add manual membership to a smart collection, and organize commands reject smart targets. Only manual memberships affect Unorganized. Library archives preserve smart rules and evaluate them against the imported images, including their saved provider metadata.
- Library Archive imports accept at most 1 GiB, with a 2 GiB expanded limit. ZIP structure and paths are validated before writes. Processed entries require matching length and CRC; images declared above 64 MiB are skipped without inflating or verifying their payload. Invalid image bytes are reported as skipped; invalid archive structure or corrupt processed entries reject the archive. Generation config drops credentials and local asset references. The importer merges only images whose bytes and portable metadata match, ignoring manifest IDs and ZIP paths. It remaps collection members to the kept entry and assigns one new batch ID per source batch.
- Before Studio applies a pending schema migration to an existing database, it writes a `VACUUM INTO` copy to `.studio/state/pre-migration/` and keeps the newest 3. If the copy fails, no migration runs and startup stops with an error. Studio never restores a copy by itself.
- Image move (`PATCH /api/catalog/:id` with `workspaceId`, and bulk `POST /api/catalog/commands/move` for up to 100 images per call) rejects an unknown workspace (`400` on single patch, `404 unknown_workspace` on bulk move) and never creates one. For each live image it updates `workspace_id`, creates each missing tag in the destination with the source color, removes the image from collections of other workspaces, and moves the file into the destination workspace subfolder when workspace is the first output folder level (moving the file first and rolling it back if the catalog write fails).
- File moves (`catalog.ts` `moveCatalogImageFile`, `catalogFileMoves.ts`) write the File Move Log before the file moves, and the rows commit with its `done` mark. `initStudio` puts back every move that never committed ([ADR 0018](adr/0018-collection-folders-on-disk.md)). `workspaces.folder_name` stores each Workspace Folder name; `PATCH /api/workspaces/:id` with a new name moves that folder as one logged operation and answers `409` with `failed` when a file cannot move. `POST /api/catalog/commands/apply-workspace-folders` returns an `operationId` that `POST /api/catalog/commands/undo-file-moves` takes. A move also repoints every `assets` row of the image's job and the quoted path in `jobs.source_spec_json` of later jobs that used the file as a source. Legacy animation frames (`.studio/state/animation-sequence/`) and thumbnails (`.studio/thumbnails/`) live in the data folder, not in the Output Folder, and never move: frames link to images by id, and size variants of the old path are rebuilt once for the new path.
- Collection folders (ADR 0018): `workspaces.collection_folders` turns them on per workspace. Intake (`readLibraryContext`) captures `JobLibraryContext.collectionFolder` when the job files into a manual collection, workspace is the first folder level and an Output Folder is selected; `formatOutputRelativePath` puts it after the workspace folder. `catalog_collections.folder_name` stores the folder, and SQLite triggers keep `catalog_images.folder_collection_id` on the first manual collection the image joined. After a membership change (organize and its undo, collection create and patch, and Cozy Organizer through the extension catalog backend), `collectionFolders.ts` `syncCollectionFolderFiles` moves each changed file to its Folder Collection's folder as one `collection-folders` File Move Log operation. `POST /api/catalog/:id/folder-collection` ("Use as folder") changes the Folder Collection and moves the file, or answers `409` and changes nothing. A file that cannot move publishes `catalog.batch_changed` with `fileMoveFailures`, and the app shows a notice. `GET /api/catalog/collection-folders/preview?workspace_id=` plans moving existing files (`planCollectionFolderMoves`); `POST /api/catalog/commands/apply-collection-folders` moves them as one undoable `collection-folders-apply` operation, and undo removes the collection folders it empties. `PATCH /api/catalog/collections/:id` with a new name moves the collection folder first (`renameCollectionWithFolder`, a `collection-rename` operation) and answers `409` with `failed` when a file cannot move; `DELETE` reads the members first and syncs their files to their next collection.
- Catalog reads default to one workspace (`studio_catalog` keeps `workspace_id` required and accepts an optional `origin` filter). Explicit `scope=all` and `scope=trash` queries span workspaces on `GET /api/catalog`, `GET /api/catalog/ids` (capped at 2000 ids), and `GET /api/catalog/facets?scope=all`, using keyset cursors (`cursor`/`nextCursor`) on `created_at` + `id` backed by migrations 29 (`origin` + backfill + `idx_catalog_images_deleted_origin` / `idx_catalog_images_all_created`) and 30 (`deleted_from_path`). `origin` (`generated`, `input`, `imported`) also supports `origin=outputs` (`generated` + `imported`); `unorganized` counts and filters exclude `origin = 'input'`.
- Soft-deleting a non-shared Catalog Entry records its library-relative `deleted_from_path` so `restoreCatalogImage` returns the file to its original folder. Input entries backed by shared files in the Input Store (`.studio/inputs/`) or the older `.studio/references/content/` flip only their catalog flags/rows on soft-delete, restore, and purge without moving or deleting the file on disk, and re-uploading into the same workspace restores an archived entry. Builds older than migration 29 ignore `origin` (defaulting inserts to `'imported'`) and `deleted_from_path` (`NULL`).
- `studio_status` counts non-input unorganized images per workspace. Only explicit `scope=all`/`scope=trash`, trash restore-all, and purge read across workspaces.
- The `libraries` rows are storage folders: the Studio data folder and the output folders. `catalog_images.library_id`, `jobs.library_id` and `/library/<id>/` point at them. `workspaces.library_id` is unused.
- `StudioWorkspace` is the shared API contract. Shared Effect schemas validate Workspace and Job intake before route logic runs.
- Persistent Jobs carry the Studio data folder, the output folder and naming captured at submit, and durable finalization checkpoints. Recovery resumes finalization without duplicate records or events.
- `/api/jobs` and `/api/catalog` are summary-first. `/api/jobs` returns all open jobs (`queued`, `running`, `needs_review`) apart from the cursor-paged history. History filters never hide open work.
- Catalog batch mutations emit one scoped `catalog.batch_changed` event. A revision gap on the event stream restarts reconciliation.
- Studio reset and the trash purge need a confirm token in the request body. Without it they answer `confirmation_required` and change nothing.
- External Output Sources are read-only until the user imports selected files as Local Assets.

### Storage locations

- `resolveStudioDataRoot` in `apps/local-server/src/config.ts` resolves the private app-data folder. The Studio data folder is its `Library` folder, and extensions are in `Extensions`. [Platform support](PLATFORMS.md#default-paths) has the table for each OS. Internal state of the Studio data folder is under `.studio/`.
- A new Studio data folder registers `Cozy Studio` in the OS Pictures folder (or `STUDIO_IMAGES_DIR`) as an output folder (a `libraries` row of kind `output`) and selects it as the output directory. Existing destinations are kept. Without a selected output directory, generations use `outputs/` inside the Studio data folder.
- SQLite assigns a continuous output generation number at job admission. The same owner always gets the same number, also after a restart. Studio never renames an existing file by itself: only a rename the user or an agent confirms (one image, a selection or a filter, through the File Move Log and undoable, ADR 0018) changes a file name, and ZIP exports never overwrite entries.
- The Input Store (`inputStore.ts`, [ADR 0022](adr/0022-content-addressed-input-store.md)) holds every input image in `.studio/inputs/<sha256>.<ext>`. `storeDecodedInput` in `referenceManager.ts` is its one writer, for Create handoffs, job intake, `studio_import_reference(_file)` and extension imports; it encodes by role (references WebP, masks and control guides lossless PNG, originals for Nano Banana 3 and `preservePng`). `input_blobs` indexes the files, `input_blob_aliases` maps source bytes and an encoding to the stored file, and `createJob` writes `job_inputs` and forwards moved paths in its insert transaction. Parallax and Layers send the saved source file of an unedited image.
- `.studio/references/content/` and `.studio/references/imports/` hold input files from before the Input Store. `GET /api/maintenance/inputs` counts them; `POST /api/maintenance/inputs/move` (the user's **Move N images** on the Input Store notice in Settings > Maintenance, refused while jobs run or wait) copies them into the store in chunks of 50, repoints every row that names them in one transaction per chunk, records `input_store_moves`, then removes the old files. Library URLs and job assets that name a moved file resolve to the store file.
- Moving output files leaves workflow run data in the Studio data folder. The first-enable copy described below preserves the original records.

### Extensions and style authoring

- [Analysis jobs](adr/0024-analysis-jobs.md) use a one-use grant in `analysisJobIntake.ts`. Studio owns the clients in `packages/analysis/`. Only the caller knows the task and validates its result.

- Style packs are Cozy Extensions ([ADR 0011](adr/0011-declarative-extensions-and-style-pack-sources.md)). `extensionRoutes.ts` installs and updates them from local build folders or GitHub release indexes. Style pack content stays data only.

### Create workflows

- **Discovery.** Default and Styles are core. For every named workflow the host reads installed manifests and schemas without starting a process. One enabled extension can claim a recipe ID and its view aliases. Create shows enabled choices in shared categories. MCP also lists disabled owners for inspection. A cached title can identify a missing extension, but cannot authorize a job.
- **First run.** Before database creation, `init.ts` marks a fresh installation. `workflowOffers.ts` stages compatible starters marked as defaults by the official source. It checks the archives, hashes and manifests before claiming the one-time installation and recording disabled copies. A failed download or empty compatible set leaves the offer retryable. Later starts do not reinstall removed starters.
- **Upgrade.** `removedWorkflows.ts` reads the old effective settings once, before normalization discards retired IDs. For previously optional workflows without a recorded decision, `workflowModuleUsage.ts` checks jobs, images and run folders. Explicit opt-outs win. Studio saves pending recipe IDs and records completions individually. Deferral and network failures leave pending items available. An explicit decline persists.
- **Trust.** Onboarding, upgrade and Add workflows use `WorkflowOfferDialog.tsx`. The user can deselect entries or skip. Enabling checks the exact installation against the reviewed version, archive hash and permissions. A changed copy needs a fresh review. Agents cannot install, approve or enable code. The user can turn a workflow off in Settings without deleting its images or jobs.
- **Editor.** `ExtensionWorkflowView` mounts the enabled view in Create on demand. Studio supplies the composer, scoped references and reviewed actions. `lib/workflowDraft.ts` migrates old per-mode drafts and keeps workspace references shared. Load recipe checks the owner and parameter version, warns about dropped fields and offers recovery when the owner is absent or off. It never enables code.
- **Generation.** Create calls the UI builder. Agent planning and generation call `buildSpec` in the extension process with a deadline. Studio checks the controls against the schema and the contribution against the declared task, provider features and reference rules. `extensions/host/workflowIntake.ts` checks the submitted spec again before intake persists inputs. An unclaimed named workflow returns `workflow_unavailable`.
- **Runs.** The extension coordinates the run. `extensions/host/workflowRuns.ts` asks the current owner to validate each dispatch. Intake strips any supplied ownership metadata, binds accepted jobs to the installation, recipe, workspace and run, and records them before execution. Disabled owners receive no callbacks. On restart the owner can reconcile through its scoped job list. A retry requires a current binding. A saved run ID alone confers no authority.
- **Old runs.** On first enable of the official Animation Sequence or Sprite Atlas owner, `extensions/host/workflowRunMigration.ts` backs up the originals, stages a copy with rebased paths and checks hashes, workspace and Library references. Live images in the default Library or a registered output directory remain valid across workspaces. Studio also copies verified, reserved GIFs and atlas pairs from known output folders (ADR 0019). It reports runs with missing images or unusable exports on enable. It verifies the source again before publishing the copy. Busy or unfinished work, conflicting changes or a failed verification block enablement. Originals remain available for rollback. Resolve the cause before retrying.

### Extension runtime

- The optional pack store and the open gift ([ADR 0025](adr/0025-pack-store-and-gifts.md)) live in `apps/local-server/src/store/`, with contracts in `packages/shared/src/store.ts`. `config.ts` ships without an address or a key, which turns both off. `signatures.ts` verifies the publisher, `download.ts` resumes and checks the archives, `install.ts` swaps a pack and its cards in together, and `session.ts` is the only code that holds the store's tokens.
- Code Extensions ([ADR 0016](adr/0016-code-extensions.md)) come from the separate `cozy-extensions` repository and release separately from Studio. Studio starts a dedicated Bun child on demand for server work. Once it starts, Studio proxies `/api/ext/<id>/*` to its loopback server and serves its `ctx` calls over IPC, with the permissions the user granted. The Extension API contract lives in `packages/shared/src/extensionApi/`; the host lives in `extensions/host/`. MCP tools cannot install, enable or trust a code extension. With `comfy.launch` (API 1.6.0), `extensions/host/comfyLauncher.ts` starts a detected ComfyUI install for the extension with a fixed loopback command line, keeps each process it started, and stops it when idle (no Studio job and an empty ComfyUI queue), on the user's Stop, on disable and on exit; a server whose interface the user opened does not stop as idle; per-install grants live in the trust file. Workflow ownership follows [ADR 0019](adr/0019-workflow-extensions.md). Beyond `buildSpec`, workflow extensions can use `ctx.images` (local image processing), declared runs with their participants (run services, API 1.11 to 1.14) and provider extensions. Cozy Organizer, the first code extension, owns the `organizer_*` tools. It stores plans in its own extension data folder. With `runtime` kind `files` (API 1.19.0) Studio downloads and serves a model for the extension's own view; with `library.save` (API 1.20.0) a view can offer one PNG for the Library: `extensions/host/librarySave.ts` holds the reviewed bytes, Studio's own dialog (`components/extensions/LibrarySaveDialog.tsx`) is the only grant, and the shared output finalizer adds a normal Catalog Entry whose `generation_config` records `derivedFrom` (ADR 0016, amended 2026-12-15).
- Cozy Studio is strictly catalog-agnostic: no concrete style pack IDs, editorial collections, category display names, pack icons/themes, ordering, component atlases, or private project names live in Studio. All pack presentation (`icon`, `accent`, `displayOrder`, `displayTitle`, `categoryDisplayNames`, `categoryIcons`, `presetThumbnailPrefixes`, `collectionFamilies`, `collections`), optional `files.components`, `files.wildcards` and `files.helpers`, and onboarding default selection (`default: true` in `index.json`, or `STUDIO_DEFAULT_STYLE_PACK`) travel declaratively inside extensions and are merged at runtime.
- `lib/installedStylePackRegistry.ts` holds the pure, server-safe installed pack registry separately from browser API loaders (`lib/installedStylePacks.ts`), so shared and server modules stay free of DOM imports.
- `bun run architecture:source:verify` (included in `bun run check` and `bun run validate`) enforces catalog agnosticism across source, tests, and docs.
- The Intentional style plan compiler lives in `packages/shared/src/styles/`. The UI and the MCP `studio_generate` path compile styles with the same functions and Settings.
- The authoring admin and all catalog metadata (`tools/catalog/`, `manifests/components/`) live in `cozy-styles-dev`. The admin uses `/api/style-authoring` for text proposals and `/api/extensions/install-local` for local installs. Provider credentials stay in Studio.
- Every install verifies the archive size and SHA-256 and the manifest id and version, keeps ZIP entries inside the extension folder and swaps the folder in one step through one process-wide queue. A failed install leaves the previous version in place. A file lock for each extension, in `.locks/` beside the extensions, covers the swap, an uninstall and the recovery, also between two Studio processes. The first listing after a start restores an extension whose swap was cut off, only from a single complete previous copy in the install folder; it never deletes a copy. While Studio cannot read the manifest of an installed extension, a copy stays where it is until a later listing, unless the stage of the same swap proves that the swap was cut off. An uninstall also removes the copies of that extension that earlier swaps left, by the exact folder name of the installer and the id in the manifest, also when the installed folder itself has another name; every other folder stays. While another running process may own such a copy, or while Studio cannot read the manifest of one, the uninstall answers 409 and removes nothing. A copy from before the last start of the computer has no owner.
- A local install (`/api/extensions/install-local`) also checks data-only contents, host compatibility and references. It keeps the previous version until a catalog refresh and a runtime hash readback succeed.

### Image conversion and metadata

- `imageConversion.ts` converts Catalog Entries inside registered source roots. Downloads return bytes without a Catalog Entry. Library copies use exclusive writes in the output destination and register a new Catalog Entry. Source files stay unchanged.
- The asset finalizer embeds the prompt and model in PNG, JPEG and WebP before it measures the file. `providers/jobImageMetadata.ts` uses each provider's prompt compiler and the captured settings.
- `metadataEmbedder.ts` changes container metadata without re-encoding pixels. A metadata error is logged, and the provider's image is kept.

## Readiness

Studio Readiness combines:

- local backend reachability
- Studio data folder health
- selected-provider authentication and execution readiness
- for the Codex route only: CLI availability, Runtime Doctor metadata, app-server capability and lifecycle, and Local Codex Session state

Generation readiness belongs to the selected provider. ChatGPT readiness does not depend on local Codex. Neither ChatGPT HTTP nor the Codex route needs `OPENAI_API_KEY`. Codex intake checks the same readiness before it persists jobs, so a known-bad runtime fails fast.

Runtime Doctor probes the resolved stable launcher before fallback candidates. RPC requests have deadlines, and shutdown owns the whole launcher process tree. Grok readiness is provider-scoped, not an onboarding gate. Studio never reads or stores CLI authentication material.

## Shutdown and recovery

- Shutdown stops the job worker before the managed `codex app-server`. Active jobs return to `queued`, and the next startup enqueues them again.
- User cancellation and Studio reset record different reasons. Shutdown does not cancel recoverable remote work.
- ChatGPT and Comfy submission checkpoints prevent a second submission after an uncertain acceptance.
- Finalization completes the file, Asset, Catalog Entry, metadata and event work before the worker releases its capacity.

## Provider Boundary

Generation Tasks and Generation Providers stay separate:

- Studio builds Generation Task Specs from core definitions or checked workflow contributions. Workflow provider directives (`RecipeProviderDirectives`) carry the structured workflow instructions. Older specs can replay their stored `recipeContext` through the provider compiler.
- Providers compile specs into Compiled Provider Inputs.
- Provider-specific secrets, SDKs, retries and output discovery stay behind backend adapters.
- Provider Secrets stay out of SQLite-backed Studio Settings, job metadata, logs, transcripts, screenshots and docs.
- Providers return the same local contract: job state, Local Assets, Catalog Entries, metadata, logs and diagnostics.
- Provider assets must already resolve to managed outputs, references or masks in the registered folders. Raw caller-controlled filesystem paths never cross the Provider Boundary.
- Per-provider execution defaults contain no secrets. An explicit null clears a stored override.

[ADR 0017](adr/0017-modular-providers.md) makes providers modular in three levels. Each level reaches the rest of Studio through the same provider id, manifest and executor:

- **Built-in providers.** Each one is a Provider Manifest in `packages/shared/src/providers/` and an adapter in `apps/local-server/src/providers/`. A registry on each side lists them.
- **Custom Providers.** The user saves a descriptor of a known kind in Settings, and Studio runs it with that kind's executor. Agents can list and use Custom Providers but cannot create or edit them. `packages/shared/src/customProviders.ts` holds the descriptor schema, its validator (checked on save and again on load) and the projection to a manifest with `origin: "custom"`. SQLite table `custom_generation_providers` (migration v39) stores descriptors; `providers/custom/` holds the store, the adapter built from each descriptor, the `openai-images` executor, the `comfy-workflow` executor and the connection tests. A `comfy-workflow` descriptor names a ComfyUI server and a node map (`prompt`, `negativePrompt`, `seed`, `width`, `height`, `batchSize`, `inputImage`, each a `nodeId.inputName`); its API-format workflow is a Studio-managed copy in `.studio/providers/<id>/workflow.json`, never in the descriptor, the job snapshot or an agent answer. The descriptor can also name an `outputNode` (the node whose first image the job keeps) and up to 8 `controls`, workflow inputs that Create shows for each run (ADR 0017 amendment); a job carries their values in `execution.providerOptions.workflowControls`, checked at intake. `packages/shared/src/comfyWorkflowFile.ts` reads the workflow file in the browser: an API JSON or a ComfyUI PNG (its `prompt` chunk, plus App Mode's `extra.linearData` read defensively), and blanks values that look like keys; the server blanks them again on save. Its executor sets only the mapped inputs and controls of that copy (no placeholders) and runs it through the shared `comfyExecutor`, the same submission, checkpoint, cancellation and import as the built-in `comfy` provider; a bearer key goes only to the provider's own server. Test asks `/object_info` about each node of the workflow and rejects partner nodes. The store registers custom manifests in the shared registry, and `GET /api/providers` returns them as `customProviders`, so the frontend registers them too. Intake captures the descriptor in `execution.providerOptions.custom`; the executor reads the key from the Provider Secret Store at run time. The `/api/providers/custom` routes are for the Settings UI only. **Provider Presets** (Extension API 1.4.0): an enabled code extension with `providers.presets` contributes preset files and a Model Set catalog; the extension host reads and checks them without a process (`listProviderPresets`, `packages/shared/src/extensionApi/providerPresets.ts`), the **ComfyUI models** list (`GET /api/comfy/models`) shows each one with what ComfyUI lacks for it, and adding one (`POST /api/providers/custom/presets`) saves an ordinary `comfy-workflow` provider with the graph copy, `modelFiles` (pins copied from the catalog), optional `requires` and `origin`. `providers/comfy/comfyModelCheck.ts` checks each `modelFiles` input against its own `/object_info` options for a `choice` control or `GET /models/{folder}` for other inputs, by file name ignoring subfolders, plus `requires` against `/object_info` and `/system_stats`; the executor writes each listed name into its loader input before it validates and submits, and fails with `comfy_models_missing`, `comfy_nodes_missing`, `comfy_too_old` or `comfy_not_running` without queueing. Test, the provider row, Create's generate block (`hooks/useComfyModelBlock.ts`, `GET /api/providers/custom/:id/models`) and `GET /api/comfy/status` (`studio_comfy`) read the same check; `packages/shared/src/comfyModels.ts` holds the model file types, the catalog parser and the name match.
- **Provider extensions.** A first-party code extension can contribute a provider. It reaches its vendor only through the Credential Broker, which adds the key for approved hosts and never hands it over.
- Provider Secrets that the user saves go to the Provider Secret Store (OS credential store, or a `0600` file fallback). Sign-in providers, the spend rules, job intake and finalization stay in Studio core for every level. ComfyUI support stays in core.

### Codex and ChatGPT

`packages/shared/src/codexExecutionContract.ts` is the shared execution contract for both routes, including the supported models.

- **Codex:** new jobs use app-server and `providerOptions.codex`. Historical jobs keep their captured transport and options. An explicit Standard speed on an accepted job stays Standard when the global defaults change.
- **ChatGPT:** new jobs use subscription HTTP and `providerOptions.chatgpt`, without the Codex executable. The credential store keeps its internal `codex` identifier, so existing sign-ins stay connected.
- ChatGPT image choice uses the explicit request, then `providerDefaults.chatgpt.imageModel`, then GPT Image 2.5 Flare. Static 2.6 names are requested aliases. File metadata and `studio_job` with `detail: true` keep `model` as requested or captured. File `reported_image_model` and MCP `reportedImageModel` appear only with explicit server evidence from `remoteExecution.reportedImageModel`; a generic identifier does not prove the requested variant. Regenerate restores the requested alias.
- The composer hides resolution controls because the subscription endpoint does not reliably honor the output size. Saved requests keep their captured size contract.
- The public [image generation guide](https://developers.openai.com/api/docs/guides/image-generation) defines the size limits. It does not prove subscription entitlement.
- HTTP persists a submission marker before its single POST. A lost acknowledgement, a stream that ends before `response.completed`, or a restart moves the job to review, with no second POST and no CLI fallback. Only a confirmed outcome permits a new retry: a rejection, or a completed response without an image, which fails the job with the model's reply.
- A user cancellation or Studio reset of a running HTTP job cancels it and closes the submission marker. HTTP has no remote job to cancel or read back, so review would only repeat the user's decision.
- Quality is medium; reasoning and speed are provider-managed. Requested canvas dimensions take priority over reference framing in compiled image prompts.
- An auth change never changes the transport of an accepted job. Jobs from before the captured contract need a new, reviewed request.

### Other adapters

- **Grok Imagine** uses authenticated xAI HTTP when ready. The signed-in Grok Build CLI runs only when HTTP is unavailable or the explicit fallback policy allows it. It uses a bounded headless session and an exact `image_gen` or `image_edit` allowlist.
- **Antigravity** runs one sandboxed headless CLI session allowlisted strictly to `generate_image` or `invoke_subagent` (`image-generator`). Studio stages managed references in a temporary workspace, reads zero-quota live usage/credits via `agy -p "/usage"` and `"/credits"`, and leaves CLI credentials and history untouched.
- Static GPT Image jobs with assets use multipart `/v1/images/edits`. The first base precedes references and the separate mask uses transparent pixels for editable areas. Custom Images endpoints share this encoding and enforce the saved input limit. Replicate reads the selected model input schema before sending images. Its default Schnell model accepts text only.
- The OpenAI Images adapter uses `/v1/images/generations` for direct GIF output with GPT Image 2.6 Flare or Sunburst. Intake checks the captured model and text-only task before queueing. The ChatGPT subscription route does not offer GIF generation.
- **Google Gemini API** uses Interactions for Nano Banana 3 and generateContent for the earlier image models. The NB3 route captures model and operation options before enqueueing, preserves source bytes for native masks and upscaling, and records a durable submission marker before the potentially billed generation POST. A lost acknowledgement or restart goes to Review instead of sending the POST again. All final output assets, including layered SVG companions, are imported in provider order. The finalization checkpoint records pending sources and the current output index so recovery resumes local work rather than repeating paid generation.
- **Untested:** Google, Neon AI Gateway, fal.ai, OpenAI Images, Replicate and ComfyUI follow documented API shapes but have not run against the live services. Google supports backend environment variables as well as Studio's private `0600` local credential store (`google-credentials.json`) for Gemini API keys and optional Google Cloud OAuth client config. Hosted API keys can come from the secret store or the environment. Neon resolves the branch address independently, validates the origin before each request and refuses redirects. Its adapter shares the Gemini request builder with Google and streams OpenAI Responses. Extensions use the host analysis grant for Neon chat and vision.
- The manifest's `tested` field drives the Untested label through `isUntestedGenerationProvider` in `packages/shared/src/providers/registry.ts`.

`providers/providerInputUploads.ts` coordinates reuse of the same image across jobs for custom ComfyUI workflows, fal.ai and Gemini Files. Each adapter verifies the remote copy before use. The index lives in memory for the server process and uses opaque keys scoped to the provider, endpoint and credentials. Antigravity stages independent copies with copy-on-write cloning where available ([ADR 0022 D12](adr/0022-content-addressed-input-store.md)).

The built-in ComfyUI provider uses one configured API workflow template. Starting a detected installation requires an enabled launcher extension and the user's grant (ADR 0016). The extension can offer Start and Stop in its Settings panel. Studio's status bar shows ComfyUI's state with Start, Stop and Open interface (`comfyServerState.ts`, `components/comfy/`). The same read names the providers whose ComfyUI is off or lacks something (`withComfyServerState`), so every surface shows one state. The interface is ComfyUI's own page in a sandboxed frame, only for a loopback server Studio found, under the host name of the Studio page. ComfyUI support stays in core (ADR 0017): `providers/comfy/` holds the executor, install and port detection, the connection settings and the PNG metadata parser. External Output Sources reach the detection and the parser through two seams in `outputSourceAdapters.ts`, an output folder detector and an image metadata reader.

- Studio checks the template against the runtime's node definitions and rejects partner nodes (`api_node`).
- It stores a runtime fingerprint and the client prompt ID before it submits once.
- A cancellation must be confirmed for the stored remote ID. An unconfirmed one stays `needs_review`.
- Resume reads the original remote execution and never sends it to a different runtime.

## Demand-mounted surfaces

Heavy or optional UI mounts only when it is visible or the user asks for it.

- Workflow pages are route-lazy. Style catalog search, Style Pack data, YAML parsing, ZIP export and Three.js load on demand.
- Settings, diagnostics and provider internals open from explicit surfaces.
- `bun run lint` (the `no-restricted-imports` overrides in `vite.config.ts`) and `ui:chunks:verify` guard against eager imports.

## Checks and automation

`bun run validate` checks the architecture: `vp check` runs the import rules in `vite.config.ts`, and `architecture:source:verify` runs the source text rules. The full Vitest suite includes the isolation tests; `bun run isolation:verify` runs only those for a focused local check.

Scripts and the Codex SDK are automation surfaces for audits, migrations, tests and maintenance, not the product runtime. [Tooling](TOOLING.md) and `package.json` list them.

## Storage maintenance

Settings → Maintenance opens storage controls backed by `/api/maintenance`: storage audit, inline-payload compaction, thumbnail backfill, tooling-log pruning, duplicate review and the Input Store move.

The read-only audit worker counts extra live Catalog Entries with the same known SHA-256 within each workspace. It also checks indexed Input Store files older than 30 days against server references (ADR 0022 D13). Create registers attachment identities from all IndexedDB draft scopes through the browser-only `POST /api/references/drafts`. SQLite keeps the current and pending reservations by profile and tab in `draft_inputs`. The report excludes both sets and exposes aggregate counts and bytes. Offline browser drafts can retain attachment paths, so neither the UI nor agents can prune these files.

Studio computes `catalog_images.dhash` (256 bits) when saving a new Catalog Entry. It decodes the stored image outside the write transaction. A failed decode leaves the value NULL for the next review. Older entries fill lazily. `POST /api/maintenance/catalog/duplicates` hashes bounded batches of live images in one workspace, then groups images within 16 bits of each group's keeper. Favorites, manual organization and age determine keeper priority. Similar-only scans also use Content Identity to leave out exact copies. An exact group with distinct portable image metadata, titles or collections gets a `metadataDiffers` flag without exposing the underlying data. The UI leaves those variants, all keepers and favorites unselected across groups. Users can change the selection and confirm a move to the Trash as long as each group retains an image.

`catalog_images.content_sha256` is the exact Content Identity of each Catalog Entry (ADR 0022 D10), written at registration and indexed with the workspace. The same duplicate scan fills it for up to 50 older entries of the workspace per call, and each import and restore first streams older candidates of the same recorded size in batches of 32. The batch size never limits which candidates can match. File reads finish before the final lookup and any write transaction. External Output Source and reference imports skip and link bytes the workspace already holds, restore an archived copy, and note a copy in another workspace; Trash restore leaves an image archived when the workspace holds its bytes. For External Output Source imports and Trash restores these are the defaults of the Settings `duplicateImports` policy (copy anyway, leave out a copy held elsewhere, copy instead of restore). The duplicate scan returns exact groups from `content_sha256` at every step and look-alike groups once both hashes are complete; look-alike groups leave out the copies already in an exact group.

`catalog_images.palette`, `color_mask` and `color_sort` are a lazy Image Palette cache, filled on this computer with no model: up to six OKLab k-means colors from a 64-pixel thumbnail, each with a named color. NULL means not read and `''` means unreadable. A `GET /api/catalog` query with a `color` filter, `sort=color` or a smart collection rule with `color` starts one bounded reading run per workspace and returns `colorPending`; each batch publishes `catalog.batch_changed`, so open Library views reload. Unread images match no color and sort last.

Compaction and backfill stay plans until a write request carries its confirm token. The browser cannot run shell commands. The `storage:*` scripts are the automation equivalent.

## Open-source goals

- Keep setup local-first, with independent ChatGPT HTTP and Codex app-server readiness.
- Keep user assets and runtime state outside the repository.
- Keep provider secrets out of catalog metadata, logs, transcripts, screenshots and docs.
- Prefer deep seams with small interfaces over shallow pass-through modules.
- Make diagnostics actionable for first-time users.
