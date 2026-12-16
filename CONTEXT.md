# Cozy Studio Context

This file defines the project vocabulary only.
Current system shape lives in `docs/ARCHITECTURE.md`.
Agent work rules live in `AGENTS.md`; setup guidance lives in `skills/cozy-studio-setup/SKILL.md`; app operation lives in `skills/cozy-studio-mcp/SKILL.md`.

## Language

### Storage and catalog

**Workspace**:
User-visible durable organization unit for generations and Catalog Entries. Owns exactly one Library, optional fixed-palette `accent` color (`rose..fuchsia`) and optional single `emoji`. Stored in SQLite and exposed through `/api/workspaces`. Default id is the literal string `default`.
_Avoid_: project (product), board, browser-only folder

**Library**:
The image set of one Workspace, with its Tags and Image Collections. Each Workspace has exactly one Library. It has no disk folder of its own.
_Avoid_: Studio Library (for the data folder), library folder, several Libraries in one workspace

**Tag**:
A name and optional color in one Workspace's Library. Images store tag names; `catalog_tags` holds each workspace's names and colors. The same name in two workspaces is two Tags. A `#tag` search reads one workspace.
_Avoid_: global tag, label

**Studio Data Folder**:
Private local folder with SQLite state, settings, references, thumbnails, transcripts, logs and the trash. Code names: `settings.libraryDir`, `STUDIO_LIBRARY_DIR`, the `libraries` row of kind `library`. Its database stores its own path: after a move Studio renames the stored paths, and it waits for the user's choice for a copy whose original still exists, or when it cannot tell which folder is meant.
_Avoid_: Library, Studio Library

**Output Folder**:
Registered folder where new images are written (default Pictures/Cozy Studio). Code name: a `libraries` row of kind `output`.
_Avoid_: Library, External Output Source

**Workspace Folder**:
The folder of one Workspace inside the Output Folder, used while workspace is the first folder level. Its name is stored on the Workspace (`workspaces.folder_name`) and changes only with a rename that moves its files (ADR 0018).
_Avoid_: Library folder, slug read from the name

**File Move Log**:
SQLite record of each Catalog Entry file move (`catalog_file_moves`) and of each bulk move operation (`catalog_file_move_operations`). Startup undoes a move that never committed; a bulk operation can be undone.
_Avoid_: move history in logs, best-effort rename

**Storage Folder Registry**:
The `libraries` table: the Studio Data Folder row and one row per Output Folder. `catalog_images.library_id`, `jobs.library_id` and `/library/<id>/` URLs point at these rows.
_Avoid_: Library Registry

**Studio Settings**:
Editable application preferences stored in the Studio Data Folder, such as default provider, output behavior and UI/runtime defaults.
_Avoid_: env config, bootstrap vars, hidden preferences

**Bootstrap Configuration**:
Minimal startup-only configuration needed before Studio Settings can be loaded, such as initial Studio Data Folder path, ports, development flags, and secrets.
_Avoid_: app settings, user preferences, runtime defaults

**Provider Secret**:
Credential or token needed by a Generation Provider and stored outside SQLite-backed Studio Settings: in a backend environment variable, a sign-in store, or the **Provider Secret Store**.
_Avoid_: provider setting, catalog metadata, visible config value

**Provider Secret Store**:
The one store for Provider Secrets that the user saves in Studio: the OS credential store, or a private `0600` file where the OS has none. Only the Settings UI writes it; routes, MCP tools, logs and exports never return a value (ADR 0017).
_Avoid_: secret settings, SQLite secret column, agent-writable credentials

**Image Catalog**:
SQLite-backed index of all Catalog Entries of the install and their searchable metadata. Each entry belongs to one Workspace's Library.
_Avoid_: asset table, gallery cache

**Catalog Entry**:
One image record inside the Image Catalog.
_Avoid_: asset row, generated image record

**Catalog Entry Origin**:
Where a Catalog Entry came from: `generated` (produced by a Persistent Job or converted from one), `input` (reference image uploaded or imported for Studio to work from), or `imported` (brought in from an External Output Source, Library Archive, or other external folder).
_Avoid_: asset type, file source flag

**Inputs**:
Catalog Entries with `origin = 'input'`, including Create reference handoffs and MCP or Prompt Wizard reference imports. Their files live in the Input Store, one Input entry per Workspace and file. Excluded from Unorganized Image counts; shared files stay in place on archive and purge so job retries keep working.
_Avoid_: attachments-only, generated assets

**Input Store**:
The one folder of input images every workflow and provider reads: `.studio/inputs/<sha256>.<ext>` in the Studio Data Folder, named by the stored bytes and never rewritten (ADR 0022). References are stored as WebP, masks and control guides as lossless PNG, originals when the provider needs them. `input_blobs` indexes the files, aliases map source bytes to the stored file, and `job_inputs` links each Persistent Job to the files it read. Files in the older `.studio/references/content/` and `.studio/references/imports/` keep working until the user moves them in Settings > Maintenance. Create registers the inputs referenced by saved browser drafts across all workspaces. Maintenance excludes these files when reporting older inputs without a known server reference. Studio keeps them because offline browser drafts may still point to them.
_Avoid_: reference cache, ComfyUI input folder, temp upload

**Provider Input Upload**:
A temporary copy of an input image held by a provider. Studio verifies the copy before reuse for the same provider, endpoint, credentials, MIME type and bytes. Its lookup lasts only for the server process (ADR 0022 D12).

**Content Identity**:
The SHA-256 of a Catalog Entry's file (`catalog_images.content_sha256`), checked per Workspace (ADR 0022 D10). An import of bytes the Workspace already holds is skipped and linked to that entry, or brings an archived one back from the Trash; the same bytes in another Workspace get their own entry with a note. A Trash restore of bytes the Workspace already holds leaves the image in the Trash. Older entries get it lazily, a bounded batch at a time.
_Avoid_: visual similarity, cross-workspace dedupe, file name match

**Image Collection**:
Named set of Catalog Entries inside one Workspace's Library. An image can belong to many Image Collections. Stored in SQLite and opened from the Library beside tag search. Membership never depends on where the file is.
_Avoid_: disk folder as membership, Workspace, tag

**Folder Collection**:
The one manual Image Collection whose subfolder holds an image's file, when its Workspace turns on collection folders (ADR 0018). It is the first manual collection of the image's Workspace that the image joined, or the one the user picks with "Use as folder" (`catalog_images.folder_collection_id`). The file follows it when organizing changes it. The image still belongs to its other collections.
_Avoid_: primary tag, copy per collection

**Smart Collection**:
Saved filter inside one Workspace's Library. Studio evaluates its rule when reading images and counts. Images cannot be added by hand, and matching a Smart Collection does not make an image organized.
_Avoid_: copied images, manual membership, output folder

**Image Palette**:
A Catalog Entry's main colors, read on this computer from its pixels with no model. Each color has a share and one of twelve color names. The Library color filter, color sort and Smart Collection color rule use the names.
_Avoid_: embedding, style palette, tag color

**Image Title**:
The name a rename gives a Catalog Entry (`catalog_images.title`). The card shows it before the file name, style or prompt, and the Library search matches it. A rename sets the title and the file name together; the file name is the title made safe for Windows, and the extension never changes. Uploaded references keep their names.
_Avoid_: caption, prompt, file name

**Organization Suggestion**:
Proposed collection and tags for a group of Unorganized Images in one Workspace. Studio uses saved prompts, workflows and styles. The user reviews the proposal before the organize command applies it; no provider runs.
_Avoid_: automatic filing, image recognition, paid generation

**Duplicate Review**:
Workspace-scoped review of live Catalog Entries in two kinds of group: the same file (same Content Identity) first, then images that look alike (dHash). Studio suggests copies for review while protecting favorites, group keepers and exact groups with differing metadata or collections from automatic selection. Only the user chooses and confirms which images to move to the Trash, where they can be restored.
_Avoid_: automatic deletion, purge, calling look-alike groups exact

**Duplicate Import Policy**:
The Settings choice of what a folder import (External Output Source) does with bytes the Library already holds: link to or copy a live copy in the workspace, import or leave out a copy in another workspace, restore or copy again a copy in the Trash. The defaults are link, import with a note, and restore. Reference imports and Library Archive imports keep their own rules.
_Avoid_: global dedupe, ask-each-time prompt

**Library Organization**:
The tags and manual Image Collection that a generation request asks Studio to apply to each Catalog Entry when it saves the entry.
_Avoid_: auto-tagging, post-generation cleanup

**Unorganized Image**:
Non-Input Catalog Entry (`origin <> 'input'`) with no tags and no membership in a manual Image Collection of its own Workspace. The source tags that older imports added count as no tags, because Studio hides them.
_Avoid_: untagged image, uncollected image

**Catalog Page**:
Paginated metadata payload returned by `/api/catalog`.
_Avoid_: gallery response, asset dump

**Catalog Entry Detail**:
On-demand complete generation and diagnostic metadata for one Catalog Entry, separate from hot Catalog Page projections.
_Avoid_: full catalog row everywhere, card payload, eager prompt blob

**Embedded Metadata**:
Generation metadata written into an image file so the asset stays self-describing outside the studio.
_Avoid_: sidecar metadata, prompt note

**Local Asset**:
Image file stored in the Studio Data Folder or an Output Folder and served to the UI through `/library/<id>/...`.
_Avoid_: blob, attachment

**Reference Import Receipt**:
Persistent request identity that binds validated imported image bytes to a Catalog Entry and its Input Store file, so an MCP retry reuses the same image without creating a Persistent Job.
_Avoid_: generated job, temporary upload path

**External Output Source**:
Registered external directory produced by Codex, Comfy, or another generator that can be discovered and imported without being treated as unmanaged free-form storage.
_Avoid_: arbitrary path, loose output folder, file browser root

### Jobs and execution

**Persistent Job**:
SQLite-backed backend job that survives UI reloads and tracks local execution state.
_Avoid_: visual job, queue row

**Generation Task**:
Provider-independent user intent executed by a Persistent Job, such as image generation, image editing, sprite sheets, or texture generation.
_Avoid_: provider job kind, vendor-specific job type

**Generation Provider**:
Backend adapter selected through the Provider Boundary to execute a Generation Task through ChatGPT HTTP, Codex app-server, or another supported image system.
_Avoid_: engine, model, vendor route

**Generation Task Spec**:
Provider-independent description of a Generation Task that can be compiled into a Codex prompt, hosted API payload, or local workflow input. For a Workflow Extension, Studio checks the extension's part against its manifest and builds the spec itself before intake (ADR 0019).
_Avoid_: final prompt, recipeContext, provider payload

**Compiled Provider Input**:
Provider-specific execution payload derived from a Generation Task Spec, such as a compact Codex prompt, hosted API request, or Comfy workflow input.
_Avoid_: source spec, recipeContext, stored prompt

**Output Fidelity**:
How closely a Generation Task's output keeps the input's pixels: `standard`, `source` (keep source detail, no cleanup pass) or `registered` (a lossless PNG map aligned pixel for pixel with the input). The workflow sets it in the spec's output; providers read it instead of the workflow id. A spec written before the field existed resolves it from its workflow id.
_Avoid_: per-workflow provider branch

**Provider Session Contract**:
Stable provider-level instructions and output rules reused across jobs so each Compiled Provider Input only carries task-specific delta.
_Avoid_: repeated prompt boilerplate, per-job system prompt, hidden workflow text

**Provider Capability Catalog**:
Non-secret registry of Provider Manifests, used to project capability and readiness. Built-in providers come from the build; Custom Providers and provider extensions join it at run time (ADR 0017).
_Avoid_: Provider Secret Store, route-local provider facts, hardcoded provider id lists

**Provider Manifest**:
Declarative, non-secret description of one Generation Provider: id, labels, runtime kind, sign-in routes, limits and composer controls, readiness copy, and whether it is tested. Each built-in provider has one manifest and one backend adapter folder.
_Avoid_: provider facts table, provider switch

**Custom Provider**:
Generation Provider that the user adds in Settings as data: a descriptor of a known kind (`openai-images`, `fal`, `replicate`, `comfy-workflow`) that Studio runs with that kind's executor. It holds no code and no secret; its key lives in the Provider Secret Store.
_Avoid_: user plugin, provider script

**Provider Preset**:
Ready `comfy-workflow` setup that an enabled code extension contributes as a file: the graph, its node map and controls, its Model Files and a `preset` block (task, profile, memory, license). Add from preset copies it into an ordinary Custom Provider with an `origin`, so the provider keeps working without the extension (ADR 0016, ADR 0017 amendments). Studio core names no preset.
_Avoid_: starter provider, bundled workflow

**Launch Grant**:
The user's Allow for one code extension with `comfy.launch` to have Studio start one detected ComfyUI install. Asked once per install by a card in Settings or Create, kept in the private trust file, revoked in Settings → Extensions or by turning the extension off (ADR 0016 amendment).
_Avoid_: auto-start, spawn permission

**Model Set**:
An extension's catalog of pinned model files (`modelSets`): name, ComfyUI models folder, Hugging Face URL, size, sha256, license and a commercial flag, each file once. Provider Presets name its files; Add from preset copies the pins into the provider's Model Files.
_Avoid_: model registry, model pack

**Model Files**:
The model file each loader input of a `comfy-workflow` Custom Provider needs, with accepted alternatives in order. Studio matches them against the server's model lists by file name, ignoring subfolders. A `choice` control on the same loader can override the model for one run with an exact name from that server’s current list.
_Avoid_: model requirements list, checkpoints list

**Credential Broker**:
Studio service that sends an authenticated request for a provider code extension to a host the user approved, adding the Provider Secret on the host side. The extension never receives the secret (ADR 0017).
_Avoid_: secret access API, token passthrough

**Persistent Job Intake**:
Backend seam that turns a job creation request into one durable Persistent Job, including provider selection, source-spec validation, reference persistence, event publication, and enqueue.
_Avoid_: route-owned job creation, provider-named task intake, ad-hoc enqueue path

**Workflow Provider Directives** (`RecipeProviderDirectives`):
Compact provider-ready directive snapshot derived from Workflow Definition Generation Task Spec metadata.
They are the only workflow text that new jobs send to providers.
Old stored specs without directives still replay their stored `recipeContext` through a provider compiler fallback.
_Avoid_: recipeContext, hidden prompt copy, lossy summary

**Codex Product Runtime**:
Interactive Codex integration powered by `codex app-server` for local jobs, events, sessions, readiness, and lifecycle supervision.
_Avoid_: SDK runner, non-interactive command, generic automation path

**Codex Automation Surface**:
Auxiliary Codex SDK or script-driven workflow used for audits, verification, migrations, or maintenance outside the interactive product runtime.
_Avoid_: primary runtime, UI generation engine, app-server replacement

**Workflow Definition** (`RecipeDefinition`, with `RecipeModule` metadata):
Declarative reusable workflow that exposes metadata, parameter schema, assets, compatible tasks/providers, and a builder for a Generation Task Spec. The UI calls these Workflows. Technical identifiers such as `RecipeModule`, `recipeId`, `recipeParams` and `studio_recipes` keep their existing names. A `WorkflowModule` separately groups features for Settings controls.
_Avoid_: prompt component, workflow page, workflow string

**Workflow Catalog**:
Queryable index of Workflow Definitions used by UI cards, scripts, and agents to inspect workflow identity, tasks, providers, and parameters without reading React pages.
_Avoid_: workflow card copy, hardcoded workflows list, UI-only workflow metadata

**Workflow Discovery Projection**:
Queryable discovery view over Workflow Definitions and aliases for UI cards, scripts, and agents.
_Avoid_: separate workflow search list, alias-only workflow definition, duplicated catalog query

**Animation Frame Handoff**:
Provider-independent intent for one Animation Sequence frame operation, including task choice, executable references, correction input, variants, and metadata.
_Avoid_: frame prompt copy, UI generation config, provider payload

**Animation Sequence Run Coordinator**:
Backend workflow owner for Animation Sequence runs. The workflow UI submits Animation Frame Handoffs; the coordinator records each frame dispatch at job intake and reconciles frames from job events and at startup.
_Avoid_: React generation loop, browser batch scan, route-owned workflow

**Animation Sequence Run View**:
Client-safe projection of an Animation Sequence run containing workbench state and public asset references without backend filesystem paths.
_Avoid_: persisted run record, run-folder JSON, storage path response

**Style Preset Manifest**:
Granular style preset record with stable identity, category, editorial taxonomy, visual DNA, avoid rules, asset references, supported tasks, tags, and versioning.
_Avoid_: inline pack entry, giant YAML row, prompt-only preset

**Style Search Projection**:
Compact search view derived from Style Preset Manifests and Style Pack Manifests for demand-mounted style browsing.
_Avoid_: runtime pack search truth, UI-only style search index, duplicated task tags

**Style Thumbnail Projection**:
Pack-scoped runtime view of style thumbnail asset URLs derived from style manifests without one executable module per image.
_Avoid_: thumbnail import glob, eager global image map, style data source

**Style Pack Manifest**:
Lightweight grouping record for style pack metadata, categories, ordering, presentation (`icon`, `accent`, `displayOrder`, `displayTitle`, `categoryDisplayNames`, `categoryIcons`, `collectionFamilies`, `collections`), optional declarative `files.components`, and references to Style Preset Manifests.
_Avoid_: monolithic preset pack, category dump, generated style bundle, hardcoded Studio catalog tables

**Project Style Pack**:
Private style pack made for one project, such as one game. Its Style Pack Manifest sets `project.name`. Studio lists it under Projects in the style explorer, outside the style collections, and suggests it to Workspaces whose name holds that project name.
_Avoid_: hardcoded project collection, workspace pack

**Workspace Style Scope**:
The style packs, pack categories and single presets that the user links to one Workspace's project. Create opens the style picker on them and the style explorer shows them as Project styles. It is a shortcut, not a default: it never puts a style into a draft or a generation.
_Avoid_: style defaults, workspace styles preset, auto-applied styles

**Cozy Extension**:
Versioned package installed from an Extension Source. A data extension, such as a style pack, holds data, presentation metadata, optional declarative component atlases, and images — never code. A **Code Extension** is the other kind. Studio stays strictly catalog-agnostic (ADR 0011) and owns only personal scopes (`my_styles`, `favorites`, `recent`, `workspace_styles`) plus generic fallbacks.
_Avoid_: plugin, runtime module

**Code Extension**:
Cozy Extension of kind `code`, built in the separate `cozy-extensions` repository. It runs in its own Studio-managed process and reaches Studio only through the versioned Extension API, with the permissions the user granted when enabling it (ADR 0016). It never sees Provider Secrets. Studio can install verified default workflows on first run, disabled (ADR 0019). Only the user can enable code.
_Avoid_: plugin, add-on, module

**Extension Source**:
Local folder or GitHub repository release feed where Studio finds Cozy Extensions. Many sources can be active at once.
_Avoid_: marketplace, registry server, pack path

**Workflow Module**:
Optional built-in workflow, such as Character Lab or Sprite Atlas, that the user can turn off in Settings → Extensions. Create and Styles are not modules. A turned-off module hides its workflows, loads none of its code, closes its API routes and rejects its new jobs; its jobs and images stay in their workspaces.
Each named workflow may also ship as a Workflow Extension, and an enabled extension replaces the module that has its recipe id (ADR 0019). The modules stay: removing them is deferred (2026-12-14).
_Avoid_: plugin, extension, feature flag

**Workflow Extension**:
Code Extension that contributes Create workflows through its manifest's `workflows` list (ADR 0019). Studio lists them, checks their params and specs and labels their images without starting its process; the process runs only to build a spec for an agent. One enabled extension owns each recipe id, and an enabled one replaces the built-in workflow with the same id.
_Avoid_: plugin workflow, workflow module

**Prompt Wizard**:
Optional workflow module (off by default) for reference image analysis and prompt preparation. A local agent (Claude Code, Codex, OpenCode, Ollama or manual exchange) writes the report; Cozy generates the images and files them in the `Prompt Wizard` workspace. Sessions and reports live in its own SQLite library, which keeps catalog ids instead of image copies. The Studio tab (`#prompt-wizard`) and `prompt-wizard.html` open the same library, and `wizard_*` MCP tools use it. Rules: `packages/prompt-wizard/AGENTS.md`.

**Wizard Chat**:
A Prompt Wizard conversation inside a project (ADR 0020). Each turn is one bounded agent run with scope `question`, `compose` or `variations`, and returns a short answer plus prompt and answer cards. Studio sends the recent turns with each request; no agent keeps a session.
_Avoid_: assistant, conversation agent

**Saved Prompt**:
A prompt kept on the Wizard's shelf (`saved_prompts`): text, format, style ids, tags and its source (chat, image, workflow). It replaces the per-session prompt archive as the one list of kept prompts.
_Avoid_: prompt archive, favorite prompt

**Prompt Service**:
The planned Studio core service that lets a workflow extension ask the Wizard's chat agent to write prompts (`ctx.prompts`, `host.prompts`, permission `prompts.request`). It requires a user action. Extension API 1.6.0 does not provide this service.
_Avoid_: Wizard API, extension-to-extension call

**Wildcard List**:
A named list of short entries that a prompt token picks from (ADR 0021). Its path is `category/name`, with folders allowed (`head/hair/cuts`); its id is `<source>:<path>`.
_Avoid_: wildcard file, keyword file

**Wildcard Entry**:
One keyword or short phrase of a Wildcard List, optionally weighted (`n::text`). An entry may hold tokens of its own.

**Wildcard Source**:
Where Wildcard Lists come from: a user Wildcard Collection (`user.<slug>`), an installed style pack (`files.wildcards`) or an enabled code extension (`contributes.wildcards`). A pack or extension source has the extension id. The user can turn a source off in Settings → Wildcards.

**Wildcard Collection**:
One user folder under `<Studio Data Folder>/Wildcards/`. Studio indexes its `.txt` files. Imports from Allowed import folders create new collections. A ZIP export preserves the lists and their collection metadata. An edit uses the file revision to prevent overwriting other changes and saves the previous file in Studio Trash. Save prompt as template appends one line to `templates/saved`.
_Avoid_: wildcard pack (packs are style packs)

**Wildcard Token**:
A reference to a list inside a prompt: `@{path}`, `@{source:path}`, `@{path=value}` when pinned, `@{path*2}` for several entries, `@{folder/*}` for a folder, and `@{$name=path}` with `@{$name}` for a pick that repeats. Create draws it as a chip. An inline `{a|b}` choice is plain text, not a token.

**Wildcard Pick**:
The entry Studio chose for one token in one job, stored in the job and the Cozy Recipe with the list hash and nesting depth.

**Prompt Template**:
A prompt that holds Wildcard Tokens; the recipe's `prompt` keeps it and `resolvedPrompt` keeps the text after picks. A Wildcard List whose entries are whole prompts made mostly of tokens is also a Prompt Template.
_Avoid_: recipe (it already means a workflow and the image recipe)

**Helper**:
A guide for writing prompts: an Agent Skills `SKILL.md` folder with a short Brief and recipe lines (ADR 0021). Its id is `<source>:<name>`; it comes from the user's `Helpers` folder, a style pack, a code extension or Studio's one core helper. Applied styles, the open workflow and the prompt's lists suggest helpers; nothing adds a helper's text to a prompt by itself.
_Avoid_: skill (in Studio a skill is an agent instruction package), guide pack
_Avoid_: skill, guide

**Piece**:
One element of an analyzed image (character, object, background or texture) with its own prompt and, optionally, a `box_2d` on the image. The agent proposes pieces; the user adds or removes them. Pieces the user added, or that already have images, survive a new analysis.
_Avoid_: layer, asset

**Technical Sheet**:
The part of a Prompt Wizard report about light (direction and elevation in degrees), camera (equivalent lens, aperture, angle, framing) and composition, each with its confidence.
_Avoid_: EXIF, metadata

**Measured / Estimated**:
Measured data comes from the browser's own pixel measure (`session.measured`: palette with real area, luma histogram). Everything an agent writes is estimated. The UI never presents an estimate as measured.

**Video Family**:
How a video prompt is written for a group of generators: cinematic prose, shot script or one motion sentence. A prompt keeps three intensities, each with ordered shots and an energy from 0 to 1, never seconds in the text. Cozy makes still images; a video prompt starts from the first frame.
_Avoid_: video format per generator

**Transferable Style**:
Eight style fields (color, light, camera, materials, aesthetic, subject treatment, atmosphere, rendering) rewritten to work on other images. It opens Cozy's style editor as a draft; nothing is saved without the editor.
_Avoid_: preset, style pack

**Codex Turn**:
One `codex app-server` turn executed by the backend for a local image task.
_Avoid_: generation step, rpc call

**Local Codex Session**:
Capability snapshot for the local Codex app-server route. ChatGPT HTTP has a separate sign-in and availability state; a connected session does not guarantee available quota.
_Avoid_: account status, API key session, remote auth

**App-Server Lifecycle**:
Backend supervision of `codex app-server`, including ensure reasons and the latest diagnostics.
_Avoid_: just process supervisor, websocket status

**Provider Boundary**:
Backend seam that gives each Generation Provider its own execution path while sharing local job, asset, metadata, log, and catalog contracts.
_Avoid_: multi-provider orchestrator, vendor switch, direct provider call

### Frontend seams

**Legacy Workspace Snapshot**:
Export-only JSON view derived from current Catalog Entries for users who need the former workspace snapshot shape.
_Avoid_: browser cache, import format, recovery source, durable catalog record

**Library Archive**:
Versioned ZIP of one Workspace's original images and catalog metadata, including tags, colors and collections. Import creates a new Workspace with new image and batch IDs. Only images with identical bytes and portable metadata share an entry on restore. That entry keeps all their collection memberships. Local paths, jobs and credentials are not portable.
_Avoid_: Legacy Workspace Snapshot, database backup, image-only download

**Organize Change**:
Workspace-scoped record of the image/tag and image/collection pairs changed by one organize command, with its UI or agent source. Studio keeps 20 records per Workspace and undoes the newest active change first.
_Avoid_: full catalog snapshot, inverse command built from current membership

**Local Studio Sync**:
Frontend seam that mirrors backend Job Summaries, logs, and live events while requesting scoped Image Catalog reconciliation.
_Avoid_: polling loop, ad-hoc refresh code

**Studio Event Revision**:
Monotonic position assigned to Studio state changes so reconnecting clients can detect missed events and reconcile a scoped snapshot.
_Avoid_: timestamp ordering, EventSource connection count, full record event

**Shell Activity Job**:
Compact shell-facing activity model derived from Job Summaries and live job events.
_Avoid_: full job payload in hot UI reads, queue-only job model, debug-only job row

**Catalog Operation Result**:
Frontend-visible result from an Image Catalog command, including counts, skipped items, warnings, and refresh scope.
_Avoid_: ignored mutation response, toast-only side effect, blind catalog refresh

**Catalog Render Budget**:
Frontend budget that caps how many Catalog Entries each hot catalog surface initially reads or renders.
_Avoid_: magic page size, gallery default limit, arbitrary load cap

**Catalog Card Action Surface**:
Frontend surface that decides when secondary Image Catalog card commands mount.
It keeps touch access and desktop hover or focus polish. It does not mount every command on every idle card.
_Avoid_: hidden per-card toolbar, always-mounted action row, tooltip farm

**Image Grid Geometry Budget**:
Frontend image-grid budget that reserves Catalog card geometry and gives initial-viewport thumbnails eager/high priority without eager-loading the full Catalog Page.
_Avoid_: blanket eager images, lazy LCP thumbnail, index-only image priority

**Route Preload Budget**:
Frontend routing budget that separates active navigation, idle route-shell preload, and explicit workflow hover/focus intent.
_Avoid_: preload every workflow, route import fan-out, hidden startup work

**Local Generation Run**:
Frontend seam that creates Persistent Jobs, waits for completion, and returns catalog-derived image results.
_Avoid_: inline job choreography, direct editor pipeline

**Studio Runtime**:
Frontend runtime adapter that resolves how the renderer reaches the local backend.
_Avoid_: readiness state, onboarding snapshot

**Studio Shell**:
Frontend seam that materializes navigation, overlays, Studio Runtime state, and Catalog Entry presentation into one renderable layout for the app shell.
_Avoid_: AppContent glue, root orchestrator

**Studio Readiness**:
Non-secret snapshot of local runtime and setup facts.
Its Codex diagnostics combine App-Server Lifecycle and Local Codex Session facts. Generation also checks the selected provider's availability; ChatGPT HTTP does not require the Codex runtime to be ready.
_Avoid_: simple health boolean, account check, deep diagnostic command

**Command Center**:
Shell controls for primary navigation, contextual workspace switching, global status, provider/runtime usage, queue awareness, and entry points to configuration or diagnostics.
_Avoid_: floating status panel, scattered global controls, dashboard-only command surface

**Demand-Mounted Surface**:
UI surface that mounts, fetches, animates, or renders expensive details only while visible or explicitly active.
_Avoid_: always-on panel, hidden live widget, background diagnostics view

**Settings Surface**:
Demand-mounted configuration surface that owns heavy Studio Settings, provider diagnostics, output-source, and maintenance hydration while the Command Center keeps compact status.
_Avoid_: shell-owned settings hydration, always-on settings fetch, toolbar settings detail

**Import Operation**:
Bounded import workflow for larger External Output Source imports, with progress, skipped-file reasons, path-safety checks, and final summary.
_Avoid_: browser-side directory copy, unscoped file scan, silent bulk import

**Storage Repair Plan**:
Read-only maintenance plan for storage repair work such as reference migration, orphan Catalog Entry cleanup, and thumbnail repair.
_Avoid_: direct repair command, secret-printing audit, destructive storage scan

## Relationships

- Each **Workspace** has exactly one **Library**, which owns its **Tags** and **Image Collections**. Deleting a Workspace moves its images to the trash and deletes its Tags and Image Collections. A moved image keeps its tags and leaves the collections of its old Workspace.
- The **Storage Folder Registry** holds the **Studio Data Folder** and the **Output Folders**; it is not a set of Libraries.
- An **Output Folder** stores new final images and exports without becoming a separate SQLite catalog. Each job captures its output root and layout; existing files stay under their original registered roots. While workspace is the first folder level, an image moved to another Workspace moves its file to that Workspace's folder, a Workspace rename moves its Workspace Folder, and Settings can move existing Output Folder images into their Workspace Folders and undo that move. Every file move goes through the **File Move Log**.
- Shared workflow categories drive discovery and preferences. Character views retain per-mode drafts within one workspace character. Native output background belongs to the Generation Task Spec, not a provider-specific task name.
- **Bootstrap Configuration** locates the initial **Studio Data Folder**, then **Studio Settings** become the editable source of truth.
- **Provider Secrets** live outside **Studio Settings**. Settings can show only availability or validation state.
- The **Studio Data Folder** and the **Output Folders** hold many **Local Assets**, which contribute **Catalog Entries** to the **Image Catalog**.
- An **External Output Source** can be discovered or registered, then imported as **Local Assets** before destructive or catalog operations.
- A **Catalog Page** contains many **Catalog Entries**.
- **Catalog Entry Detail** completes one compact Catalog Entry only when a caller explicitly needs full generation or diagnostic metadata.
- A **Persistent Job** on the Codex app-server route executes one or more **Codex Turns**. ChatGPT HTTP jobs do not create Codex turns or threads.
- A **Persistent Job** has one **Generation Task** and one **Generation Provider** selected through the **Provider Boundary**.
- **Persistent Job Intake** creates Persistent Jobs and checks the **Provider Capability Catalog** plus runtime preflight to keep Generation Task and Generation Provider policy explicit.
- A **Workflow Definition** produces a **Generation Task Spec** for a **Generation Task**.
- A **Workflow Catalog** exposes Workflow Definition metadata for navigation, scripts, and agents. The **Workflow Discovery Projection** is the query view over modules and aliases.
- An **Animation Frame Handoff** is dispatched and reconciled by the **Animation Sequence Run Coordinator**. The UI consumes an **Animation Sequence Run View**.
- **Workflow Provider Directives** can attach to a **Generation Task Spec** when structured workflow data is strong enough to compile a compact prompt safely.
- A **Generation Provider** compiles a **Generation Task Spec** into provider-specific execution.
- A **Compiled Provider Input** is derived from a **Generation Task Spec**. It can be much smaller than the stored spec.
- A **Provider Session Contract** supplies stable rules that do not need to be repeated in every **Compiled Provider Input**.
- The **Codex Product Runtime** powers interactive Codex jobs. The **Codex Automation Surface** supports non-interactive maintenance workflows.
- A **Style Search Projection** is derived from **Style Preset Manifests** and **Style Pack Manifests**.
- A **Style Pack Manifest** groups many **Style Preset Manifests** without owning all preset content inline.
- An **Extension Source** offers many **Cozy Extensions**. A style-pack extension carries one **Style Pack Manifest** (including its declarative presentation, editorial collection contributions, and optional component atlases) and its **Style Preset Manifests**. Studio merges them at runtime without hardcoding catalog entries.
- A **Workspace** has one **Workspace Style Scope**, which may be empty. It links by pack id, so it can name packs that are not installed; Studio then says so and keeps the link.
- A **Local Generation Run** creates one or more **Persistent Jobs** and returns their catalog-derived image results.
- **Local Studio Sync** mirrors **Persistent Jobs** and requests scoped **Image Catalog** reconciliation.
- **Local Studio Sync** uses **Studio Event Revisions** to detect missed changes and request scoped reconciliation.
- A **Shell Activity Job** is the shell-facing model for hot job reads. Full **Persistent Job** detail is loaded on demand.
- A **Catalog Operation Result** lets the shell show scoped command outcomes without treating every mutation as a blind full refresh.
- A **Catalog Render Budget** keeps hot **Catalog Page** reads bounded per surface.
- A **Catalog Card Action Surface** keeps secondary card commands available by intent instead of permanently mounted for every **Catalog Entry** card.
- An **Image Grid Geometry Budget** keeps first-viewport Catalog thumbnails discoverable while off-viewport images remain lazy.
- A **Route Preload Budget** lets the **Studio Shell** warm route surfaces by route and user intent without importing every **Workflow Definition** surface on Home.
- **Studio Shell** materializes **Studio Runtime**, navigation state, overlays, and **Catalog Entries** into the renderable app layout.
- **Studio Readiness** exposes **Studio Runtime**, **Studio Data Folder**, and Codex runtime diagnostics. Generation readiness is checked for the selected **Generation Provider**.
- The **Command Center** exposes global status and commands, while deeper configuration and diagnostics open from it.
- A **Demand-Mounted Surface** is opened from the **Command Center** or another explicit user action. The **Settings Surface** is the settings-specific demand-mounted surface.
- The **Provider Boundary** keeps ChatGPT HTTP and Codex app-server distinct. New jobs capture their selected route; a failed job never switches providers automatically.

## Example dialogue

> **Dev:** "When a generation finishes, do we render the **Catalog Entry** directly?"
> **Domain expert:** "Yes. The backend persists the **Catalog Entry**. **Local Studio Sync** refreshes the affected catalog scope. Then the grid materializes that entry directly."
>
> **Dev:** "So what actually blocks the user from generating?"
> **Domain expert:** "Backend and **Studio Data Folder** readiness matter, then the selected **Generation Provider** must be available. Codex runtime diagnostics do not block an authenticated ChatGPT HTTP job."

## Flagged ambiguities

- `CONTEXT.md` is glossary-only. System shape belongs in `docs/ARCHITECTURE.md`. Work rules belong in `AGENTS.md` and the relevant contributor guide.
- `AGENTS.md` guides repo work practices without duplicating the glossary in `CONTEXT.md`.
- **Legacy Workspace Snapshot** is export-only compatibility. It is not read, recovered, or stored as browser state.
- **Studio Settings** are not `.env.local`. Environment files are for **Bootstrap Configuration** and secrets that must exist before the app can load the Studio Data Folder.
- **Provider Secret** values must not be stored in the Image Catalog, job metadata, or SQLite-backed Studio Settings.
- **External Output Source** is not a second source of truth. Catalog operations belong to imported **Local Assets** in the Studio Data Folder or an Output Folder.
- **Studio Runtime** names the backend-resolution adapter. Readiness and onboarding status belong to **Studio Readiness**.
- **Command Center** does not mean putting every control in the toolbar. Global controls live there or open from there instead of floating separately.
- **Demand-Mounted Surface** is the default for heavy diagnostics, file views, activity panels, and visual effects that are not always visible.
- **Local Codex Session** is the app-server capability snapshot for the Codex CLI login (`codex login`). Studio shows the ChatGPT HTTP sign-in state separately. The phrase "account status" applies only to the compatibility endpoint `/api/codex/account`.
- **Provider Boundary** does not mean the product becomes a generic provider router. ChatGPT HTTP and Codex app-server keep separate captured execution paths behind backend adapters.
- **Generation Task** and **Generation Provider** are separate concepts. Task names do not encode provider names.
- **Provider Capability Catalog** is a registry of non-secret Provider Manifests, never a Provider Secret Store. Every level of provider (built-in, Custom Provider, provider extension) runs Generation Tasks through the same intake, queue and finalization.
- **Persistent Job Intake** can accept compatibility aliases. New durable policy must preserve the **Generation Task** / **Generation Provider** split.
- **Workflow Definition** means a declarative workflow module, not a React-only page or a prebuilt prompt string.
- **Workflow Discovery Projection** aliases help discovery. Aliases are not new **Workflow Definitions**.
- **Style Preset Manifest** preserves preset identity and editing locality. One edit must not risk a whole category in a giant pack file.
- **Style Search Projection** derives from manifests, not from visual runtime pack shortcuts.
- **Compiled Provider Input** is execution data, not the durable source of truth. The richer **Generation Task Spec** remains for traceability.
- **Provider Session Contract** contains stable rules only. Task-specific requirements belong in the **Generation Task Spec** and its **Compiled Provider Input**.
- **Codex Automation Surface** does not replace the **Codex Product Runtime** unless a future ADR changes the product architecture.
- **Library** means a Workspace's image set, never a folder. Code names (`libraries`, `library_id`, `libraryDir`, `/library/<id>/`, `STUDIO_LIBRARY_DIR`) keep the old word for storage folders. `workspaces.library_id` is unused.
