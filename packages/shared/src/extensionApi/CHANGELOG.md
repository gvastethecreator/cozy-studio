# Extension API changelog

The version is `STUDIO_EXTENSION_API_VERSION` in `manifest.ts`. A minor version only adds; a major version may remove ([ADR 0016](../../../../docs/adr/0016-code-extensions.md)).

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
