# Styles and packs

Studio compiles `styles` on the server with the same functions and Settings as the Studio UI.

## Find styles

1. Search.
   - Call `studio_find_styles` with `q` (matches preset id, name, display name and category), `packId` (one pack) or both. `limit` is 1 to 50, default 20. There is no offset: narrow `q` or `packId` to see more.
   - `packId` is the style pack id (`stylePack.id` in the manifest from `studio_extensions`). It can differ from the extension id.
   - Each result has `packId`, `presetId`, `name`, `category`, `hasIntentionalPolicy` and `summary` (up to 160 characters of the preset's aesthetic). A copied preset is left out while its source pack is installed, so each style shows once.
   - Results carry no images. The user sees previews in the Studio style catalog.
   - A style may add `helperIds` (helpers written for it), `useWhen`, `avoidWhen` and `examples` (the pack's own notes), and the result may add `helpers` hints. Read a helper before writing prompts for that style: see [wildcards-and-helpers.md](wildcards-and-helpers.md#helpers).
   - Add `workspaceId` to put the styles linked to that workspace's project first, with `inWorkspaceStyles: true`. `studio_workspaces` shows the links as `styleScope`. Linked styles are a suggestion; `studio_generate` applies only the `styles` you pass.
   - Done when you have the `packId` and `presetId` of each preset to use.

2. Check the compiler.
   - Call `studio_settings`. `intentionalStylesV1` picks the compiler: `false` (the default) runs the legacy compiler, `true` runs Intentional styles.
   - With Intentional styles on, use only presets with `hasIntentionalPolicy: true`.
   - Done when every chosen preset fits the active compiler.

## Link styles to a workspace

Read `studio_recent_styles` with `workspaceId` for available `{packId, presetId}` pairs among the last 20 distinct styles, newest first. Applying a style in Create or queuing a generation counts. Previewing and planning do not. Only on request, call `studio_clear_recent_styles` with the same `workspaceId` to forget this history, including missing presets. This keeps favorites, links and drafts.

1. Call `studio_set_workspace_styles` with `workspaceId` and `styles`: each item is a whole pack `{packId}`, one category `{packId, category}` (the `category` from `studio_find_styles`) or one preset `{packId, presetId}`. `[]` unlinks all. It replaces the list and needs Full control.
2. The user usually sets these links in Studio. Ask before you change links they made.
3. Done when `studio_workspaces` returns the new `styleScope`.

## Apply styles

Pass `styles` to `studio_generate` or `studio_plan_generation`:

- `styles: [{packId, presetId, strength?}]`, one to five presets. `strength` is 0.1 to 1. It defaults to the Settings style intensity (`defaultStyleIntensity`, 0.75 unless the user changed it). For a baseline without style, leave `styles` out.
- `styles` runs the styles workflow. Leave `recipeId` out.
- `styleMode` sets how styles treat `referenceIds`. It defaults to the Settings `defaultStyleReferenceMode`, `preserve` unless the user changed it.

| `styleMode`   | Legacy compiler                                                   | Intentional styles                                               |
| ------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| `preserve`    | Keeps the layout of the references. No effect without references. | Needs `referenceIds`. Without them, the call returns 400.        |
| `reinterpret` | Restages the references. No effect without references.            | Restages the references.                                         |
| `generate`    | Runs as `preserve`.                                               | Ignores the references. Use it when there are no `referenceIds`. |

For open choices or paid credits preview the styled call with `studio_plan_generation`. Its `styles` field gives `compiler`, `mode` and `issues`, and `providerPrompt` shows the compiled prompt. The built-in OpenAI Images API uses pack-supplied descriptions for artist names in style fields. Keep the user’s text and wildcard picks unchanged. A moderation refusal ends the job. Never reword or switch providers automatically.

| Error                                                                               | Action                                                                                                                                                                      |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Style <packId>/<presetId> is not installed. Find presets with studio_find_styles.` | Use ids from `studio_find_styles`.                                                                                                                                          |
| `styles uses the styles workflow. Leave recipeId out.`                              | Remove `recipeId`.                                                                                                                                                          |
| `Pass styles instead of compiled style fields.`                                     | Remove compiled fields, such as `selectedStyles` or `compilerVersion`, from `recipeParams`.                                                                                 |
| 400 with `issues`, code `PRESERVATION_NEEDS_CONTENT_REFERENCE`                      | Add a reference, or set `styleMode: "generate"`.                                                                                                                            |
| 400 with `issues`, code `PERMISSION_REQUIRED`                                       | A material or accent style needs `styleTargets.materialTarget` or `styleTargets.accent`: ask the user what it covers. In `preserve`, switch to `generate` or `reinterpret`. |
| 400 with `issues`, code `STRUCTURE_LOCK_CONFLICT`                                   | A camera or layout style cannot preserve a reference. Use `reinterpret` or `generate`.                                                                                      |
| 400 with `issues`, code `UNMIGRATED_PRESET`                                         | Replace the presets it names with presets that have `hasIntentionalPolicy: true`, or ask the user about the Intentional styles setting.                                     |
| `The selected styles have no visual fields to apply.`                               | Choose other presets.                                                                                                                                                       |
| `Style pack <packId> cannot be read: ... Reinstall extension <id>.`                 | Reinstall that pack (see below).                                                                                                                                            |

`studio_user_styles` lists the user's saved styles. `styles` cannot use them yet; the user applies them in the Studio UI.

`studio_style_mixes` lists the style mixes the user saved in the Studio style panel. To reuse one, pass its enabled slots as `styles` (`packId`, `presetId`, `strength`; at most 5). Field controls and avoid rules in a mix apply only in the Studio UI. A slot whose pack is no longer installed fails in `studio_plan_generation`: tell the user which style is missing.

## Read pack data

- `studio_extensions` lists installed packs: their manifests, `installedLayers`, `origins` (per extension id: `{from: "download" | "local", folder}`) and `invalid` folders with their issues.
- `studio_extension_json` with `{extensionId, path}` reads one JSON file of a pack. `path` is relative and ends in `.json`.
- A pack that ships wildcard lists names them in `files.wildcards`. Read them with `studio_wildcards`, which ranks them for the styles you apply: see [wildcards-and-helpers.md](wildcards-and-helpers.md).

## Install, update and remove packs

These tools need Full control access.

1. List published packs.
   - Call `studio_available_extensions`. Each source has `id`, `label`, `extensions` and `error`. Check `bytes`, `id`, `version`, `installedVersion`, `installedLayers` and `updateAvailable`. Skip `kind: "code"` for pack installation. Only the user installs code. A retired pack appears only when the user has it, so its updates still arrive.
   - A private source needs a GitHub token or a hub password. The user sets these secrets.
   - Done when you have the `sourceId` (the source `id`) and `extensionId` (the extension `id`) of each pack the user wants.

2. Install or update.
   - Call `studio_install_extension` with `{sourceId, extensionId, layers?}`. Installing a pack with `updateAvailable` updates it.
   - The only layer is `cards` (full-quality preview cards). Pass `layers: ["cards"]` to add cards and `layers: []` for none. Without `layers`, the call keeps the layers already installed.
   - The call can take up to 120 seconds. After a timeout, check `studio_extensions` before you retry.
   - Studio verifies every download and writes the pack in one step. A failed install keeps the previous version.
   - A code extension (`kind: "code"`) returns 403 `user_action_required` for install and remove. Tell the user to do it in Settings > Extensions, where they approve what it may do.
   - Done when `studio_extensions` lists the pack at the new version and `studio_find_styles` with its `stylePack.id` as `packId` returns presets.

3. Remove.
   - `studio_remove_extension` with `{extensionId}` deletes a downloaded pack and its layers from disk. Built-in and local packs cannot be removed. Follow **Ask before destructive steps** in [SKILL.md](../SKILL.md).
   - A new Studio with no packs installs the source's default starter pack once (the entry marked `default: true` in `index.json`, or `STUDIO_DEFAULT_STYLE_PACK`). After the user removes it, it stays removed.
   - Done when `studio_extensions` no longer lists the pack.

### Packs from the store and gifts

Most Studios have no pack store. When this one does:

- `studio_available_extensions` has a source `store` with the packs that the person already has. Install one with `sourceId: "store"`, only when they ask. Read its `error`: signing in is for the person, in Settings > Styles > Discover.
- `studio_gift` reads the open gift, a free pack that waits in the status bar for a time. Tell the person about it when they ask for new styles. They open it there. Install it with the returned `sourceId` and `extensionId` only when they ask you to.
- `code` `occupied` means that something else in this Studio has the same identifier. Nothing was replaced. Tell the person; do not remove the other one yourself.
- An answer with `installing` means that the download goes on. Check `studio_extensions` later.
- Never ask for a code, an email or a link from an email, and never buy. Give the person the way in Studio.

## Author styles

Studio does not author style content and is strictly catalog-agnostic (`docs/adr/0011-declarative-extensions-and-style-pack-sources.md` in the Studio checkout). Presets, style DNA, cards, editorial collections, category display names, pack icons/themes and pack builds live in the private `cozy-styles-dev` repository, next to the Studio checkout. When you have that repository, start at its `curation/agent-kit/START-HERE.md` and follow it. Without it, tell the user that style authoring needs that repository. Do not add style content or pack-specific catalog data to the Studio checkout.
