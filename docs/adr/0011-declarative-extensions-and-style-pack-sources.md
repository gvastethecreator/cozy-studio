# ADR 0011: Declarative extensions and style pack sources

## Status

Accepted. Amended by [ADR 0016](0016-code-extensions.md): a Cozy Extension can now also be of kind `code`. Amended by [ADR 0019](0019-workflow-extensions.md): named workflows are now workflow extensions, and no optional built-in module remains. The **Workflow modules** section below is historical. Amended by [ADR 0025](0025-pack-store-and-gifts.md): signed packs from an optional store.

## Decision

Cozy Extensions are installed content packages, separate from the application bundle.

- A **Cozy Extension** is a versioned content package. It contains data files and images only. It never contains code that Studio runs. This keeps the Provider Capability Catalog rule: providers are not runtime plugins.
- The first and only extension kind is `style-pack`. Other declarative kinds, such as workflow content, can come later under the same rules.
- Each extension has an `extension.json` manifest. The validated schema and compatibility contract live in [extensions.ts](../../packages/shared/src/extensions.ts); use them when authoring a package.
- Extension ids use a `publisher.name` namespace. A preset's global id is `<extensionId>/<presetId>`, so two extensions can never collide.
- Studio reads extensions from **Extension Sources**. A source is either a local folder or a GitHub repository that publishes extensions as release assets. Studio supports many sources at once. Supported sources are:
  - the public `cozy-styles` repository,
  - a private repository for work in progress,
  - local folders for authoring, read in place without install.
- A private source needs a GitHub token. The token follows the Provider Secret rules. It never goes into Studio Settings, SQLite, logs or catalog metadata.
- A private pack hub is a remote source that serves the same release index and GitHub-shaped release routes under `<hub>/gh`, behind a password. The user enters the hub link and password in Settings → Styles & workflows. Studio checks the password against the hub, then stores both in a private file next to its sign-in tokens, under the same Provider Secret rules. A hub's cards layer may carry only each style's main card; Studio serves a missing card from the style's thumbnail.
- Installing an extension verifies every sha256, then writes the whole extension in one atomic step to the extension store of the Studio install. A failed or partial download leaves the previous version in place.
- The local style admin can build one saved pack and send its data-only archive to `POST /api/extensions/install-local`. Studio validates paths, sizes, manifests, compatibility and references, reuses the installer and refreshes the backend catalog. It retains the previous folder until catalog and runtime readback checks pass, restoring it if those checks fail. The admin also reads the installed runtime back to verify its content. This authoring action needs no release and does not write to the distribution repository; the Studio frontend loads the updated catalog after reload.
- The backend lists installed extensions and serves their data. The frontend loads styles at runtime through `services/studio-api/`, not from generated modules in the bundle.
- Studio ships no style packs and carries no knowledge of concrete style packs, editorial collections, pack categories, pack icons/themes, or private projects. The user installs packs from Extension Sources. For local authoring, `STUDIO_EXTENSION_SOURCES` points Studio at a folder of built extensions.
- A new Studio with no style pack installs one default pack by itself when a configured source marks an entry with `default: true` in `index.json` (or when `STUDIO_DEFAULT_STYLE_PACK` names an explicit extension id). A marker in the install folder records the offer, so a removed default pack stays removed.
- An `index.json` entry with `unlisted: true` is a release for the people who already have it, such as a retired pack. Studio offers its updates to them and leaves it out of the lists, **Install all** and the agent tools for everyone else.
- The page asks for pack files with the installed version in the address (`?v=1.1.0`). Browsers keep these files for an hour, so an updated pack needs a new address to show at once.
- A style pack may copy presets from other packs. `stylePack.copiedFrom` maps each copy to its source pack and preset, and Studio hides a copy while its source pack is installed, so a style never shows twice. A copy also records its source category, so style collections resolve it as its source preset; its collection share counts copies per source pack, and Studio drops those counts while that pack is installed.
- Style collections and pack presentation metadata are declarative extension data, never hardcoded in Studio. Each pack's `stylePack` manifest may declare its `icon` (from Studio's generic icon vocabulary), `accent` (from Studio's generic accent palette), `displayOrder`, `displayTitle`, `categoryDisplayNames`, `categoryIcons`, `presetThumbnailPrefixes`, `collectionFamilies`, `collections` (the collections and entries that pack contributes), and optional declarative `files.components` and `files.wildcards` data ([ADR 0021](0021-wildcards-and-helpers.md)). Studio merges declarative collections across installed packs at runtime and owns only the personal scopes (`my_styles`, `favorites`, `recent`, `workspace_styles`) plus generic fallbacks. A pack whose `stylePack.project` names a project is a Project Style Pack: Studio lists it under Projects instead of a collection, and suggests it to workspaces whose name holds that project name; the user confirms the link, and a link never adds a style to a generation.
- `stylePack.tags`, repeated in `preview.json`, lists the words that identify a pack in style search. `preview.json` and `index.json` entries may also include a generic `icon` name so the pack browser can render an icon before install. Studio searches pack tags as tags of every preset in the pack, so a pack tag ranks below a preset-name match and above a DNA match, and the pack browser shows them in the pack's details.
- The card generator lives with the style content. It creates cards through Studio's job API, so the Generation Providers stay in Studio.
- Third-party extensions are out of scope for now. Before they are allowed, extensions need signing and a trust decision in the UI.

### Workflow modules (historical)

Every workflow except `default` is an optional built-in module. Default includes optional style tools; styled generations keep the core `styles` contract. Examples of optional modules are Character Lab, Sprite Atlas, Animation Sequence and Camera Angles.

- A module is Studio code. It ships and is versioned with the app. It is not a Cozy Extension and is never downloaded.
- Settings → Styles & workflows lists modules next to installed extensions, and the user can turn each module on or off.
- A disabled module is unavailable in navigation and new job intake. Backend guards enforce module availability. Existing jobs and assets stay in their workspaces.
- A module can start off (`defaultOff` in `packages/shared/src/workflowModules.ts`). Studio decides that first state once and never overrides a later choice.
- A module declares its API prefixes in `apiPrefixes`. Its routes return 404 `workflow_module_disabled` while it is off. Code extensions declare their own MCP tools.
- Turning a module off keeps its data.
- `workflow-content` is not a supported extension kind. Adding one requires a separate content contract and validation; it must not introduce executable code.
- Workflows written by third parties would need extensions that run code. That needs its own ADR with signing, sandboxing and a stable API.

## Consequences

- Style authoring (manifests, specs, briefs, curation reviews, editorial collections, category display names, pack icons/themes/ordering and tools) lives in the private `cozy-styles-dev` repository. The public `cozy-styles` repository holds only released packs.
- `cozy-studio` remains strictly catalog-agnostic: it contains no hardcoded catalog pack IDs, editorial collections, pack category display names, or private project names, enforced by an automated check in `bun run check`.
- Card images never go into git. Lossless originals stay in a local backup. The working copies are WebP q85. Approved cards ship as release assets: first as internal releases of `cozy-styles-dev`, later as public releases. A release is cut when a pack is ready, not after every card wave.
- Tests must use synthetic installed-extension fixtures instead of assuming real catalog packs or fixed global pack/preset counts.
- Removing style content from the app does not authorize a Git history rewrite; that remains a separate operation requiring explicit approval.
