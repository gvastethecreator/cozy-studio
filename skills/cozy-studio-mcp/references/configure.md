# Configure Studio

## Agent access

The user sets Agent access (MCP) in Settings > Agents. Studio reads it on every call, so a change applies to the next call. All local MCP clients share it. `studio_status` returns `mcpAccess` and `mcpAccessLabel`. Each level adds tools to the level before it:

- Off (`off`): no Studio tool. Every call returns 403. `studio_guide` still works.
- Read only (`read`), the default: every read tool, including `studio_plan_generation` and `studio_find_styles`.
- Organize (`organize`): adds `studio_organize_images`, `studio_undo_organize`, `studio_save_smart_collection`, `studio_set_appearance`, `studio_create_workspace`, `studio_import_wildcards`, `studio_save_wildcards`, `studio_add_starter_wildcards`, `studio_save_prompt_template`, `studio_restore_images`, `studio_request_extension_runtime` and `studio_request_comfy_setup`, plus the plan tools of Organizer while it is on. These change tags, manual collection membership, saved Smart Collection rules, workspace and tag colors, create empty workspaces, import user collections, add the starter lists, save user lists and templates, restore images from the Trash, or ask the user to approve a download. They never delete images, move them to the Trash or to another workspace, and never use provider usage.
- Full control (`write`): adds `studio_run`, `studio_clear_recent_styles`, `studio_set_workspace_styles`, `studio_set_collection_folders`, `studio_generate`, `studio_retry_batch`, `studio_cancel`, `studio_import_reference`, `studio_import_reference_file`, `studio_import_from_source`, `studio_move_images`, `studio_undo_move`, `studio_rename_images`, `studio_undo_rename`, `studio_update_settings`, `studio_install_extension`, `studio_remove_extension` and `studio_apply_update`.

Rules:

- Before a task, compare `mcpAccessLabel` with the level the task needs. Ask the user for the lowest level that works: Organize to organize images; Full control to generate, import, move images between workspaces, change settings, manage packs or update Studio.
- A 403 returns `access` (the current level) and `required`. Tell the user to set `required` at Settings > Agents > Agent access (MCP).
- No tool changes Agent access or Allowed import folders.
- To connect another agent, send the user to Settings > Agents: it shows the command, or the lines for the settings file, of each common agent with this installation's paths. The user runs it.

## Workflow access

Read `studio_recipes` for installed owners. Only the user can get, trust, enable or disable code extensions. In WebMCP, `page_navigate {view: "settings", settingsSection: "extensions"}` opens the right section. Wait for the user's choice and refresh the listing. Changing the startup workflow never enables code. Old module switches are no longer editable.

## Change settings

`studio_update_settings` needs Full control. It accepts only these fields. Any other field rejects the whole call with `Invalid tool arguments`. The user sees each field at the Settings path in brackets.

- `language`: `en` or `es`. [General > Language] A new Library takes the first supported browser language on first open. An explicit setting wins even before that.
- `preferredWorkflow`: use `default` or an enabled extension workflow's `id` or view alias from `studio_recipes`. Only the user can enable an extension in Settings. [General > Startup workflow]
- `defaultStyleIntensity`: 0.1 to 1, the `strength` of styles that do not set one. [Styles > New style defaults]
- `defaultStyleReferenceMode`: `preserve` or `reinterpret`. [Styles > New style defaults]
- `intentionalStylesV1`: `true` or `false`. It picks the style compiler: see [styles-and-packs.md](styles-and-packs.md). [Styles > New style defaults]
- `outputOrganization.subfolderTokens`: up to 6 of `workspace`, `date`, `provider`, `model`, `recipe` and `workflow`, in folder order. The list replaces the saved list. `[]` means no subfolders. [Folders & names > Subfolders & file names]
- `outputOrganization.fileNameTemplate`: up to 120 characters, without `< > : " / \ | ? *`. Tokens: `{date}`, `{time}`, `{timestamp}`, `{timestampUtc}`, `{generation}`, `{workspace}`, `{workflow}`, `{provider}`, `{model}`, `{job}`, `{jobId}`, `{recipe}`, `{prompt}` and `{style}`. The default is `{timestampUtc}_{generation}_{style}_{prompt}`. [Folders & names > Subfolders & file names]
- `createThumbnailPosition`: `right` (default) or `below`: a column right of the main image in Create, or a row under it. [Appearance > Panel layout]
- `notifyOnUpdates`: `true` or `false`. When true, Studio checks for updates every hour while it is visible. [Version & help > Updates]
- `giftPacks`: `true` (default) or `false`. When true, the status bar shows an open gift pack when there is one. The setting exists only when this Studio has a gift address. [Styles > Gifts and store]
- `storeLinks`: `true` (default) or `false`. Shows the links to the pack store in the Packs menu, at the end of Discover and in an empty style search. It never hides My packs. The setting exists only when this Studio has a pack store. [Styles > Gifts and store]
- `updateChannel`: `commits` or `releases`. A Git checkout defaults to Commits; portable installs always use Releases. Read `studio_updates.channel` for the effective channel. [Version & help > Updates]
- `autoTagGenerated`: `true` or `false`. When true, new images without filing get tags from their workflow, styles, literal picks from wildcard lists with `tags: true` and the workspace tags their prompt names. Studio keeps up to eight distinct tags. No model call. [Library > Tag new images automatically]
- `duplicateImports.sameWorkspace`: `link` (default, skip the file and link to the image the workspace has) or `import` (copy it anyway; Trash restores then also go ahead next to a live copy). [Library > Repeated files]
- `duplicateImports.otherWorkspace`: `import` (default, copy it and name the other image) or `skip` (leave the file out). [Library > Repeated files]
- `duplicateImports.trash`: `restore` (default, bring the archived image back) or `import` (copy the file again). [Library > Repeated files]
- `wildcards.enabled`: `true` or `false`. Shows the `@` menu in prompts; tokens resolve either way. [Wildcards & helpers > Wildcards]
- `wildcards.disabledSources`: wildcard source ids from `studio_wildcards` to leave out of menus and prompts. The list replaces the saved list. [Wildcards & helpers > Wildcard lists]
- `wildcards.batchMode`: `perImage` (default, one pick per image) or `perBatch` (one pick for the whole batch), for jobs that do not name a mode. [Wildcards & helpers > Wildcards]
- `helpers.disabled`: helper ids from `studio_helpers` that never apply; reading one answers `helper_disabled`. The list replaces the saved list. [Wildcards & helpers > Helpers]
- `helpers.pinned`: up to 10 helper ids that come first for every prompt and every caller. The list replaces the saved list. [Wildcards & helpers > Helpers]

1. Read the current values.
   - Call `studio_settings`.
   - Done when you have the saved value of each field the user wants to change.

2. Send the change.
   - Send only the fields the user asked to change. In `outputOrganization`, send only the subfield that changes.
   - For a list field, send the whole new list.
   - Done when the call returns the saved settings.

3. Report.
   - Tell the user the saved values. Output settings apply to new images only. Existing files keep their names and folders.
   - Done when the user knows each value that changed.

## Providers and models

- Check `isDefault` in `studio_providers` for the Create default. On a new installation with ChatGPT signed out, the first image provider the user connects becomes the default unless they chose one. Studio never chooses Codex automatically.
- `studio_generate` and `studio_plan_generation` use `providerId: "chatgpt"` unless the call sets another provider. They do not read the Settings default provider. [SKILL.md](../SKILL.md) says when to use `codex`.
- Read `neonCatalogSource`, `neonModels` and `neonVisionModels` on Neon in `studio_providers`. A built-in list cannot confirm access. Report the `locked` reason if present. Neon also needs a branch address. The user can save both fields and check the connection in Settings. Server variables `NEON_AI_GATEWAY_TOKEN` and `NEON_AI_GATEWAY_BASE_URL` take priority. Never request either value in chat.
- `studio_providers` shows each provider's readiness, available models, default model, Google Nano Banana model capabilities (`googleModels`), and live Antigravity quota without secret values. Use a provider that it shows as ready. Status `off` means that a ComfyUI provider is set up but its ComfyUI does not answer: ask the user to start it (Start ComfyUI in Create), or see `studio_comfy`. Status `incomplete` means that its ComfyUI answers but lacks a model file, a node or a newer version that the workflow's defaults need, so jobs can fail: ask the user to set it up in Create, which lists what is missing. Custom providers that the user added have `origin: "custom"` and an id such as `custom.local-flux`. A `kind: "comfy-workflow"` provider runs one ComfyUI workflow; its `workflowInputs` say what Studio can set (no `width` and `height`: the workflow keeps its own size; `inputImage`: send one reference image). Its `workflowControls` are extra inputs the user shows in Create (key, label, type, default): pass values as `workflowControls` in `studio_plan_generation` and `studio_generate`, only for keys it lists; leave one out to keep its default. Their `features` say which workflows they run (see `requires` in `studio_recipes`); a custom provider runs workflows only after its first finished job (`tested`). Their `costEstimate` is the user's own price per image, or null when they declared none: say so instead of guessing a price. Only the user adds, edits or removes them and turns their features on, in Settings.
- To use another model, set `model` on that one `studio_generate` call. Do not change a default. `chatgpt` takes `gpt-image-2.6-flare`, `gpt-image-2.6-sunburst`, `gpt-image-2.5-flare`, `gpt-image-2.5-sunburst` or `gpt-image-2`. The 2.6 names request static-image aliases; a generic reported model does not confirm the exact variant. `codex` takes a Codex model. `google` takes a Gemini image model ID (such as `gemini-nano-banana-3`). `antigravity` takes a model ID from `studio_providers` (and optional `antigravityOptions: {reasoningEffort}`). `neon` takes an unlocked model from `neonModels` in `studio_recipes`. A `custom.<slug>` provider takes one of its `models`. Omit `model` for other providers; they use their Settings default and reject that field.

## Local ComfyUI

`studio_comfy` reads ComfyUI with Read only access and spends nothing: the running server, detected installs, presets from enabled extensions, each ComfyUI provider's missing model files and nodes, the model download the user started (`download`) and the pending `setupRequest`.

1. Check before you generate.
   - Call `studio_comfy`. Use a provider whose `code` is `ready`. A preset with `minVramGb: 0` has no measured VRAM minimum. Do not infer a hardware match.
   - Done when one provider is ready, or you know what is missing.

2. Tell the user what is missing; do not fix it yourself.
   - For a `choice` control in `studio_providers`, pass one exact string from the same provider’s `workflowChoices[key]` in `studio_comfy`, including any listed subfolder. Leave it out for the workflow default. Planning is offline. If execution rejects a stale selection, read the list again.
   - If `server.state` is `not_found` or you get `comfy_not_running` and `launcher` is null, ask the user to open ComfyUI. Otherwise use the enabled launcher's tools. With ComfyUI Starters, read `comfyui_status {}` first; `failure.reason` says why the last start did not work. Full control allows `comfyui_start { installId?, profile? }` (default, lowvram or cpu; leave `profile` out to use the one the user saved). On `user_action_required`, ask the user to click Allow in Settings > Extensions or Create for `grant` (the start continues by itself), or Launch in Comfy Desktop for `desktop`. Wait for their action. Check status after a timeout. If the returned URL differs from the saved provider URL, ask the user to check Settings > Providers before generating. Use `comfyui_stop { handle }` only for a server you started. Leave attached and previously running servers alone.
   - `comfy_models_missing`: name each file, its folder and its size from `missingModels`, and flag `commercial: false`. With Organize access, offer to ask for the download: `studio_request_comfy_setup` with `{ providerId, note? }`. Studio shows the request in Settings > Providers; the user reviews the folder, size, licenses and free space and clicks Download. No tool downloads models. Follow progress with `studio_comfy` (`download.state` `running`, then `done`, `failed` with `error.code`, or `cancelled`); a `mismatch` error means the file did not match its pin and Studio deleted its partial file.
   - If Studio finds neither a server nor an installation, check whether the user already has a custom location or URL. For a new installation, offer the [official Comfy Desktop download](https://comfy.org/download). On Windows, only after the user explicitly approves installing Comfy Desktop, you may run `winget install -e --id Comfy.ComfyUI-Desktop`. Let the user finish setup and launch the build. Check `studio_comfy` again before proposing a new install. This approval covers only the desktop app. The user still installs and enables any code extension and approves model downloads in Studio.
   - `comfy_nodes_missing`: the user installs the node pack in ComfyUI.
   - No ComfyUI provider yet: name a fitting preset from `presets` (a preset with `issues` cannot be added). The user downloads it in Create > provider menu > ComfyUI models, which adds the provider too, or you ask with `studio_request_comfy_setup` and `{ extensionId, presetId, note? }`: the user adds it and confirms its download from the request card. When `presets` is empty, the user can install and turn on an extension that has presets in Settings > Extensions; no tool installs a code extension.
   - Done when the user says the server, files or provider are in place, and `studio_comfy` shows `ready`.

3. Generate with `studio_generate` and the provider's `custom.<slug>` id, as in [generate-and-compare.md](generate-and-compare.md). A local ComfyUI job costs nothing. The first image after a model change can take a minute while ComfyUI loads the model.

## Key-based providers

Some providers need an API key: fal, Neon, OpenAI, Replicate, Google and xAI. The user saves it in **Settings → Providers** (**Add key** on the provider), or sets a variable such as `OPENAI_API_KEY`, `FAL_KEY`, `REPLICATE_API_TOKEN`, `GOOGLE_API_KEY` or `XAI_API_KEY` in `.env.local`. The Providers section of `docs/USER_GUIDE.md` lists each provider's variables. No tool reads or writes a key.

1. Ask the user to add the key (**Leave user-only actions to the user**).
   - A key saved in Settings works at once.
   - Studio reads `.env.local` only when it starts. After an `.env.local` change, ask the user to restart Studio.
   - Done when the user says the key is in place.

2. Check the provider.
   - With a shell in the checkout, run `bun run providers:preflight -- --provider=<id>`. It reports readiness, such as `canAttempt=true`, and never prints values. Without a shell, call `studio_providers`.
   - Done when the provider is ready, or you told the user what is still missing.

## Only the user

Agents cannot do these. Tell the user where to do them.

| Action                                                            | Where                                                                                     |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Sign in or out (ChatGPT, xAI, Google, Antigravity)                | Settings > Providers                                                                      |
| Default provider, model defaults, execution settings              | Settings > Providers                                                                      |
| Output directory                                                  | Settings > Folders & names > Output folder                                                |
| Data folder, import folders                                       | Settings > Library                                                                        |
| Rename or recolor tags and collections                            | Settings > Library > Tags & collections                                                   |
| Export or import a workspace as a ZIP                             | Settings > Workspaces                                                                     |
| Rename or delete a workspace                                      | Settings > Workspaces. The default workspace cannot be deleted.                           |
| Agent access, Allowed import folders                              | Settings > Agents                                                                         |
| Add a ComfyUI provider from a preset, add ComfyUI model files     | Create > provider menu > ComfyUI models, or Settings > Providers                          |
| Storage cleanup, thumbnail repair, log cleanup, delete everything | Settings > Maintenance                                                                    |
| Review duplicates and move selected copies to the Trash           | Settings > Maintenance > Exact copies > Find                                              |
| Move images to the Trash                                          | Select them in the Library, then **Move to Trash**, or **Move to Trash** in an image menu |
| Delete images permanently                                         | **Trash** in the navigation rail, select images, then **Delete permanently**              |
| Empty the Trash of every workspace                                | Settings > Maintenance > Trash > Empty, or **Empty Trash** in the Trash                   |
| Private pack hub password                                         | Settings > Styles > Style packs                                                           |
| Provider keys                                                     | Settings > Providers > **Add key**, or `.env.local` and a restart                         |
| Ports, Studio data folder, pack sources, worker limits            | `.env.local`, then restart Studio                                                         |

Removing a style pack and applying an app update are agent tools, but they need the user's agreement first: see [SKILL.md](../SKILL.md).

### ComfyUI model workflows

Use `studio_comfy` to check the preset and provider. For missing nodes, the user installs the pack version in the preset guide and restarts ComfyUI. For fixed model files, the user registers the listed folders and places the files at the exact relative paths. Gated files require the user's own access. Check again before submitting.

Choose a provider with `model_output` and the enabled workflow in `studio_generate`. Use `model_generate` with one Library image in `referenceIds`. The prompt may be empty. Check `studio_job` with detail for the preview and model or rejection reason. Read the attachment with `studio_image`.
