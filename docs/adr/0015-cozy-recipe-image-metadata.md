# ADR 0015: Versioned `cozy` recipe embedded in generated images

## Status

Accepted (2026-12-09). Amended by [ADR 0019](0019-workflow-extensions.md) → D-e: Studio writes `version: 2`.

[ADR 0023](0023-3d-model-attachments.md) amendment (2026-12-19). The optional `modelFile: { format: 'glb', sha256 }` in a version 2 preview recipe identifies its Model Attachment. The existing `model` field still identifies the generation model. The GLB itself stays unchanged.

**Version 2.** `CozyRecipeV2` is v1 plus three fields, each null when unused: `workflow` (`extensionId`, `version`, `paramsVersion` of the workflow extension that made the image), `resolvedPrompt` (the text after wildcards and before styles; `prompt` keeps the template) and `wildcards` (`seed`, `mode`: `perImage`, `perBatch` or `everyCombination`, `index`, and `picks` of `token`, `list`, `sourceVersion`, `listHash`, `value`). Studio writes v2 for new images only and never rewrites old files. Readers take v1 and v2 and return v2; a v1 record reads with the three fields null. [ADR 0021](0021-wildcards-and-helpers.md) fills `resolvedPrompt` and `wildcards` and adds an optional `depth` to each pick (0 for a token written in the prompt, read as 0 when absent); the version stays 2.

## Context

Studio embedded a small flat record (`codex_imagegen_params`: prompt, model, ratio, size, recipe id, batch id) in each generated PNG, JPEG and WebP. It could not restore a setup: it had no style, no workflow controls, no references and no workspace filing, and `studioVersion` was always `0.0.0`. Other tools could not show the prompt, because they read the A1111 `parameters` text instead. ComfyUI embeds its whole graph, so dropping one of its images restores the workflow. Cozy should do the same, without leaking private data from the user's machine.

## Decision

### Format

- One JSON object, `CozyRecipeV1` in `packages/shared/src/cozyRecipe.ts`, with `format: "cozy"` and `version: 1`. A reader rejects an unknown `format` and any `version` it does not know, and never guesses.
- Fields:
  - `provider`, `model` and `reportedImageModel` (the image model the provider reported).
  - `prompt` (the user's own prompt, the one Create restores), `providerPrompt` (the compiled text sent to the provider, which other tools show) and `negativePrompt`.
  - `recipeId` and `controls` (the workflow control values).
  - `styles`: one entry per style layer, with `presetId`, `packId`, `packVersion`, `presetName`, `strength`, `enabled`, `avoidRulesMode` and `fieldControls`.
  - `aspectRatio`, `imageSize` and `background`.
  - `references`: `role`, `sha256` and `bytes` of each reference image. They are content hashes only, never paths, names, URLs or bytes.
  - `seed` and `settings` (execution model, reasoning effort and speed), when they exist.
  - `workspace` (its name), `tags` and `collections`, as filed at generation time.
  - `batchId`, `generatedAt` and `studioVersion` (the real version from the root `package.json`).
  - `libraryId` and `catalogId`: opaque local ids that the Library embed action keeps. They are random ids, not paths.
- `controls` and `settings` pass the same filter as the Library Archive (`portableParameter`): it drops keys that name a path, URL, secret, token, password, credential, API key or job id, and values that look like a local path, `file:` or `data:` URL. It also drops the style draft keys (`selectedStyleDraft`, `selectedStyles`), because they copy style-pack content; `styles` keeps only the ids and the user's choices.
- The record never holds secrets, account emails, tokens or absolute local paths.

### Where it is written

- PNG: an uncompressed iTXt chunk with keyword `cozy` holds the JSON, and an iTXt chunk with keyword `parameters` holds A1111-style text (prompt, `Negative prompt:` line and a `Model:, Size:, Seed:, Workflow:, Style:, Cozy Studio:` line). Both go before the first IDAT chunk.
- JPEG and WebP: XMP property `cozy:recipe` (namespace `http://ns.cozy.studio/recipe/1/`) holds the escaped JSON, and EXIF `UserComment` (`UNICODE` designator, UTF-16BE in a big-endian TIFF) holds the same A1111 text. A provider's own EXIF is never replaced; the A1111 EXIF is then skipped. Foreign XMP descriptions are kept.
- A JPEG APP1 segment holds at most 64 KiB. When the record does not fit, the writer drops `controls`, then `providerPrompt`, and reports the embed as failed only if the smallest record still does not fit.
- New writes no longer write the legacy `codex_imagegen_params` chunk, the `codex:` XMP properties or the legacy EXIF JSON. A rewrite removes the copies Studio wrote earlier, so one file holds one recipe.

### Reading

- One reader (`extractMetadata` / `extractImageMetadata`) parses, in this order: `cozy` v1, the legacy `codex_imagegen_params` record (PNG text, `codex:` XMP or EXIF JSON), A1111 `parameters` (PNG text or EXIF `UserComment`), and ComfyUI's `prompt` graph.
- It returns one normalized shape (`ImageRecipeMetadata`) with a `source` field (`cozy`, `codex_legacy`, `a1111` or `comfyui`). It never migrates or rewrites a file.
- It keeps the existing guards: compressed text expands to at most 16 MiB (4 MiB for a ComfyUI graph), truncated chunks stop the scan, and a malformed record reads as no record.

### Load from image

- `POST /api/catalog/recipe/inspect` reads a dropped image's bytes (at most 64 MiB), and `GET /api/catalog/:id/recipe` reads a Library entry's file. Both return the normalized recipe and, for each reference hash, the matching live Catalog Entry or `null`. A match needs the same byte length and the same SHA-256; the current workspace wins a tie. The routes only read.
- Create applies the recipe through the existing restore path (`handleLoadRecipe`): workflow, style, controls, prompt, negative prompt, ratio and size. It keeps the current provider and model. A missing workflow, style pack or preset, and each unmatched reference, are named in a warning; the rest is restored.
- Dropping a file that has a recipe into Create loads its setup instead of adding it as a reference. A file without a recipe is still added as a reference, and the reference picker always adds references. A Library card drag still adds a reference.
- Load never generates or spends anything.

### Privacy

- The image menu has **Download without generation metadata**, served by `GET /api/catalog/:id/original?stripMetadata=true`. It removes the `cozy`, `parameters`, legacy and ComfyUI text chunks, Studio's own XMP properties and Studio's EXIF `UserComment` packet, and keeps pixels, color profiles and foreign metadata.
- Format conversion keeps its existing **Keep generation metadata** switch. Off, the copy carries no generation metadata.
- A Library Archive is a full backup and keeps image metadata; its manifest already carries the generation settings.

## Consequences

- Older Studio builds read only the legacy key, so they show no metadata for images written under this ADR. This build still reads all images written before it.
- Every generated image now carries the user's prompt, workspace name, tags and collection names. **Download without generation metadata** keeps third-party metadata, including EXIF. To remove that as well, use conversion with metadata off.
- Reference restore depends on the referenced image still being in the Library with identical bytes. A re-encoded or deleted reference is listed as missing.
- A future field change bumps `version`. Readers keep parsing every earlier version.
