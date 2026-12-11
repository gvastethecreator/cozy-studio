# ADR 0022: Content-addressed Input Store

## Status

Accepted (2026-12-11). Slice 1 has shipped: the store folder and index, one write path for Create, job intake, MCP imports and the Prompt Wizard, encoding by role, job links, Parallax and Layers sending saved files, and the user's move of older input files. Slice 3 has shipped: an exact content identity for Catalog Entries with checks at every import path and at Trash restore (D10). Slice 4 has shipped: exact groups in Duplicate Review and the duplicate import policy setting (D11). Later slices add a provider upload cache and a user-run prune of unused store files.

## Context

Every workflow and provider reads input images: Create references, image-editor masks, workflow guides, MCP and Prompt Wizard imports, Library images picked as a source. Before this ADR they landed in two stores with two encoders: Create references in `.studio/references/content/` (WebP quality 82 of a browser-made WebP), MCP and Prompt Wizard imports in `.studio/references/imports/` (WebP quality 90 of the original). The same image through Create and through an agent became two files and two Input entries. Masks were stored as lossy WebP, which blurs their edges. Parallax and Layers re-encoded a Library image to a new PNG on every call. Nothing recorded which job read which file, so nothing could tell an unused file from a needed one.

Studio needs its own input folder whether or not ComfyUI or any other provider is installed.

## Decision

- **D1. One store.** Input images live in `.studio/inputs/<sha256>.<ext>` in the Studio Data Folder, named by the SHA-256 of the stored bytes. A file is written once (temporary file, fsync, rename) and never rewritten. The store is a managed asset root and a public Library root.
- **D2. One write path.** `storeDecodedInput` in `referenceManager.ts` is the only writer. Create handoffs, job intake (`processReferences`), `studio_import_reference(_file)` and Prompt Wizard uploads call it. Create sends the original file bytes; its browser WebP is only the fallback when the handoff fails.
- **D3. Encoding by role.** References and inputs: WebP, fit inside 2048 × 2048, orientation applied, quality 82 and lower steps until the file is at most 4 MiB (`reference-webp-v1`). Masks and control guides: lossless PNG at full size (`lossless-png-v1`). The original bytes when the provider needs them (Nano Banana 3 references, `preservePng`). The same image through any caller with the same role gives the same file.
- **D4. Index.** `input_blobs` (sha256, type, size, dimensions, created and last used) indexes the files. `input_blob_aliases(source_sha256, encoding)` names the stored file the source bytes became, so a repeat skips the encoder, also after an encoder upgrade changes the output bytes. The encoding name changes when the encoder does.
- **D5. Job links.** `job_inputs(job_id, position, role, sha256)` links each Persistent Job to the store files its assets read, written in the job insert transaction. A later prune reads it.
- **D6. Shared files.** An Input entry whose file is in the store (or the old Create reference folder) is archived, restored and purged without moving or deleting the file. A workspace keeps one Input entry per store file; an import of an image the workspace already has returns that entry.
- **D7. Saved files instead of copies.** Parallax and Layers send the Catalog Entry or store file of an unedited source; only edited pixels (painted holes, masks, highlights) travel as new images. A call with a mask sends the working-size pixels so the mask matches.
- **D8. Older files move only when the user asks.** Files in `.studio/references/content/` and `.studio/references/imports/` keep working where they are. Settings > Maintenance > Input Store recommends **Move inputs into the Input Store**, and only the user starts it (Library data rule). For each chunk of 50 files: copy each file into the store and verify it, then one transaction records the move in `input_store_moves`, indexes the file and repoints every row that names it (Catalog Entry path and URL, generation config, job spec, prompts and execution, job attempts), then the old file goes. A crash at any step leaves every row naming a file that exists, and running the move again finishes the work; a run with nothing left changes nothing. The move waits while a job runs or is queued.
- **D9. Old links keep working.** A Library URL or job asset that names a moved file opens its store file through `input_store_moves`. Job inserts forward such paths inside their transaction, so a job sent during a move reads the store file.
- **D10. Content Identity per workspace.** `catalog_images.content_sha256` is the SHA-256 of an entry's file (NULL not hashed yet, `''` unreadable), indexed with the workspace (migration 43). Every registration writes it: job finalization, External Output Source import, Library Archive import, MCP reference import, Create reference input and conversion; a metadata embed rehashes the file. Older rows fill lazily: each duplicate scan hashes up to 50 more of its workspace, and every check first hashes older rows of the same byte size, so Studio never hashes the whole Library at once. The checks run in one workspace (ADR 0006, ADR 0012). The same bytes as a live entry of the workspace are not filed again: the import is skipped and linked to that entry (`duplicateOf`, reason `already_in_library`). The same bytes as an archived entry of the workspace bring that entry back from the Trash. The same bytes in another workspace get their own entry, and the result names the other one. A Trash restore leaves an image in the Trash when its bytes are already a live entry of the workspace; Undo of a move to the Trash restores it anyway (`keepDuplicates`). Output imports compare with outputs only, so a reference never stands in for an output; reference imports compare with every entry, by the sent bytes and by the stored file.
- **D11. Duplicate import policy and exact review groups.** The D10 outcomes are the defaults of the Settings `duplicateImports` policy: `sameWorkspace` link or import, `otherWorkspace` import or skip, `trash` restore or import. The policy covers External Output Source imports, and `sameWorkspace: import` also lets a Trash restore go ahead. Reference imports keep linking, because the Input Store already keeps one file per stored byte string and a workspace needs one Input entry. A Library Archive import rebuilds a whole workspace, so it keeps every image and only folds repeats inside the archive. There is no ask-each-time choice: imports run in batches and from agents. Duplicate Review shows exact groups (same `content_sha256`, live, one workspace) before the look-alike dHash groups, and leaves the exact copies out of those; it keeps the keeper rule and the review-then-Trash action.

### Agent surface

`studio_library_health` returns `inputStore: {store, legacy, moveRecommended}`. The move is a user action (`docs/agents/agent-surface.json`); no MCP or WebMCP tool moves Library files. `studio_import_from_source`, `studio_import_reference(_file)` and `studio_restore_images` report `duplicateOf`; `studio_find_duplicates` fills Content Identity and returns `contentPending`.

## Consequences

- One file per image and role, whichever caller stored it; masks keep exact edges.
- MCP imports now use the Create encoder (quality 82 instead of 90, lossy for small or transparent images). Their receipts keep `sha256` of the source and `storedSha256` of the stored file, so callers see no shape change.
- The store grows until the prune slice lands; nothing deletes store files yet.
- Content Identity is exact: a Studio output whose metadata was embedded at finalization has other bytes than the file the provider wrote, so importing that provider file again (for example from a ComfyUI output folder) is not caught. Near duplicates stay with the dHash scan.
- A database restored from before the move names the old paths, and `input_store_moves` serves their files.

## Alternatives considered

- **Keep `.studio/references/content` as the store.** It already held Create references, but the folder name says references while masks, guides and sources live there too, and a new folder lets the move be explicit and checkable.
- **Leave old files in place for good.** Old files would keep two encodings and two places forever, and a prune could not rely on one folder.
- **Hard-link old files into the store.** Fails across volumes and leaves two names for one file to explain.
