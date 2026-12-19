# ADR 0023: 3D model attachments

## Status

Accepted (2026-12-19). The owner approved the five product choices below on the same day. Touches [ADR 0015](0015-cozy-recipe-image-metadata.md) (embedded recipe), [ADR 0016](0016-code-extensions.md) (Extension API), [ADR 0017](0017-modular-providers.md) (provider extensions), [ADR 0019](0019-workflow-extensions.md) (workflow extensions) and [ADR 0022](0022-content-addressed-input-store.md) (Content Identity).

Implemented in Studio through Extension API 1.28.0. The diagnostic provider and synthetic extension fixtures exercise this path. Production 3D providers and the ComfyUI amendment remain separate work.

## Context

Image-to-3D models (TRELLIS, TRELLIS.2 and hosted services) take one picture and return a textured mesh, usually as a GLB file. Studio can only keep images today:

- A Catalog Entry is one image record. `catalog_images` has one `file_path`, a required `mime_type`, and no table holds a second file per entry. The thumbnail is the only extra file, and it is a cache.
- A provider returns `TurnResult.assets`, a list of image files. The finalizer turns each one into a Catalog Entry (`workerAssetFinalizer.ts`). An extension provider returns exactly one PNG, JPEG or WebP (`ExtensionProviderDefinition.execute`).
- The task kinds are all image tasks (`image_generate`, `image_edit`, `style_preset_card`, `sprite_sheet`, `texture_generate`), and every spec needs a prompt.
- Every operation that moves or renames an entry's file goes through `moveCatalogImageFile` and the File Move Log (ADR 0018). Trash, restore, purge, Library Archive export and import, and the Studio Data Folder move each have their own code. None of them knows a second file.

The owner chose to make Studio able to keep a 3D model before any TRELLIS test. A native 3D catalog (models without a picture, 3D search, versions) can wait.

## Decision

### Owner decisions (2026-12-19)

1. **The GLB lives in the Model Store** in the Studio Data Folder, and users get it with **Export model** (D3, D5). It is not written beside the picture in the Output Folder.
2. **A model that fails the check** leaves the preview saved without a model, with a warning on the job (D2). The job does not fail.
3. **Size limit:** 256 MiB per model (D3).
4. **Compressed meshes** (Draco, meshopt, Basis) are refused for now; Studio ships no decoders (D3).
5. **No core Create or Library action starts a 3D job.** The TRELLIS workflow extension brings that entry point (D5, D7).

### D1. One task and one capability

- **Task `model_generate`.** A new Generation Task kind: "make a 3D model from one image". It is provider-independent; TRELLIS, a hosted service and `dry_run` all run it. In this ADR it takes exactly one asset of role `input` and no other image. A later text-to-3D route can use the same task with no input.
- **The prompt is optional for this task.** `validateGenerationTaskSpec` accepts an empty prompt when the task is `model_generate`. The entry's prompt is then empty, and the card shows its title or the source image's title. Every other task keeps the required prompt.
- **Output contract.** `GenerationOutputContract` gains `model?: { format: 'glb' }`. `createGenerationTaskSpec` sets it for `model_generate`, and only for that task. The image fields keep describing the preview picture.
- **Quality preset.** No new preset. `model_generate` resolves to `product_or_ui_asset`, which asks for a centered object on a clean background. 3D providers that take no prompt ignore it.
- **Capability.** `PROVIDER_FEATURES` gains `model_output`: the provider returns a preview picture plus a GLB. Workflows ask for it with `requires.features: ['model_output']`, so the existing provider filter (`providerMeetsRequirements`) hides providers that cannot run it. Intake also refuses a `model_generate` spec for a provider without `model_output`: 400 `provider_task_unsupported`, no job.
- `dry_run` declares `model_output`. Every other built-in provider does not.

### D2. The provider result

A model always arrives with a preview picture. A result with a model and no preview is refused; Studio does not render previews on the server.

- **Built-in adapters.** `TurnResult` gains `models?: { sourcePath: string; previewIndex: number }[]`. Each model names the index in `assets` of its preview picture. One preview has at most one model. A `model_generate` job whose result has no model fails as `model_missing`.
- **Extension providers (Extension API 1.28.0).** `execute` may return `{ image: Uint8Array; model?: { format: 'glb'; bytes: Uint8Array } }` as well as the plain `Uint8Array`. A model is accepted only when the provider's descriptor lists `model_output` in `facts.features` and the job's task is `model_generate`. The host checks the GLB (D3) before it writes anything. Studio still fetches nothing for the extension; downloads go through the Credential Broker as before.
- **Finalization.** The finalizer stores the preview exactly as today. Before `catalog_recorded` it checks the model and copies it into the Model Store (D3), and the checkpoint records `{ models: [{ sourcePath, previewIndex }], modelSha256 }`, so a restart resumes without a second provider request. `registerCatalogImage` writes the Catalog Entry and its Model Attachment row in one transaction.
- **A model that fails the check.** Studio keeps the preview, saves the entry without a model, records `asset.model.rejected` with the reason, and completes the job with that warning. The provider already ran, so the picture is not thrown away. The rejected file is deleted.

### D3. The Model Attachment

A **Model Attachment** is one 3D model file that belongs to one Catalog Entry, its preview.

- **Where the file lives.** In the **Model Store**: `.studio/models/<sha256>.glb` in the Studio Data Folder, named by the SHA-256 of its bytes, written once (temporary file, fsync, rename) and never rewritten, as in the Input Store. The Model Store is a managed folder, not an Output Folder. The preview picture stays where it is today.
- **Why not beside the picture.** A file next to the preview in the Output Folder would have to follow every move, rename, collection folder change, workspace folder rename, Trash and restore. That means a second file per File Move Log row, a new recovery check and new `PATH_COLUMNS` for the Data Folder move. A store file named by its content never moves. The cost: users do not see the GLB in their Pictures folder; they get it with **Export model** (D5).
- **Index.** Migration 49 adds:

  ```sql
  catalog_attachments(
    catalog_id        TEXT NOT NULL REFERENCES catalog_images(id) ON DELETE CASCADE,
    kind              TEXT NOT NULL CHECK (kind = 'model'),
    format            TEXT NOT NULL CHECK (format = 'glb'),
    sha256            TEXT NOT NULL,
    size_bytes        INTEGER NOT NULL,
    stats_json        TEXT NOT NULL,     -- meshes, triangles, materials, textures, bounds
    source_catalog_id TEXT,              -- the input image the model was made from
    job_id            TEXT,
    recipe_id         TEXT,
    created_at        TEXT NOT NULL,
    PRIMARY KEY (catalog_id, kind)
  )
  ```

  with an index on `sha256`. The row stores no path: the path follows from the hash and the current Studio Data Folder, so moving the Data Folder needs no rewrite. `kind` leaves room for other attachment kinds later; only `model` exists now.

- **The check** (`glbCheck.ts`, server only, no dependency). It reads the file once and refuses with a named reason:
  - not a GLB: magic `glTF`, version 2, the header length equals the file size, chunk 0 is JSON, an optional chunk 1 is BIN, and the JSON says `asset.version` `"2.0"`;
  - not self-contained: any `buffers[].uri` or `images[].uri` (external files and `data:` URIs alike). Buffer 0 must be the BIN chunk and images must use `bufferView`;
  - out of bounds: a `bufferView` outside its buffer, or a buffer longer than the BIN chunk;
  - needs a decoder Studio does not ship: an `extensionsRequired` entry outside the allowlist (`KHR_mesh_quantization`, `KHR_texture_transform`, `KHR_materials_*`, `KHR_texture_webp`, `EXT_texture_webp`). Draco, meshopt and Basis are refused in this ADR;
  - too large: over 256 MiB, a JSON chunk over 32 MiB, or more than 4096 meshes, materials or images.

  It does not check geometry. The browser viewer decodes the file and shows its own error when the mesh cannot be drawn.

- **Embedded recipe.** The preview's Cozy Recipe (ADR 0015) gains an optional `modelFile: { format: 'glb', sha256 }` (`model` already names the image model), so an exported preview says it had a model. Readers that do not know the field ignore it. The GLB bytes are kept exactly as the provider made them; Studio does not write metadata into them.

### D4. Every Library path

| Path                                                                   | What happens to the model                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move to another workspace, collection folders, workspace folder rename | Nothing. The row is keyed by the entry id and the file never moves.                                                                                                                                                                                                               |
| Rename                                                                 | Nothing on disk. Export uses the entry's title (D5).                                                                                                                                                                                                                              |
| Trash and restore                                                      | The preview moves as today. The model row and file stay, so restore brings the model back with the entry.                                                                                                                                                                         |
| Purge and empty Trash                                                  | The row goes with the entry (`ON DELETE CASCADE`). After the commit, Studio deletes the store file when no other row names its hash.                                                                                                                                              |
| Workspace delete                                                       | Its images go to the Trash, as above.                                                                                                                                                                                                                                             |
| Duplicates                                                             | Content Identity stays the preview's bytes. Two entries with the same preview but different or missing models are not the same: Duplicate Review marks the group `metadataDiffers`, a Trash restore is not held back, and an import does not link to the entry without the model. |
| Library Archive export                                                 | An archive with at least one model is version 4: `models/<sha256>.glb` entries and `model: {sha256, sizeBytes, format}` on the image in `manifest.json`. An archive with no model stays version 3, so older Studios still read it.                                                |
| Library Archive import                                                 | Version 3 imports as today. Version 4 checks each model with the same check and the archive limits, stores it in the Model Store and writes the attachment row in the entry's transaction. Two images merge only when their models match too.                                     |
| Studio Data Folder move                                                | Nothing to rewrite: `.studio/models/` moves with the folder and rows hold no path.                                                                                                                                                                                                |
| Storage audit and `studio_library_health`                              | Count and size of the Model Store, and store files that no row names (reported, never deleted).                                                                                                                                                                                   |
| Thumbnails                                                             | The preview's thumbnail, as today. No server rendering of the model.                                                                                                                                                                                                              |

External Output Source imports, `ctx.outputs.capture` and `library.saveResult` stay image-only.

### D5. Interface

- **Tile badge.** A card with a model shows a small cube badge with a tooltip, "Has a 3D model". The Library filter gains **Has 3D model**.
- **Viewer.** The image detail gets a **Picture | 3D** switch on its stage when the entry has a model. The 3D view is a lazy chunk built on `three` (already a Studio dependency at 0.187, MIT, released monthly): `GLTFLoader`, `OrbitControls` and a neutral studio light. Drag to turn, wheel to zoom, a reset button, and slow turning that is off under reduced motion. It reads the file from `GET /api/catalog/:id/model`. States: loading with bytes, ready, failed (reason, Retry, and Export still offered), and no WebGL (the preview stays with Export). The background follows the theme. `three` must not enter the main bundle (`ui:chunks:verify`, lint rules).
  - Not chosen: `@google/model-viewer`. It is maintained, but it brings a second copy of `three` and a web component that is harder to fit to customUI.
- **Details panel.** A **3D model** group with aligned rows: Format, Size, Triangles, Textures, Made from (a link to the source image, like `DerivedFromLink`), and **Export model** as a secondary button.
- **Export model.** `GET /api/catalog/:id/model?download=1` returns the bytes as `model/gltf-binary` with `nosniff` and a file name from the title, else the preview's file stem, plus `.glb`. The card menu has the same action. Exporting many models at once waits for a later change; the Library Archive carries them.
- **Create.** Studio adds no Create workflow for 3D. A workflow extension (D7) supplies it; its results show the badge and open the same detail.

### D6. Agents

- `studio_catalog` rows add `hasModel: true` when the entry has a model, and the tool takes a `has_model` filter.
- `studio_image {imageId}` returns `model: {format, sizeBytes, sha256, filePath, stats, sourceCatalogId, jobId, recipeId}` or null. `filePath` is the Model Store file, read-only, like an image's `filePath`. This is how an agent opens or exports a model: no MCP tool writes the model to another path.
- `studio_job` with `detail: true` names the model of each output and `modelRejected` with its reason.
- `studio_generate` and `studio_plan_generation` accept `task: "model_generate"` with exactly one `referenceIds` entry and an optional prompt. The provider must have `model_output`. Plan before you spend still applies.
- `studio_providers` lists `model_output` in each provider's features. `studio_library_health` adds the Model Store counts.
- WebMCP: the page's `studio_catalog` and `studio_image` tools return the same fields. Export model is a download in the page and gets no page tool; agents use `filePath`.
- `docs/agents/mcp.md`, `skills/cozy-studio-mcp/references/` (Library reading and generation) and `docs/agents/agent-surface.json` change in the same slice as the routes.

### D7. Workflow extensions and the Extension API (1.28.0)

What a workflow extension (ADR 0019) needs to return a model, and nothing more:

- `tasks.supported` may list `model_generate`, and `buildSpec` may return it. Intake checks it like any other task.
- `requires.features: ['model_output']` makes Create offer only providers that return models.
- An empty prompt is valid from `buildSpec` for `model_generate`.
- `host.catalog.detail(id)` returns `model: {format, sizeBytes, stats} | null`, so a view can tell which results have a model. The viewer stays a Studio surface; a host viewer component waits until a workflow needs one inside its own view (ADR 0019 D-c rule).
- Extension provider results as in D2.
- Not added: `ctx.outputs.capture`, `library.saveResult` and `ctx.images` stay image-only. No extension writes to the Model Store.

The ComfyUI route that a TRELLIS pilot needs (a custom provider that maps a second output node to a GLB, and image-only graphs without a prompt) is an ADR 0017 amendment for later work. It reuses D1 to D3 unchanged.

## Platforms

The GLB check is plain TypeScript. The viewer uses WebGL through `three` in the browser. Store paths are built with `node:path`; archive entries use forward slashes.

## Consequences

- `CONTEXT.md` gains **Model Attachment** and **Model Store**. **Catalog Entry** stays one image record that may own one Model Attachment. "attachment" in **Local Asset** and **Inputs** keeps its _Avoid_ meaning for images.
- `docs/ARCHITECTURE.md` notes the Model Store, the finalizer step and the archive version 4.
- ADR 0015 notes the optional `modelFile` field. ADR 0016 and ADR 0019 note Extension API 1.28.0.
- The Library Archive gets a version 4 that older Studios refuse; Studio writes it only when a model is in it.
- The Model Store can grow; it is counted in the storage audit, and purge is its only delete.
- Users find the GLB through Export model, not in their Pictures folder.

## Alternatives considered

- **The GLB beside the preview in the Output Folder.** Visible in the file manager, but every move path, the File Move Log, its recovery and the Data Folder move would need a second file. Rejected for the cost and the risk to Library data.
- **A Catalog Entry per model.** A model as its own entry would break "one image record" for every Library view, filter, thumbnail and agent answer. That is the native 3D catalog, which waits.
- **The Khronos glTF validator.** Thorough, but a large compiled package for a check that only has to prove a file is a self-contained GLB that fits. The structural check above is enough; the viewer reports decode errors.
