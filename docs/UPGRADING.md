# Upgrade to 1.0.0-beta.2

From 1.0.0-beta.1 or 0.3.0, install beta 2 by hand. Neither version offers beta 2 on the Releases channel. See [Update from the beta](#update-from-the-beta) for later updates.

Read the [changelog](../CHANGELOG.md) and the steps [for people](#for-people) or [for agents](#for-agents) before you start.

- **Back up first.** Beta 2 updates the database to schema 50. To go back, restore the old app and its matching data.
- **Keep your old checkout.** The public history changes again for beta 2. A checkout of beta 1 cannot fast-forward. Follow [Update a Git checkout](#update-a-git-checkout).

## For people

### Find your install type

- **Portable ZIP:** your folder has a launcher named `Cozy Studio.bat`, `Cozy Studio.command` or `Cozy Studio.sh`, and an `app` folder.
- **Git checkout:** you cloned the repository and start it with `bun run dev` or `bun run studio`.

### Back up

1. Note the Studio data folder (**Settings → Library → Data folder & discovery** in beta 1, **Settings → Data folder & imports** in 0.3.0) and all output folders (**Settings → Generation & output**, or **Files & naming** in 0.3.0). Include custom extension folders and registered output sources in the backup.
2. Finish or cancel all waiting and running jobs. Close Studio. Stop the server too. Copy files only while Studio is stopped.
3. Copy these folders to another place. [Platform support](PLATFORMS.md#default-paths) lists the macOS and Linux paths.

| What                                        | Portable ZIP on Windows                | Git checkout on Windows                                                           |
| ------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------- |
| Library database, references and thumbnails | `Cozy Studio Library`, beside `app`    | `%LOCALAPPDATA%\Cozy Studio\Library`, or the `STUDIO_LIBRARY_DIR` in `.env.local` |
| Extensions, style packs and sign-in         | `%LOCALAPPDATA%\Cozy Studio`           | `%LOCALAPPDATA%\Cozy Studio`                                                      |
| Images                                      | `Pictures\Cozy Studio`, or your folder | `Pictures\Cozy Studio`, or your folder                                            |
| Local settings                              | `app\.env.local`                       | `.env.local`                                                                      |

A waiting job can run automatically after a restart or restore if Studio recognizes the queue. If Studio cannot verify the previous queue after an upgrade, restore or temporary file cleanup, it puts pending jobs in **Jobs → To review**. Check for existing results first. Use **Resume** for a recoverable result. Otherwise, if you still need the image, choose **Mark as failed** and then **Retry**. A new request may cost money.

A workspace ZIP saves originals, attached models, tags, collections and portable settings. Back up the Library folder for jobs, your styles, mixes, helpers and wildcards. Keep the other folders above too. Extension projects, chats and plans live in `ExtensionData` under the Studio app data folder. The JSON metadata export is for reading only.

For a default Git checkout on Windows, in PowerShell:

```powershell
$ErrorActionPreference = 'Stop'
$backup = Join-Path $HOME ("cozy-backup-" + (Get-Date -Format yyyyMMdd-HHmmss))
New-Item -ItemType Directory -Path $backup
Copy-Item -Recurse -Force "$env:LOCALAPPDATA\Cozy Studio" "$backup\app-data"
Copy-Item -Recurse -Force "$([Environment]::GetFolderPath('MyPictures'))\Cozy Studio" "$backup\images"
if (Test-Path .env.local) { Copy-Item .env.local "$backup\env.local" }
```

The backup can contain sign-in data. Keep it private. Copy any non-default folders separately.

### Update a portable ZIP

1. [Back up](#back-up) and keep Studio stopped. If your Library, extensions or output folders are inside `app`, stop here. Check [portable paths](PLATFORMS.md#releases-and-updates) before you change anything.
2. Download your system’s ZIP and `SHA256SUMS` from the [beta 2 release](https://github.com/gvastethecreator/cozy-studio/releases/tag/v1.0.0-beta.2). Compare the ZIP’s SHA-256 with its entry. Stop on any mismatch. Follow the [file preparation steps](PLATFORMS.md#releases-and-updates) for your system. Wait until step 5 to launch Studio.
3. Extract the ZIP elsewhere. Check that it contains `Cozy Studio/app`. In your original Studio folder, rename `app` to `app.beta1` (or `app.0.3.0`). Stop if that name is already in use.
4. Move only the new `app` folder into your original Studio folder. If the old app had a `.env.local`, copy it into the new `app` without displaying its contents.
5. Keep `Cozy Studio Library` where it is. Start Studio with the original launcher.

If you moved or copied your Studio folder with 0.3.0, it may still have been using the data folder at the old path. Beta 2 opens the data folder beside `app` again. When the old one is still there, Studio shows both with their number of images and asks which one to use. When the path that 0.3.0 saved is not there, Studio repairs the folder beside `app` on its own. It asks first only when the drive or share of that path is not connected.

The first start after an update can take a few minutes with a large Library, while Studio backs up and updates the database. The page shows the step. See [move or copy a Studio data folder](PLATFORMS.md#move-or-copy-a-studio-data-folder).

### Update a Git checkout

The last public commit before the second history replacement is `98e58cf41` (`98e58cf4109c5b569af1060a9454a12ac6117bb5`). Beta 1 is `148e9084`. The new history has no common ancestor with it. Do not pull, merge unrelated histories, force-fetch tags or reset your old checkout.

On **Commits on main**, beta 1 may say **Update available** and report thousands of local commits on an untouched checkout. The update button stays disabled because the histories diverged. Check your own changes with the commands below.

[Back up](#back-up) and stop Studio. Use PowerShell in the old checkout. Run one command at a time and stop on any error. Check that `origin` points to the public Cozy Studio repository. Keep remote credentials private.

```powershell
git status --short --branch
git rev-parse HEAD
git log --oneline 148e9084..HEAD   # beta 1 only
```

For beta 1, the last command lists the commits above the release. `3bc59ce2` and `30922e3e` move the project site. `98e58cf41` removes contributor notes. Check any other commits for local work. Skip it for 0.3.0. If the branch, commit or local changes differ from the release, review them before proceeding. Leave all local work in the old checkout.

After beta 2 is published, use a new sibling folder. Stop if the destination already exists. Use Bun 1.5.0 for beta 2.

```powershell
$old = (Get-Location).Path
$new = Join-Path (Split-Path $old -Parent) 'cozy-studio-beta2'
if (Test-Path -LiteralPath $new) { throw 'Choose an unused folder' }
git clone --branch v1.0.0-beta.2 https://github.com/gvastethecreator/cozy-studio.git $new
Set-Location -LiteralPath $new
git switch -c main
git branch --set-upstream-to=origin/main main
git rev-parse HEAD 'v1.0.0-beta.2^{commit}'
git merge-base --is-ancestor HEAD origin/main
if ($LASTEXITCODE -ne 0) { throw 'Unexpected release history' }
git status --short --branch
if ((bun --version) -ne '1.5.0') { throw 'Use Bun 1.5.0' }
```

The two hashes must match. The ancestry check must exit with code 0. A later `origin/main` can put you behind. Stop if you are ahead, have local changes or see a different Bun version.

Install dependencies in the new checkout. If the old checkout has `.env.local`, copy it privately. Have the user confirm that relative paths still resolve to the same data, images and extensions before starting.

```powershell
bun install --frozen-lockfile
if (Test-Path "$old/.env.local") { Copy-Item "$old/.env.local" .env.local }
```

After you confirm the paths, start Studio.

```powershell
bun run studio
```

Point any [MCP registration](mcp/contract.md#register-the-server) that uses the old folder to the new one. Keep the old checkout for rollback. Review local edits separately before porting them.

### What changes on the first start

- Studio copies the database to `.studio/state/pre-migration/` and then updates it. The first start can take longer on a large Library.
- A Default workspace that you never renamed is now named **Outputs**.
- Your language, Agent access and other saved choices stay.
- New installations turn on tagging, the Library details panel and result thumbnails on the right. Cozy Organizer is available separately in **Settings → Extensions**.
- Only **Default** and **Styles** are built in. Install **Prompt Wizard** separately from the official catalog in **Settings → Extensions**, even if you used it in beta 1.
- **Keep your workflows** offers named workflows that were on before the update. Studio respects earlier opt-outs. When upgrading directly from 0.3.0, it checks earlier jobs, images and runs for Sprite Atlas, Animation Sequence, Character Lab and Cinematic Storyboard if it has no saved choice for them.
- Choose the workflows to keep and review their permissions. Enable the selection only if you trust it. **Not now** defers the review. **Don’t ask again** dismisses the remaining offer. You keep your Library, jobs and recipes either way.
- A missing download can wait until you reconnect. Completed choices are saved separately. Return to **Create → Workflow → Add workflows** for missing copies or **Settings → Extensions** for installed ones.
- **Settings → Maintenance** can offer to move old input files into one place. Nothing moves until you select it.

### Check after the update

1. **Settings → Version & help** shows 1.0.0-beta.2.
2. Each workspace shows the same number of images, and an image opens.
3. **Settings → Providers** shows your providers. Sign in again if a provider asks.
4. **Settings → Styles** lists your style packs.
5. **Settings → Folders & names** shows the same images folder.
6. Open an old recipe. If its extension is missing or off, **Get** or **Enable** opens Settings for review. Check any controls Studio could not restore.

If Studio does not start, see [Troubleshooting](TROUBLESHOOTING.md#studio-does-not-start-after-an-update).

### Recover earlier runs

When you first enable the official Animation Sequence or Sprite Atlas extension, Studio backs up the old runs and verifies a copy for the extension. This happens on enablement, separately from the database update. The originals stay in place. Check that the runs open in the right workspace before discarding any backup.

- **Where to look.** Studio keeps the original workspace if it exists. Otherwise it uses the workspace shared by all referenced images, or the default workspace if there is no single match. Prepared runs without a workspace or jobs open as drafts in the default workspace.
- **Missing images.** Studio can find Library images across workspaces and in registered output folders. It marks missing images in the copy, lists the affected run IDs and still enables the extension. Open each run and reattach the missing images after restoring them from Trash, or choose replacements.
- **Work in progress.** Wait for jobs to finish. If Studio reports an unfinished old run, [restore the previous app and data together](#go-back-to-the-previous-version), finish the run there and take a fresh backup before upgrading again.
- **Finished exports.** Leave each original GIF, atlas PNG and JSON manifest in its original output folder. A renamed folder or a file in Trash can prevent the copy. If an earlier attempt failed, try enabling the extension again. Open Create, choose the workflow and select the run by name and date.
  - **Animation Sequence.** Select **Download GIF**. If the file was omitted, use **Export GIF** to make a new one.
  - **Sprite Atlas.** Open **Details** and download both **PNG** and **JSON**. The downloaded PNG may be called `atlas.png` while the original manifest still names the old file. Rename the downloaded PNG to match `atlas.file` in the JSON before using the pair. If either file was omitted, select **Compose atlas**.
  - Studio copies the file it finds at the path saved for the run. It cannot tell if someone edited or replaced that file later. A new export may differ slightly from the original. Keep the backup until you have checked each result.
- **Other external paths.** Studio stops if another run file points outside its folder. Keep the files in place. [Go back to the previous version](#go-back-to-the-previous-version) to recover the run.
- **Missing run files.** Check the selected Library and workspace. Restore missing files at their original locations from the matching backup and retry enabling the extension.
- **Conflicting or unverified copies.** Keep both versions and the backup. Compare the originals with the backup and resolve differences before retrying. Do not overwrite one copy with the other.

### Go back to the previous version

Stop Studio. Keep a separate copy of the updated data, including new extension runs. Restore the matching app and data backup together. Never open the updated database with the old app.

- **Portable ZIP.** Keep the new `app` under a different name. Rename `app.beta1` or `app.0.3.0` back to `app`.
- **Git checkout.** Return to the untouched old checkout and its Bun version (1.4.5 for beta 1). Restore the previous MCP registration.

Keep the updated folders separate. Restore the full backed-up folders to their original paths, including images, extension data and settings. Copying over the updated folders can leave newer files behind. The restored Library does not list newer images or changes to extension runs. Keep the newer files.

### Update from the beta

- **Beta 1** checks only for stable releases on **Releases**. To get beta 2, use the [manual ZIP steps](#update-a-portable-zip) or [new checkout](#update-a-git-checkout). Beta 1 can detect stable 1.0.0 when available.
- **Beta 2** offers newer betas and stable releases in **Settings → Version & help** on **Releases**. Back up before installing. Once you install a stable version, Studio offers only stable releases.
- Git checkouts default to **Commits on main**. Select **Releases (recommended)** to follow published versions. Both channels require a clean `main` and a fast-forward.

## Database changes

Beta 2 upgrades schema 47 (beta 1) or 25 (0.3.0) to 50. Studio saves a copy in `.studio/state/pre-migration/` first. The migrations do not delete images.

| Version | Change                                                  |
| ------- | ------------------------------------------------------- |
| 26      | ChatGPT credit charges                                  |
| 27      | Workspace order                                         |
| 28      | Jobs with several outputs                               |
| 29, 30  | Image origin and the path a trashed image came from     |
| 31, 32  | Workspace colors and emoji; the Default name is Outputs |
| 33, 34  | Import index; the workspace name of a trashed image     |
| 35      | Saved style mixes                                       |
| 36, 37  | Workspace and collection folders, and the file move log |
| 38      | Image colors                                            |
| 39      | Custom providers                                        |
| 40      | Image titles                                            |
| 41      | Wildcard usage                                          |
| 42      | Input Store                                             |
| 43, 44  | Content identity of images and imports                  |
| 45      | Inputs reserved by drafts                               |
| 46      | Workflow output captures                                |
| 47      | Faster Library reads                                    |
| 48      | Recent styles for each workspace                        |
| 49      | 3D model attachments for Library images                 |
| 50      | Undo moves between workspaces                           |

## Extensions and style packs

- To search by meaning or image, install and enable **Image Search** in Settings → Extensions. Open the search control in the Library. A fresh setup shows the sources and sizes before any download. Each workspace keeps its own index.
- The first use copies the previous index into extension storage. Studio keeps the original next to the database. The extension verifies and reuses the existing download. Disabling the extension hides the control. Duplicate checks and groups from stored vectors still work.
- If verification fails, download a fresh copy. After confirming the replacement works, close Studio. To reclaim about 481 MB per old Windows x64 installation, remove only the obsolete download folder under `semantic` in Studio’s app data. Keep any installation still in use. Leave the Library and its database files intact.

- A style pack installed with 0.3.0 loads in beta 2. You do not need to remove or install it again.
- A newer release of a pack can add its own collections, names and icons. Update it in **Settings → Styles**.
- Beta 2 uses Extension API 1.44.0. The official code catalog stays at `index-api-1.38.json`. Install compatible releases only. On a fresh installation, Studio can download starter workflows for your review. They stay off until you approve them. Cozy Organizer is an optional separate install.
- Pack authors: a pack declares its own collections and presentation in its manifest. See [architecture](ARCHITECTURE.md).

## For agents

### Stop and ask the user

- Before you choose where the backup goes.
- When jobs are queued or running. Do not update with `force`.
- When the checkout has its own commits or uncommitted changes. Show them first.
- When a data path would change or a destination already exists.
- When a check below does not match.
- Before you delete anything, including an old app, checkout or backup.
- Leave workflow downloads, permission review and enablement to the user. If a run copy is blocked, report the reason and follow [Recover earlier runs](#recover-earlier-runs).

### Do not touch

- The Studio data folder and the images folder, except to copy them.
- The contents of `.env.local` or sign-in files. Copy them privately without reading or editing the values.
- Agent access, provider settings and import folders. The user sets these.

### Checklist

1. **Find the install type.** `app/portable.json` means portable; `.git` means a checkout.
   Check: you can name one of the two.
2. **Record the state.** Call `studio_status`, then `studio_workspaces`, and `studio_catalog` once for each workspace.
   Record the installed version, `server.origin`, `server.dataFolder`, workspace totals and the output paths. Confirm no job is queued or running.
3. **Stop Studio.** Ask the user to stop it or stop the server you started by its PID. Confirm that `GET /api/health` at the recorded origin no longer connects.
4. **Back up** the [actual folders](#back-up). Check file counts and the copy of `.studio/studio.sqlite`.
5. **Install beta 2 manually.** Follow [Update a portable ZIP](#update-a-portable-zip) or [Update a Git checkout](#update-a-git-checkout). Stop before the launch step until the user has confirmed the paths.
6. **Start once** with the launcher or command in that procedure. Wait for startup to finish. Confirm `GET /api/health` returns `ok: true` and `storage.schemaVersion: 50`. Check the [installed version and folders](#check-after-the-update).
7. **Reload the MCP connection.** Call `studio_status` and compare `server.dataFolder` with step 2 before any write. Repeat the workspace counts. Check for a new `*-schema-v47.sqlite` backup (or `*-schema-v25.sqlite` from 0.3.0) in `.studio/state/pre-migration/`.
8. **Check workflows with the user.** Call `studio_recipes` to check installed owners, `enabled` and `mcp`. The user reviews and enables extensions. For Animation Sequence and Sprite Atlas, check `runOperations`. If available, list saved runs with `studio_plan_run` using only `workspaceId` and `recipeId`. Otherwise, ask the user to open the runs in Create. Report missing runs or images and keep both backups.

## MCP changes since 0.3.0

[Studio MCP](mcp/contract.md) lists the built-in tools. Enabled extensions add their own tools at runtime.

### New tools

| Access       | Tools                                                                                                                                                                                                                                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Read only    | `studio_comfy`, `studio_wildcards`, `studio_helpers`, `studio_preview_collection_folders`, `studio_image`, `studio_library_health`, `studio_find_duplicates`, `studio_suggest_groups`, `studio_style_mixes`, `studio_preview_rename`, `studio_output_sources`, `studio_extension_runtime`, `studio_recent_styles`, `studio_plan_run` |
| Organize     | `studio_save_wildcards`, `studio_import_wildcards`, `studio_add_starter_wildcards`, `studio_save_prompt_template`, `studio_set_appearance`, `studio_create_workspace`, `studio_restore_images`, `studio_request_extension_runtime`, `studio_request_comfy_setup`                                                                     |
| Full control | `studio_set_collection_folders`, `studio_move_images`, `studio_undo_move`, `studio_rename_images`, `studio_undo_rename`, `studio_import_from_source`, `studio_run`, `studio_clear_recent_styles`                                                                                                                                     |

The `organizer_` tools come from the Cozy Organizer extension and exist only while it is on.

A browser agent in the open Studio page also gets page tools (`page_state`, `page_navigate`, `page_show_library`, `page_select_images`, `page_open_image`, `page_insert_wildcard`). Enabled extensions can add page actions that open a view with context.

### Changed tools

| Tool                                                        | Change                                                                                                                                                                                                                 |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `studio_status`                                             | `chatgptUsage` is replaced by `usage`, one entry for each provider that reports usage. ChatGPT details are under `detail`                                                                                              |
| `studio_catalog`                                            | New: `ranked`, `favorite`, `scope`, `origin`, `source_id`, `wildcard`, `color`; `sort` adds `deleted_desc` and `color`                                                                                                 |
| `studio_generate`, `studio_plan_generation`                 | New: `outputBackground`, `maskReferenceId`, `workflowControls`, `googleOptions`, `antigravityOptions`, `providerOptions`, `wildcards`; more `aspectRatio` and `imageSize` values; `outputFormat` adds `png` and `jpeg` |
| `studio_generate`                                           | New: `expectedProviderApprovalId`, for extension providers                                                                                                                                                             |
| `studio_import_reference`, `studio_import_reference_file`   | New: `preservePng`. An image the workspace already has is not imported twice                                                                                                                                           |
| `studio_save_smart_collection`                              | New rule field: `color`                                                                                                                                                                                                |
| `studio_update_settings`                                    | Use an enabled workflow ID or view alias for startup. The old `disabledWorkflowModules` setting is no longer editable.                                                                                                 |
| `studio_providers`                                          | Adds models, live usage, custom and extension providers                                                                                                                                                                |
| `studio_recipes`                                            | Lists one row per ID, including disabled extensions. Inspect `enabled`, `mcp`, the schema and provider requirements before planning.                                                                                   |
| `studio_batch`, `studio_job`                                | Add credit and provider details                                                                                                                                                                                        |
| `studio_find_styles`, `studio_onboarding`, `studio_updates` | Add helpers, the guided setup steps and release notes                                                                                                                                                                  |
| `studio_organize_images`                                    | With collection folders on, it can move the files of the images it organizes                                                                                                                                           |

### Settings keys

Agents can now also change `autoTagGenerated`, `createThumbnailPosition`, `wildcards.enabled`, `wildcards.disabledSources`, `wildcards.batchMode`, `helpers.disabled`, `helpers.pinned`, `duplicateImports.sameWorkspace`, `duplicateImports.otherWorkspace` and `duplicateImports.trash`.

`libraryDetailsPanel` and `onboardingProgress` are new saved settings that agents read but do not change.

### HTTP routes

Agents use the tools, not raw HTTP, except for the [allowed routes](mcp/contract.md#agent-http-routes). Built-in run and depth routes have been retired. Use the enabled workflow’s declared tools or its Create editor. `GET /api/providers/chatgpt/usage` now answers in the common shape of `GET /api/providers/:id/usage`.

New route families, most of them for the Studio interface only:

`/api/agents/connect`, `/api/auth/google/credentials`, `/api/catalog/{ids,ranked,rename,recipe,collection-folders}`, `/api/catalog/commands/{move,rename,apply-collection-folders,undo-file-moves}`, `/api/comfy/*`, `/api/ext/*`, `/api/ext-host/*`, `/api/extensions/default-workflows*`, `/api/helpers*`, `/api/maintenance/{inputs,library/growth}`, `/api/mcp/{status,extension-tools}`, `/api/providers/custom*`, `/api/providers/secrets`, `/api/providers/:id/secrets/:slot`, `/api/providers/antigravity/{login,refresh}`, `/api/references/drafts`, `/api/styles/mixes*`, `/api/system/pick-folder`, `/api/updates/showcase`, `/api/wildcards*`, `/api/workspaces/{order,:id/appearance}`.
