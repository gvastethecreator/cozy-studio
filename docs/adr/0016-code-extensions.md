# ADR 0016: Code extensions

## Status

Accepted (2026-12-10). Amends [ADR 0011](0011-declarative-extensions-and-style-pack-sources.md) and [ADR 0007](0007-single-package-until-real-packages.md). Amended by [ADR 0019](0019-workflow-extensions.md): every named Create workflow becomes a code extension, which replaces the built-in modules rule in Three kinds of features. Amended 2026-12-11: provider presets and manifest-only code extensions, Extension API 1.4.0 (see [Amendment: provider presets](#amendment-provider-presets-extension-api-140)).

## Context

ADR 0011 says a Cozy Extension holds data only, and that every optional workflow is a built-in Workflow Module that ships inside Studio. Two things now push against that rule:

- **Cozy Organizer lives in the wrong place.** It proposes tags and collections for Library images. Today it is code inside the Prompt Wizard package: its plans are rows of the Wizard library (`organizer_plans`), its agent run uses the Wizard's analysis slot and settings, and its `organizer_*` MCP tools exist only while Prompt Wizard is on. A user who wants the Organizer must turn on an unrelated module.
- **The Organizer needs a local model.** A light vision model must add tags to images on the user's machine. That needs an isolated model engine, pinned model files and an explicit download step. This is heavy, optional code that most users never run. It should not ship inside Studio or load into the Studio process.

Studio will allow extensions that run code, kept in a separate repository, `cozy-extensions`, checked out next to `cozy-studio`.

Studio runs on Windows, macOS and Linux. Every rule below must hold on all three.

Prompt Wizard already shows most of the shape: it loads lazily through one server door (`createPromptWizardServer`) and one UI door (`components/prompt-wizard/module.ts`), Studio injects the services it may use (catalog reads, logging), it imports nothing from `apps/`, and its routes and tools close when it is off. This ADR turns that shape into a public, versioned contract, and moves the code out of the Studio bundle.

VS Code, Obsidian, ComfyUI, Raycast, Figma and Grafana informed the choices below: most run extension code with full user trust, Grafana isolates backend plugins in subprocesses, and compatibility is a semver range against a host API.

## Decision

### Three kinds of features

| Kind                | What it is                                                                                        | Where it lives                   | Runs code                  |
| ------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------- |
| **Built-in module** | A Workflow Module. Studio code that ships and is versioned with the app.                          | `cozy-studio`                    | Yes, in the Studio process |
| **Data extension**  | A Cozy Extension of kind `style-pack`. Data files and images.                                     | `cozy-styles-dev`, `cozy-styles` | Never                      |
| **Code extension**  | A Cozy Extension of kind `code`. A server bundle and a UI bundle that use only the Extension API. | `cozy-extensions`                | Yes, in its own process    |

- A code extension is installed, enabled, updated and removed by the user. Studio works fully without any code extension.
- Style packs stay data only. Nothing in this ADR lets a style pack carry code.
- Built-in modules stay for workflows that are part of the core Create experience (Character Lab, Sprite Atlas, Animation Sequence and the other recipe modules). A module moves to an extension only when it has its own data, its own runtime, or a view of its own outside Create. ADR 0019 planned to move the named workflows to extensions; on 2026-12-14 the owner decided the built-ins stay and that removal is deferred.

### Repository layout

`cozy-extensions` is one Bun workspace with one folder per extension. It is a separate public repository, `gvastethecreator/cozy-extensions`, with no history copied from `cozy-studio`: code moved in as a fresh commit, so the repository stays small. Model files, `llama-server` builds and `dist/` never enter git; `runtime/catalog.json` pins them by URL, size and sha256.

```text
cozy-extensions/
  package.json            Bun workspace root; scripts: build, check, test, pack
  bun.lock
  sdk/                    @cozy/extension-sdk (see below)
  extensions/
    organizer/
      extension.json      manifest (kind "code")
      server/index.ts     server entry: export default defineServer(...)
      ui/index.tsx        UI entry: export default defineUi(...)
      i18n/en.ts, es.ts   texts, keyed under ext.organizer.*
      runtime/            optional model runtime: catalog.json (pinned llama.cpp build and GGUF files)
      test/
    prompt-wizard/        later, after the Organizer
  tools/
    build.ts              bundles each extension into dist/<id>/
    pack.ts               writes the release zip, sha256 list and index.json
  dist/                   build output, ignored by git
```

- **SDK.** `@cozy/extension-sdk` holds the manifest type, the server and UI API types, and small helpers (`defineServer`, `defineUi`, `defineTool`). The host side of the contract is Studio's, so its source of truth is Studio's `packages/shared/src/extensionApi/`. `cozy-extensions/sdk` re-exports those types through a path dependency on the sibling checkout (`file:../cozy-studio/packages/shared/src/extensionApi`) in development (overridable when working from a separate Studio worktree), and a release build vendors a copy stamped with the `studioApi` version. The SDK never defines its own copy of the contract. This is the first real package boundary, so it amends ADR 0007 for this one contract.
- **Development.** `bun run build` in `cozy-extensions` writes `dist/<id>/`. Studio reads it in place as a local Extension Source: `STUDIO_EXTENSION_SOURCES=<path to cozy-extensions>/dist`, the same mechanism style authoring uses. A dev source is trusted only on the machine that set the variable. It skips signature checks and file hash-pinning, so rebuilding `dist/<id>/` reloads the extension without disabling it. It does **not** skip Enable: each extension id from a dev source is off until the user enables it once in the trust dialog, so nothing that appears in `dist/` runs unasked.
- **Release.** Code extensions release separately from Studio, from `cozy-extensions`; a Studio release never bundles them. `bun run pack` writes one zip per extension, a sha256 list and an `index.json` in the ADR 0011 release format, with `kind: "code"` entries. Each zip is a GitHub release asset under the tag `<id>-v<version>`. The `index.json` is committed at the root of the repository's default branch, and Studio reads it there (`contents/index.json`), not from the latest release, so each extension keeps its own tag. A zip can also be installed from a local file. Studio reuses the ADR 0011 installer: size and sha256 checks, paths kept inside the folder, one atomic folder swap, and the previous version kept on failure.
- **Reproducible zips.** `pack.ts` writes every zip entry with one fixed date and no folder entries, so the same files always give the same zip and the same sha256. A rebuilt release that does not change the code keeps its published hash.
- **Default source.** Studio lists `gvastethecreator/cozy-extensions` as a default remote source, next to `cozy-styles` (`DEFAULT_REMOTE_SOURCES` in `extensionSources.ts`). `STUDIO_EXTENSION_REMOTE_SOURCES` replaces the defaults, as for style packs.

### Manifest

`extension.json` keeps the ADR 0011 fields (`schemaVersion`, `id` as `publisher.name`, `kind`, `version`, `studio`, `title`, `assets`) and adds a `code` block:

```json
{
  "schemaVersion": 1,
  "id": "cozy.organizer",
  "kind": "code",
  "version": "1.0.0",
  "studio": ">=0.3.0",
  "title": "Cozy Organizer",
  "code": {
    "studioApi": "^1.0.0",
    "server": "server/index.js",
    "ui": { "entry": "ui/index.js", "mode": "module" },
    "permissions": ["catalog.read", "catalog.organize", "jobs.read", "storage", "runtime"],
    "mcpToolPrefix": "organizer_",
    "tools": [
      { "name": "organizer_get_plan", "access": "read", "input": "schemas/get_plan.json" },
      {
        "name": "organizer_propose_plan",
        "access": "organize",
        "input": "schemas/propose_plan.json"
      }
    ],
    "contributes": {
      "rail": { "icon": "tags", "labelKey": "ext.organizer.rail" },
      "settingsPanel": true,
      "libraryActions": ["organize-selection"]
    },
    "runtime": {
      "kind": "llama-server",
      "catalog": "runtime/catalog.json",
      "downloadsOnInstall": false
    }
  }
}
```

- `studioApi` is a semver range against Studio's Extension API version (`STUDIO_EXTENSION_API_VERSION`, starting at `1.0.0`). It is separate from the app version: Studio can ship many releases on one API version. A minor API version only adds; a major version may remove. Studio supports the current major and the one before it for one release cycle.
- `labels.es` (Extension API 1.23.0, optional) holds a Spanish `title` and `description`. Studio shows them when its interface is in Spanish; the base fields are English and the fallback. The trust dialog always shows the id and the publisher as they are.
- An extension outside the range stays installed but blocked, with the reason "needs a newer Studio" or "needs a newer extension". It never loads.
- `permissions` is a closed list. The user sees it in the trust dialog. The host refuses every API call the list does not grant.
- `tools` lists every MCP tool with its name, access level and input schema, statically, in the manifest. Studio lists tools from the manifest, so `tools/list` never starts a process.
- Studio advertises a copy of each input schema without the `pattern` values and `patternProperties` keys that RE2 cannot compile (lookaround, backreferences, atomic groups, possessive quantifiers, `\u` escapes, and the like). Go MCP clients compile every advertised pattern and reject the whole tool list over one. Studio logs one warning per extension version and tool. Studio does not check call arguments against the schema, so the handler checks its own input, with its original patterns.
- `mcpToolPrefix` belongs to one enabled extension at a time. Agents find a tool by its name, so Enable refuses with 409 `tool_prefix_in_use` while another enabled extension uses the same prefix.
- `ui.mode` is `"module"` in v1. The field is reserved so a sandboxed `"iframe"` mode can come later without breaking extensions.
- An extension ships as a self-contained bundle. It never installs packages at run time (ComfyUI bans runtime `pip install` for the same reason). A model runtime is fetched only by the explicit setup step.
- `runtime.kind` is `llama-server` in v1: a pinned llama.cpp build and pinned GGUF files, each with size and sha256, the pattern Prompt Wizard's local model manager already uses. Other runtime kinds need an amendment to this ADR.

### Amendment: provider presets (Extension API 1.4.0)

Accepted 2026-12-11. A code extension can contribute ComfyUI provider setups that Studio reads as files, without a process. The first user is the first-party ComfyUI starters extension; Studio core names no preset.

- **Contribution.** `code.contributes.providerPresets` lists 1 to 32 presets, each with an `id`, a `file` (a `.cozy-provider.json` with a `preset` block, see [ADR 0017](0017-modular-providers.md#amendment-provider-presets-and-model-files)) and `labels` (`en`, optional `es`, title and description). `code.contributes.modelSets` names one model catalog file: each model file pinned once by name, models folder, `https://huggingface.co` URL, size, sha256, license and a `commercial` flag. Presets name catalog files, so a file shared by two presets is pinned once.
- **Permission.** `providers.presets`: Studio may read the preset and catalog files and offer them in Settings. It grants no secret, no network, no process and no `ctx` call. Studio lists the presets of an enabled extension that holds it.
- **Manifest-only extensions.** An extension that contributes provider presets may have no `server` and no `ui`. It goes through the same install, Enable dialog, file pinning and trust as any code extension, and runs no code.
- **Static read.** Studio checks each preset file with the custom provider validator and the catalog when it lists presets, like ADR 0019 reads `contributes.workflows`. An invalid file is listed with its issues and cannot be added.
- **Nothing depends on the extension.** Add from preset copies the graph and the model pins into an ordinary custom provider. Disabling or removing the extension only stops listing its presets.

### Amendment: wildcards and helpers (Extension API 1.5.0)

Accepted 2026-12-11, with [ADR 0021](0021-wildcards-and-helpers.md).

- **Contributions.** `code.contributes.wildcards` names one wildcard list file and `code.contributes.helpers` lists 1 to 32 `<name>/SKILL.md` paths. A workflow entry may name up to 10 default helper ids in `helpers`. Studio reads these files from enabled extensions without a process; they need no permission.
- **Permissions.** `wildcards.read` grants `ctx.wildcards`; `helpers.read` grants `ctx.helpers` and `host.helpers`. Both read through Studio's indexes: no file paths, and lists or helpers the user turned off stay out.
- **Error codes.** `not_found` for an unknown list or helper id and `helper_disabled` (409) for a helper the user turned off.

### Amendment: ComfyUI launcher (Extension API 1.6.0)

Accepted 2026-12-11. A code extension may ask Studio to start and stop a ComfyUI install that core detection found ([ADR 0017](0017-modular-providers.md) decision A). This is a host capability, not a right to spawn: the extension never gets an executable, a path or a command line.

- **Permission.** `comfy.launch` grants `ctx.comfy`: `installs()`, `start(installId, {profile?, idleMinutes?})`, `openDesktop(installId)`, `status(handle)` and `stop(handle)`. Install ids are opaque hashes of core detection's ids, so no path reaches the extension.
- **Fixed command line.** Portable and git installs only. The host takes the Python inside the install (`python_embeded`, or `venv`/`.venv` of a git checkout; never a Python on `PATH`) and runs `-s <install>/…/main.py --listen 127.0.0.1 --port <port> --disable-auto-launch` plus one allowlisted profile: `default`, `lowvram` (`--lowvram`) or `cpu` (`--cpu`). Any other key or value answers `argument_refused`. The script and the Python's folder must stay inside the install folder after links and junctions resolve, else `path_refused`. No shell, the working folder is the install, the environment is scrubbed (OS basics only, no Studio secret or `.env.local` value), the window is hidden and the log goes to `ExtensionData/<id>/logs/comfyui.log`.
- **Port.** The host prefers ComfyUI's default 8188, then 8189 to 8199, then a free loopback port, never Studio's 17222 or 17223. A provider on `127.0.0.1:8188` finds the server it started when that port was free.
- **Attach first.** When a ComfyUI answers whose `/system_stats` `argv` runs this install's own `main.py`, `start` attaches (`handle: null`) and starts nothing. One start runs at a time; a start the user stops in Studio answers `{state: 'stopped'}`, not an error; `start` answers after `/system_stats` answers (up to 175 seconds), and a server that exits or never answers is stopped and reported as `start_failed` with the tail of its log.
- **Comfy Desktop.** `start` answers `user_action_required` with reason `desktop`: a direct start skips Desktop's package sync. `openDesktop` runs the detected Comfy Desktop app with no arguments; Desktop owns the server it starts, and Studio never stops it.
- **Ownership and stop.** The host stops only a server it started, by the handle it gave that extension, with its process tree (`taskkill /T /F` on Windows). A handle of another extension, a PID or any other value answers `not_owned`. A server stops after its idle minutes (default 15, 1 to 240) without a queued or running Studio job and with an empty ComfyUI queue; it does not stop as idle once the user opened its interface in Studio. It also stops on the user's Stop in Studio, when the user revokes its grant, when its extension is turned off, removed, replaced by files that need a new approval, or fails its restart budget, and when Studio exits. On Windows a Studio crash also ends the server. On macOS and Linux the next Studio start stops a server that a crash left running; a private record with the pid and the start time of the process must match first, so a reused pid is never stopped. It outlives the extension's own idle stop: the process belongs to the host, not the child.
- **Per-install grant.** Enable shows `comfy.launch` in plain words. The first `start` or `openDesktop` of an install answers `user_action_required` with reason `grant` and a `requestId`, and Settings → Extensions shows a card: "Let {extension} start ComfyUI at {folder}?" with Allow and Not now. Allow stores `(extension id, install id)` in the private trust file next to the enable decision; the extension's section lists allowed installs with Revoke. Disabling or removing the extension revokes its grants. No route an agent may call answers the card.
- **Create.** `contributes.comfyLauncher: true` (needs a `server` and `comfy.launch`) makes the extension answer Create's "ComfyUI is not running" notice: Start ComfyUI calls the server's `comfyLauncher.start({})` over IPC, the extension picks the install, and the first start of an install opens the grant card next to the button. Core has no Start button of its own; without such an extension the notice only says to open ComfyUI.
- **Cold starts.** For an enabled launcher with `comfy.launch`, Studio allows up to 180 seconds for Create's launcher call, the extension's `POST /start` and its write tool named `<mcpToolPrefix>start`. The MCP bridge learns this from the host's active tool listing. Other tools keep their usual deadlines. Startup does not change a provider's saved URL.
- **Agents.** `studio_comfy` names the enabled launcher, its started servers and a pending grant card (without the folder). Starting and stopping are the extension's own tools, with the access level its manifest declares; the grant is always the user's click.
- **Why not a spawn permission.** A general `process.spawn` would let any extension that holds it run anything. The trust here rests on core detection plus the per-install grant, not on a pinned download as for `ctx.runtime`; this text is the amendment that "other runtime kinds" need. Bun cannot sandbox the child, so the rule holds by API design, backed by a lint in the `cozy-extensions` build. The lint refuses a bundle with a recognizable process launch, so it catches accidents; it is not a sandbox, and code that hides the call passes it.

### Amendment: model files for the extension's UI (Extension API 1.19.0)

Accepted 2026-12-15. A code extension may run a model in the browser (WebGPU, WebAssembly) and still keep the rule that Studio owns every download. This is the amendment that a runtime kind other than `llama-server` needs.

- **Kind `files`.** `code.runtime.kind: "files"` has no engine, no platform list and no projector. `runtime/catalog.json` lists, per model, 1 to 16 files with a pinned URL, a name, a size and a SHA-256, under the same rules as an engine runtime (pinned Hugging Face commit or GitHub release asset, HTTPS to catalog hosts, every redirect checked). It needs the `runtime` permission and a `ui` entry, and grants nothing else.
- **Same host code.** Download with `.part` and Range resume, SHA-256 while streaming, rename only on a match, folder choice with free space (never inside a Library), the confirmation, agent requests and removal are the code of the engine runtime. Removal deletes only catalog-named files. `ctx.runtime.start` and `stop` do not exist for this kind and answer `runtime_unavailable`.
- **Reading a file.** `GET /api/ext/<id>/runtime/files/<fileName>` returns a verified file to that extension's UI. It accepts only a file name from that extension's catalog, only while the file's size and time match its verified download (never a `.part` file), supports one `Range`, sends `application/octet-stream`, `nosniff` and `no-store`, and never names a path. An unknown name, a file not installed and another extension's id all answer 404. The caller check is the one of `/api/ext/<id>/ui/*`: Studio's local API accepts loopback hosts and allowed origins, the id in the path must name an enabled extension that holds `runtime`, and the UI gets the id from `api.url`. No token separates two extensions' pages, so the per-extension catalog is the boundary: a file name outside the catalog is unreachable. The UI still checks the SHA-256 before it builds a session.
- **Download from the view.** The view reads `GET runtime` (models, installed flag, running download, no folders) and starts or cancels with `POST runtime/download` and `runtime/cancel`. The click on a button that shows the size and the license is the confirmation; the catalog fixes what is fetched and the folder stays in Settings → Extensions. Agents keep `studio_request_extension_runtime` and never download.
- **Hosting a converted model.** A model file the project converted itself ships as a release asset of the extension's repository, with the upstream license text and a notice that names the chain, the change and the training-data note beside it. The catalog URL pins the release tag.

### Amendment: saving a result to the Library (Extension API 1.20.0)

Accepted 2026-12-15. A view may offer to add one image it made to the Library, with the user's confirmation, without gaining write access to the Library.

- **Permission `library.save`.** It needs a `ui` entry and `catalog.read`. `host.library.saveResult({file, workspaceId, sourceImageId, title?, relation?})` sends one PNG to Studio, which opens its own dialog with the preview, the workspace and the source image. Only the user's click in that dialog saves; the view gets `{catalogId}` or `null`.
- **Same grant pattern as output capture.** Two host routes, `library-save/review` and `library-save/answer`, like `output-review` (ADR 0019). The review checks the bytes (PNG signature, size, dimensions, one frame), keeps its own copy, and returns a review id that stays in Studio's page and never reaches the extension. The answer body is exactly `{reviewId, accept}`. A review is single use, lasts 120 seconds, belongs to one extension, and is bound to the SHA-256 of the bytes, the workspace and the source it showed. The answer checks them again, and again inside the database transaction; a source that was deleted or moved to another workspace refuses the save. Studio writes the file with an exclusive create and rolls it back if the entry is not committed.
- **Honest limit.** Studio's page and an extension's view share an origin, and a local process can send any header, so a script in the same origin could call the two routes. What the server enforces is that no save happens without a live review it issued, that the answer cannot change what was reviewed, and that only the dialog's Save button (a trusted click) answers. The routes also refuse a request that does not come from Studio's page (`Sec-Fetch-Site`), which stops other sites and plain scripts but is not a boundary against a local process. Agents never call them (`docs/agents/agent-surface.json`).
- **Receipt without a migration.** The entry's existing `generation_config` JSON holds `libraryResult: {extensionId}` and `derivedFrom: {catalogId, relation?}`; the title uses the existing `title` column. `workflow_output_captures` has fixed columns and is not used. Core knows "derived from", not the extension. List queries return `generationConfig: null`, so only detail reads carry the link.
- **No recompression.** Studio saves the bytes it reviewed, with their transparency. The original image is never changed, moved or replaced.

### Extension API, server side

The server entry exports `defineServer((ctx) => ({ routes, tools, start, stop, migrate }))`. `ctx` is the only door to Studio:

| API                    | What it gives                                                                                                                                                                                                                                                                                                                                                      | Permission                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| `ctx.routes`           | A Hono app served by the child on an ephemeral loopback port (`127.0.0.1:0`) with a per-start token. Studio reverse-proxies `/api/ext/<id>/*` to it over HTTP.                                                                                                                                                                                                     | always                                                |
| `ctx.storage`          | The extension's own data folder `ExtensionData/<id>/` and its own SQLite file in it.                                                                                                                                                                                                                                                                               | `storage`                                             |
| `ctx.settings`         | The extension's own settings, validated by a schema it declares. Stored by Studio, outside Studio Settings.                                                                                                                                                                                                                                                        | always                                                |
| `ctx.catalog.read`     | Workspaces, catalog pages, tags, collections, image bytes and contact sheets, all by id.                                                                                                                                                                                                                                                                           | `catalog.read`                                        |
| `ctx.catalog.organize` | Tag and collection changes through `organizeCatalogImages`, at most 100 images per call, each call with its own `operationId` and undo. A larger plan (up to 500 images) keeps the list of its `operationId`s, and undoing the plan reverts them newest first, as the Organizer does today.                                                                        | `catalog.organize`                                    |
| `ctx.events`           | Emit `ext.<id>.*` events on Studio's event channel; subscribe to `job.*` and `catalog.*`.                                                                                                                                                                                                                                                                          | always (emit), `jobs.read`/`catalog.read` (subscribe) |
| `ctx.tools`            | Register MCP tools. Names must start with the manifest's `mcpToolPrefix`. Each tool declares `read`, `organize` or `write`; Studio checks Agent access on every call. A handler that refuses on purpose throws the SDK's `ToolError(code, message, status)` with status 400, 404 or 409; the agent receives that `code` and status (for example 409 `plan_stale`). | always                                                |
| `ctx.runtime`          | `status()`, `start(modelId?)` and `stop()` of the pinned `llama-server` (Extension API 1.1.0). Studio starts it on loopback with a per-start key and a scrubbed environment, after waiting for a free GPU (reads ComfyUI jobs, never stops one), and returns its URL and key.                                                                                      | `runtime`                                             |
| `ctx.wildcards`        | `search`, `get` (a page of one list's entries) and `resolve` (a preview roll with no job) over Studio's wildcard index (1.5.0).                                                                                                                                                                                                                                    | `wildcards.read`                                      |
| `ctx.helpers`          | `match`, `get` (Brief or full body) and `context` (one block inside a token budget) over Studio's helper index (1.5.0).                                                                                                                                                                                                                                            | `helpers.read`                                        |
| `ctx.comfy`            | `installs`, `start`, `openDesktop`, `status` and `stop` of detected ComfyUI installs, with a command line the host builds, on loopback only (1.6.0). See the amendment above.                                                                                                                                                                                      | `comfy.launch`                                        |
| `ctx.images.process`   | Transform local images or read RGBA pixels (1.11.0). File results stay in the extension’s data folder. Catalog sources require `catalog.read` and must be live in the specified workspace.                                                                                                                                                                         | `images.process` and `storage`                        |
| `ctx.jobs.list`        | Page through jobs in a run owned by the calling installation, scoped to one workflow and workspace (1.12.0). No global event subscription.                                                                                                                                                                                                                         | `workflows.runs`                                      |
| `ctx.outputs.capture`  | Save a processed image in the completed job's workspace after MCP write approval (1.13.0) or the user's Create confirmation (1.14.0).                                                                                                                                                                                                                              | `outputs.capture`, `images.process`, run access       |
| `ctx.jobs.submit`      | Repeat one completed local dry run without input assets in an authorized MCP run action (1.13.0).                                                                                                                                                                                                                                                                  | `jobs.submit`, run access                             |
| `ctx.log`              | Studio's logger, tagged with the extension id.                                                                                                                                                                                                                                                                                                                     | always                                                |

An extension may never:

- write Studio's SQLite, catalog files or Library folders directly. Every Library change goes through `ctx.catalog.organize` or job intake;
- move, archive or delete images, or empty the Archive;
- read or receive Provider Secrets, sign-in tokens or `.env.local` values. Its process starts with an environment that has none of them;
- read or write a path outside its code folder and its data folder, except image bytes that `ctx.catalog` hands over by id;
- change `mcpAccess`, allowed import folders, provider settings or another extension;
- download models or packages on install, on start or from an MCP call. A download needs an explicit user click;
- start `codex app-server` or spend provider usage outside job intake.

Bun has no permission system, so these rules hold by API design, review and trust, not by a sandbox. The process boundary makes the API the easy path, keeps secrets out of reach, and lets Studio stop a broken extension.

### Extension API, UI side

The UI entry is a prebuilt ES module that exports `defineUi((host) => ({ views, settingsPanel }))`.

- `host` gives React and the JSX runtime (the extension bundle marks `react`, `react/jsx-runtime`, `react/jsx-dev-runtime` and `react-dom` as external; an import map in Studio's page points them to virtual shim modules served by Studio that re-export Studio's own copy from a `globalThis` registry set by `main.tsx`, so both `vp dev` and hashed production chunks share one React copy without breaking hooks), a small, explicit set of customUI primitives and common icons exposed by Studio (kept minimal so Studio internals do not leak and extensions do not duplicate icon sets), `t()` with `host.registerMessages(lang, dict)`, an API client bound to `/api/ext/<id>/`, the read part of `services/studio-api/`, and event subscriptions.
- **Rail item and view.** A `rail` contribution adds one item to the navigation rail. Its view loads on first visit, inside an error boundary. A crash shows an error card with Reload and Disable, never a blank Studio.
- **Settings panel.** With `contributes.settingsPanel: true` and a UI entry, Studio loads the enabled extension's `settingsPanel` under Settings → Extensions. It has its own error boundary and Reload action and needs no rail view. Studio keeps grant and revoke controls outside the extension panel.
- **Library actions.** The manifest's `contributes.libraryActions` lists action ids; Studio draws the entry points, not the extension. An enabled extension with a view gets "Send to {title} (n)" in the Library selection bar and "Open in {title}" in the workspace menu. Both open its view and hand it a scope: `ExtensionViewProps.handoff` is `{ id, action, imageIds?, workspaceId? }`, and a new `id` means a new handoff, even for the same images.
- **Image names (API 1.2.0).** `contributes.imageNames` names one of the extension's own tools with `read` access. The Library rename dialog calls it with `{imageIds}`, at most 4 images per call, and reads `{names: [{imageId, name}]}`. The names only fill the dialog: the user reviews them and Studio renames through the File Move Log (ADR 0018). Studio uses the first enabled extension that declares it.
- **Library access.** `host.library.changed()` tells Studio's open Library views to reload after the extension changed tags or collections. `host.library.thumbnail(url, maxEdge)` gives a loadable thumbnail URL for a catalog image's `thumbnailUrl`.
- **Look.** Extensions use the customUI tokens and primitives that Studio exposes (ADR 0013). They ship no theme, no global CSS and no fonts. They do **not** rely on Studio's Tailwind utility classes (Studio's Tailwind build purges classes Studio itself does not use); extension-specific layout and styles live in the extension's own CSS scoped to its root element.
- **Texts.** Keys live under `ext.<id>.*`, English and Spanish at least, and load with the view.
- **Authority.** UI code runs in Studio's page, so it can call every local `/api` route the page can. The trust gate is the real boundary for UI code, not the API. This is the same trade VS Code, Obsidian and ComfyUI make for their UI code.

### Isolation

Each enabled code extension runs in **its own Bun child process**, started by Studio on the first request after it is enabled, and stopped after it has been idle for a while, when it is disabled, and when Studio shuts down.

- **HTTP routes over loopback, control and `ctx` over Bun IPC.** The child starts `Bun.serve` on an ephemeral loopback port (`127.0.0.1:0`) protected by a per-start random bearer token, and reports its port to Studio on startup. Studio reverse-proxies `/api/ext/<id>/*` to that loopback server over plain HTTP (`fetch`), so binary bodies (thumbnails, contact sheets), SSE/streaming, headers and `AbortSignal` work natively with Hono without serializing HTTP into JSON. Bun's built-in IPC channel (`Bun.spawn` with `ipc` and `serialization: "advanced"`, which handles `Uint8Array` without base64) carries lifecycle messages, MCP tool calls, events and `ctx.*` calls from the child to Studio, where Studio runs its own code and checks permissions.
- Every call has a deadline. A crash or hang affects only that extension: its routes answer 503 `extension_unavailable`, its tools return the same error, and Studio restarts it on the next request with backoff, at most three times in five minutes before it marks the extension failed.
- This is fault isolation, not a security sandbox. Bun has no permission system, a Worker shares the process, and `node:vm` is "not a security mechanism" (Node docs). The child runs with the user's rights. Settings copy says so.
- **Process-tree cleanup on every OS.** Exit handlers do not run if Studio crashes or is force-killed, which would leave the child and `llama-server` holding VRAM. The same first layer works everywhere: a watchdog in the child watches the parent IPC channel (the OS closes it when the parent dies) and stops its helpers before exiting. The second layer is per OS:
  - **Windows:** clean shutdown uses process-tree kill (`taskkill /T /F`). If the watchdog alone proves insufficient for a hung child, the host binds the child to a Job Object (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` via `bun:ffi`), so the OS ends the whole tree.
  - **macOS and Linux:** the child and its helpers start in their own process group (`detached`), and shutdown signals the group (`SIGTERM` to `-pgid`, then `SIGKILL` after a deadline). On Linux the helper may also set `PR_SET_PDEATHSIG`; macOS has no equivalent, so it relies on the watchdog.
  - The host must prove stop, crash and helper cleanup on Windows, macOS and Linux before it ships.
- Memory and native libraries (for example the `llama-server` helper that the child starts) stay out of the Studio process.

**Why not in the Studio process.** Prompt Wizard runs in process today, and that works for code Studio ships and tests. A separately released extension can throw, leak or block the event loop, and in process it could import Studio internals and read secrets. In-process loading also cannot unload code without a restart.

**Why not a Bun Worker.** A Worker shares the process, so a native crash or out-of-memory still takes Studio down, and a Worker can still read the environment and the file system.

### Platforms

Code extensions run on Windows, macOS and Linux, on x64 and arm64.

- **Bundles are platform-neutral.** A server bundle and a UI bundle are JavaScript only, with no native addons. Native code comes only through a runtime helper.
- **The runtime catalog has one entry per platform.** `runtime/catalog.json` keys each `llama-server` build by `os-arch` (`win32-x64`, `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`), each with its own GPU variant (CUDA or Vulkan on Windows and Linux, Metal on macOS, CPU everywhere), URL, size and sha256. A platform with no entry shows "not available on this system" and keeps the rest of the extension working. Model files (GGUF) are the same on every platform.
- **Executables.** After the user-approved download, the host sets the executable bit on POSIX (zip extraction drops it). On macOS it removes the `com.apple.quarantine` attribute only from files whose sha256 matches the pinned catalog, so Gatekeeper does not block a verified helper.
- **Paths.** Manifests, sha256 lists and zips use forward-slash relative paths. Code uses `node:path` and never builds paths with `\`. Executable names come from the catalog, so Windows `.exe` lives in the data, not in code.
- **Data folders.** `ExtensionData/<id>/` lives under the per-OS root Studio already resolves for its private state (today `%LOCALAPPDATA%\Cozy Studio` on Windows, `~/Library/Application Support/Cozy Studio` on macOS, `$XDG_STATE_HOME/cozy-studio` on Linux, as in `auth/store.ts`). The extension host reuses that resolver and never hardcodes a path.
- **Proof.** The extension host test suite and the fixture extension run on all three OS before the host ships. `cozy-extensions` runs its build and tests on all three before a release.

**Cost.** One extra Bun process per enabled extension (about 30–50 MB each, measured later), and an IPC hop on each call. Both are small for a single-user app with a few extensions.

### Trust and signing

- A code extension comes from an Extension Source like a style pack. Studio installs code only from sources the user added, and every file must match the release sha256 list (forward-slash paths; Grafana documents a Windows backslash failure in the same kind of manifest).
- Studio stores the hash of that list when the user enables an installed extension, and checks the files again on each start. A changed file disables the extension until the user approves it again. A dev source (`STUDIO_EXTENSION_SOURCES`) skips signature checks and file hash-pinning on the machine that set it, so rebuilding `dist/<id>/` reloads without auto-disabling or re-prompting. It still needs the one-time Enable per extension id.
- Only the user enables an extension, in the Studio UI. No MCP tool or agent route can install, enable or change the trust of a code extension.
- **Publisher signature (phased).** The release manifest reserves the Ed25519 signature field over the sha256 list from day one. Until signing is set up, the gate is the archive sha256 and size in the release index, the sha256 list inside the zip, and Enable: the official switch or the trust dialog. The first remote release shipped on that gate. `pack.ts --sign` refuses until a signer exists. When signing lands, `pack.ts` signs the sha256 list with an Ed25519 key kept in a secure store outside both repositories (never committed), and Studio enforces trusted publisher keys (unsigned or unknown-key releases install only after the user accepts that key in a dialog).
- **Install path.** Code extensions install from Settings → Extensions → Code extensions → "Available from your sources", which lists the `kind: "code"` entries of every source. The style pack browser leaves them out.
- **Enable is a separate step.** After install the extension is off, and only the user turns it on, in Settings → Extensions. The approval is stored per extension and version; an update that adds a permission asks again, for every source.
  - **Official extensions** turn on with an inline switch. The row shows an Official badge and one line that lists what the extension can do, in plain words. There is no modal.
  - **Every other extension** (another remote source, a local zip, a dev source) shows the trust dialog first: publisher, version, source, own process, agent tools, each permission, and the not-a-sandbox warning.
- **Which extensions are official.** Until release signing is active, Studio counts an installed copy as official only when all of these hold:
  1. Studio installed it from a source in its built-in official list (`OFFICIAL_CODE_EXTENSIONS` in `extensionSources.ts`, today `gvastethecreator/cozy-extensions`). The list is a code constant. No setting, environment variable, route or agent can add a source.
  2. The archive matched the sha256 and size in that source's release index, and every file matched the sha256 list inside. Studio records the source, version, archive sha256 and file-list hash in the private trust file at install time.
  3. The extension id uses the official publisher (`cozy.*`).
  4. The installed files still hash to the recorded value. A changed file loses the official mark and needs the dialog again.

  A dev source is never official, even when it builds the same code. Once Ed25519 signing is active, "official" means "signed by the official publisher key", and the source list becomes a fallback for older releases.

- Third-party extensions remain out of scope until a later ADR. The reserved signature field and trust dialog are the base they need.

### Lifecycle

| Step      | What happens                                                                                                                                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Install   | Verify sizes, sha256 (and Ed25519 signature once remote publishing is active), manifest, `studioApi` range and permissions. Swap the folder atomically. Extension stays off.         |
| Enable    | Official extension: the switch. Any other: the trust dialog. Studio adds the routes, rail item and tools. The process starts on first use.                                           |
| Disable   | Stop the process and its helpers. Routes answer 404 `extension_disabled`; `tools/list` leaves the tools out. Data stays.                                                             |
| Update    | Same checks as install. On the next start, Studio backs up `ExtensionData/<id>/`, then calls `migrate(fromVersion)`. A failed migrate restores the backup and keeps the old version. |
| Uninstall | Remove the code folder. `ExtensionData/<id>/` stays. Settings → Extensions lists kept data with its size and an Erase action that makes a checked backup first.                      |

Jobs an extension submitted are Studio jobs. They and their images stay in their workspaces after disable or uninstall.

### Migration of Organizer and Prompt Wizard

1. **Organizer first.** It moves to `cozy-extensions/extensions/organizer` with its own rail item and view.
   - Its plans move from the Wizard library's `organizer_plans` to the extension's own SQLite file (`ExtensionData/cozy.organizer/organizer.sqlite`, same table shape) in a one-time copy executed by **Studio's host migrator** (`extensions/host/organizerPlanMigration.ts`), not by the extension, so the extension never reads outside its own data folder.
     - The migrator runs in the data folder before each start of the extension's process. It does nothing when the Wizard library, its `organizer_plans` table or its rows are missing.
     - Otherwise it backs up both files with `VACUUM INTO` and checks each backup (integrity check and row count). It copies the rows as they are (a plan id the extension already has keeps the extension's copy) and verifies that every Wizard id is in the extension's file.
     - Only then does it rename the Wizard table to `organizer_plans_migrated`. Nothing is deleted, and the renamed table stops the copy from running again.
     - A failed migration is logged, leaves the Wizard table in place, and is tried again on the next start. The extension still starts.
   - It keeps the `organizer_*` tool names, so agents and the `cozy-studio-mcp` skill keep working. The tools move from the Prompt Wizard module's `mcpToolPrefixes` to the extension's manifest.
   - Its apply, undo and stale checks keep their current rules (`organizeCatalogImages`, at most 100 images per call, plans up to 500 images that keep their list of `operationId`s and undo them newest first, 409 `plan_not_confirmed`, `plan_stale`, `newer_change`).
   - Its in-app agent run depends on the Wizard's analysis agents (`VisualAnalysisRuntime`, the provider registry, `buildAnalysisInstructions` with scope `organizer`, and the one shared analysis slot). The agent run does not move: the extension drops it, and the local tagger plus the Suggest heuristic become the Organizer's own analysis paths. The `organizer` analysis scope leaves Prompt Wizard with it. External agents keep full power through `organizer_propose_plan`. Bringing back an in-app agent run would need the analysis agent runner as a Studio service first, under a later decision.
   - Its Suggest heuristic reads Wizard analysis summaries (`listVisualSummariesByCatalogId`). Without the Wizard it falls back to each image's own prompt, which it already reads.
   - Studio's core entry points that opened it (the Library batch action "Send to Cozy Organizer", the workspace menu item, and the handoff in `lib/catalogImageDrag.ts`) became the generic `libraryActions` contribution, which any extension can declare.
   - `CozyCatalogAccess` in `apps/local-server/src/promptWizardCatalog.ts` (catalog queries, contact sheets, `applyOrganizeBatch`, undo checks) is the prototype for `ctx.catalog`.
2. **Local tagger next.** It is part of the Organizer extension. The model is Qwen3-VL-4B-Instruct as GGUF (Q4_K_M with a Q8_0 vision projector, about 3 GB, Apache-2.0), served by the pinned `llama-server` with a JSON schema whose arrays are enums of the tag vocabulary. No Python runtime. The pinned-catalog download, the folder rules and the engine process live in Studio's extension host (`apps/local-server/src/extensions/host/runtime/`), not in the SDK, because an extension never downloads or starts the engine itself. Model files go to a folder the user picks, shown with each drive's free space, or by default `ExtensionRuntime/<id>/` under Studio's data root: never inside `ExtensionData/<id>/`, which the extension can write, and never inside a Library. A download or a removal starts only from the user's click in Settings → Extensions; an agent may file a request (`studio_request_extension_runtime`) that the user confirms there. Settings recommends 4B and offers the lighter Qwen3-VL-2B (about 1.6 GB) for computers with less graphics memory; the user picks. Once the engine is downloaded, Studio reads the graphics memory with `llama-server --list-devices` and recommends the catalog's pick only when its `vramMiB` plus 2 GB fits (4B from about 6 GB); otherwise it recommends the largest lighter model that fits, else the lightest (2B). On a local Windows evaluation with synthetic images, 4B chose the right collection for 5 of 6 images and 2B for 3 of 6, at about 2 to 3 seconds per image each on a GPU; CPU-only inference was too slow to use. Each image gets at most two new tags beyond the workspace's existing tags by default; the Organizer's `newTagLimit` setting (0 to 10) changes that. The tagger only proposes Organizer plans; the user reviews and applies them. The model downloads only after a user click.
3. **Prompt Wizard later.** It moves to a code extension after the Organizer has proven the API in daily use. It is the larger move: its own SQLite library, the local model manager with `llama-server`, analysis agents and two entry points. Because `ctx.runtime` v1 is limited to `llama-server` with a scrubbed environment, moving Prompt Wizard's CLI analysis agents (Claude Code, Codex executable injection, OpenCode, Ollama) will require either moving the analysis agent runner into a Studio service or amending `ctx.runtime` in a follow-up ADR. Until then Prompt Wizard stays a built-in module, with only the Organizer code and the `organizer_` prefix removed.

### What changes in ADR 0011, and what stays

Changes:

- "A Cozy Extension never contains code that Studio runs" becomes: a **data** extension never contains code; a **code** extension runs code in its own process through the Extension API.
- "The first and only extension kind is `style-pack`" becomes: the kinds are `style-pack` and `code`.
- "A module is Studio code … never downloaded" stays true for built-in modules, but a module may move to a code extension under this ADR.
- "Workflows written by third parties would need extensions that run code. That needs its own ADR" is answered for first-party code; third-party code still needs a later ADR.
- `CONTEXT.md` **Cozy Extension** loses "never code" and "_Avoid_: code extension"; a new **Code Extension** entry is added. **Workflow Module** keeps its meaning.

Stays:

- Style packs are data only, with all their ADR 0011 rules, and Studio stays catalog-agnostic.
- Extension Sources, the release index, sha256 checks and the atomic installer.
- [ADR 0017](0017-modular-providers.md) defines Provider Secrets and first-party provider extensions. From API 1.18.0 a dedicated provider server can use the credential broker only within a worker invocation.
- `workflow-content` is still not a data kind.

## Consequences

- Studio gains an extension host (loader, IPC proxy, permission checks, trust store, Settings → Extensions) and the Extension API v1 contract in `packages/shared/src/extensionApi/`. Changes to that contract follow semver and need a changelog entry.
- The Prompt Wizard module loses the `organizer_` prefix and the Organizer code. Its library keeps the old plans under `organizer_plans_migrated`, next to the checked backup the migrator wrote.
- Official extensions are trusted through the official GitHub repository and TLS until signing lands. Anyone who controls that repository's releases controls what turns on with one click. Signing closes that gap.
- The `cozy-studio-mcp` skill and `docs/agents/mcp.md` change the condition for `organizer_*` tools from "Prompt Wizard on" to "Cozy Organizer extension enabled".
- `studio_install_extension` and `studio_remove_extension` keep working for style packs, and refuse kind `code` (403 `user_action_required`).
- Tests in `cozy-studio` use a synthetic fixture code extension (`example.fixture-ext`), never a real extension.
- `cozy-extensions` owns its own tests, build and release. A release is cut when an extension is ready.
- A code extension that breaks is the user's to disable; Studio keeps working.

## Open questions

1. **Release channel.** Decided: code extensions release separately from Studio, as release assets of the public `gvastethecreator/cozy-extensions` repository, which Studio lists as a default source. Local zip install stays available.
2. **Key location.** Which secure store holds the Ed25519 private key for release signing? Until it is decided, releases ship on the sha256 gate described in Trust and signing.
