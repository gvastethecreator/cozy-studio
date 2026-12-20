# Upgrade from 0.3.0 to 1.0.0

Read this page before you update. It has steps [for people](#for-people) and a checklist [for agents](#for-agents). The [changelog](../CHANGELOG.md) says what is new.

The same steps apply to the beta, 1.0.0-beta.1. Studio 0.3.0 does not offer a prerelease, so install the beta [by hand](#update-a-portable-zip). Once you run the beta, Studio offers 1.0.0 like any update: see [Update from the beta](#update-from-the-beta).

Two things are different this time:

- **Back up first.** 1.0.0 updates the database. Studio 0.3.0 opens the updated database without refusing it, but that is not supported. To go back, you need your backup.
- **A Git checkout cannot update itself.** The public repository history was replaced once. Follow [Update a Git checkout](#update-a-git-checkout).

## For people

### Find your install type

- **Portable ZIP:** your folder has a launcher named `Cozy Studio.bat`, `Cozy Studio.command` or `Cozy Studio.sh`, and an `app` folder.
- **Git checkout:** you cloned the repository and start it with `bun run dev` or `bun run studio`.

### Back up

1. Note the Studio data folder (**Settings → Data folder & imports**) and the images folder (**Settings → Files & naming**).
2. Finish any Animation Sequence or Sprite Atlas runs in the old version. Finish or cancel your jobs, then close Studio. Copy files only while Studio is closed.
3. Copy these folders to another place. [Platform support](PLATFORMS.md#default-paths) lists the macOS and Linux paths.

| What                                        | Portable ZIP on Windows                | Git checkout on Windows                                                           |
| ------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------- |
| Library database, references and thumbnails | `Cozy Studio Library`, beside `app`    | `%LOCALAPPDATA%\Cozy Studio\Library`, or the `STUDIO_LIBRARY_DIR` in `.env.local` |
| Style packs and sign-in                     | `%LOCALAPPDATA%\Cozy Studio`           | `%LOCALAPPDATA%\Cozy Studio`                                                      |
| Images                                      | `Pictures\Cozy Studio`, or your folder | `Pictures\Cozy Studio`, or your folder                                            |
| Local settings                              | `app\.env.local`                       | `.env.local`                                                                      |

The Library export in Settings is not a full backup: it saves one workspace.

For a default Git checkout on Windows, in PowerShell:

```powershell
$backup = "$HOME\cozy-backup-0.3.0"
Copy-Item -Recurse "$env:LOCALAPPDATA\Cozy Studio" "$backup\app-data"
Copy-Item -Recurse "$([Environment]::GetFolderPath('MyPictures'))\Cozy Studio" "$backup\images"
Copy-Item .env.local "$backup\env.local"
```

The backup holds your sign-in. Keep it private.

### Update a portable ZIP

1. Back up.
2. Open **Settings → Help & updates**, check for updates and select the update. For the beta, skip this: 0.3.0 does not offer it. Use the steps by hand below.
3. Studio restarts with the new `app` folder. It keeps the old one as `app.previous`.

If the update in Settings fails, or to install the beta, update by hand:

1. Close Studio.
2. Download the ZIP for your system from [Releases](https://github.com/gvastethecreator/cozy-studio/releases) and check its SHA-256. The [first-run steps](PLATFORMS.md#releases-and-updates) apply to a browser download.
3. In your Studio folder, rename `app` to `app.0.3.0`.
4. Extract the new ZIP somewhere else, and move its `Cozy Studio/app` folder into your Studio folder.
5. Copy `app.0.3.0/.env.local` into the new `app` folder.
6. Start Studio with the same launcher as before.

Keep your Studio folder and `Cozy Studio Library` where they are.

If you moved or copied your Studio folder with 0.3.0, it may still have been using the data folder at the old path. 1.0.0 opens the data folder beside `app` again. When the old one is still there, Studio shows both with their number of images and asks which one to use. When the path that 0.3.0 saved is not there, Studio repairs the folder beside `app` on its own. It asks first only when the drive or share of that path is not connected.

The first start after an update can take a few minutes with a large Library, while Studio backs up and updates the database. The page shows the step. A 0.3.0 page that waits for the restart keeps waiting, and reloads after about five minutes to show the progress itself. See [move or copy a Studio data folder](PLATFORMS.md#move-or-copy-a-studio-data-folder).

### Update a Git checkout

In **Settings → Help & updates**, Studio 0.3.0 shows one of these messages and does not update:

- `Save or commit local changes and untracked files before updating.`
- `Local commits differ from the update target: <number> commits are not in it. Review the repository before updating.`

The second message appears even if you made no commits. `git pull` also fails, with `Not possible to fast-forward` or `refusing to merge unrelated histories`. **Do not merge the two histories.**

Back up, close Studio, and run these commands in your checkout. `origin` must be the public repository (`git remote -v`).

```bash
git config core.longpaths true      # Windows only
git fetch origin                    # reports a "forced update"
git log --oneline 431fe41d..HEAD    # your own commits; empty means none
git status --short                  # your own changes
git branch backup/before-1.0        # keeps your commits and the old history
```

`431fe41d` is the last commit of the old public history.

If you have your own `.grok/config.toml`, copy it somewhere else now. The new version has a file at that path and replaces it without a warning.

If `git status` listed anything, save it:

```bash
git stash push --include-untracked -m before-1.0
```

Move to the new history:

```bash
git switch main
git reset --hard origin/main
git fetch --tags --force origin     # the old release tags move too
bun install --frozen-lockfile
```

Then bring back your work, only for what you had:

```bash
git cherry-pick 431fe41d..backup/before-1.0   # your own commits
git stash pop                                 # your own changes
```

Either command can stop with a conflict, because the files changed a lot. A stash that does not apply stays in `git stash list`.

`.env.local` is ignored by Git, so these commands leave it as it is. The Studio data folder is outside the checkout by default. Start Studio with `bun run studio` or `bun run dev`.

If you prefer not to touch the old checkout, clone again into a new folder, copy `.env.local` into it, and run `bun install`. Then point any [MCP registration](agents/mcp.md#register-the-server) that names the old folder to the new one.

### What changes on the first start

- Studio copies the database to `.studio/state/pre-migration/` and then updates it. The first start can take longer on a large Library.
- A Default workspace that you never renamed is now named **Outputs**.
- Your language, Agent access and other saved choices stay.
- New installations turn on tagging, the Library details panel and result thumbnails on the right. Cozy Organizer is available separately in **Settings → Extensions**.
- **Keep your workflows** offers named workflows that were on before the update. Studio respects earlier opt-outs. When upgrading directly from 0.3.0, it checks earlier jobs, images and runs for Sprite Atlas, Animation Sequence, Character Lab and Cinematic Storyboard if it has no saved choice for them.
- Choose the workflows to keep and review their permissions. Enable the selection only if you trust it. **Not now** defers the review. **Don’t ask again** dismisses the remaining offer. You keep your Library, jobs and recipes either way.
- A missing download can wait until you reconnect. Completed choices are saved separately. Return to **Create → Workflow → Add workflows** for missing copies or **Settings → Extensions** for installed ones.
- **Settings → Maintenance** can offer to move old input files into one place. Nothing moves until you select it.

### Check after the update

1. **Settings → Updates** shows 1.0.0, or 1.0.0-beta.1 for the beta.
2. Each workspace shows the same number of images, and an image opens.
3. **Settings → Providers** shows your providers. Sign in again if a provider asks.
4. **Settings → Styles** lists your style packs.
5. **Settings → Generation & output** shows the same images folder.

If Studio does not start, see [Troubleshooting](TROUBLESHOOTING.md#studio-does-not-start-after-an-update).

### Recover earlier runs

When you first enable the official Animation Sequence or Sprite Atlas extension, Studio backs up the old runs and verifies a copy for the extension. The originals stay in place. Check that the runs open in the right workspace before discarding any backup.

- **Where to look.** Studio keeps the original workspace if it exists. Otherwise it uses the workspace shared by all referenced images, or the default workspace if there is no single match. Prepared runs without a workspace or jobs open as drafts in the default workspace.
- **Missing images.** Studio lists the affected runs and still enables the extension. Open each run and reattach the missing images after restoring them from Trash, or choose replacements.
- **Work in progress.** Wait for jobs to finish. If Studio reports an unfinished old run, [restore the previous app and data together](#go-back-to-030), finish the run there and take a fresh backup before upgrading again.
- **Incomplete copy.** Check the selected Library and workspace, files saved outside the run folder and older runs in the output folder. Restore missing files and the original folder layout from backup. Retry enabling the extension.
- **Conflicting or unverified copies.** Keep both versions and the backup. Compare the originals with the backup and resolve differences before retrying. Do not overwrite one copy with the other.

### Go back to 0.3.0

Close Studio. Save a separate copy of the updated data, including new extension runs. Restore the matching app and data backup together. The old version cannot pick up changes made to the extension copies.

- **Portable ZIP:** rename `app` to `app.1.0.0`, rename `app.previous` (or `app.0.3.0`) to `app`, then replace `Cozy Studio Library` with your backup. Keep the changed copy until you are sure.
- **Git checkout:** save new changes, then run `git reset --hard backup/before-1.0` and `bun install --frozen-lockfile`. Replace the Studio data folder with your backup.

Images made after the update stay in the images folder, but the restored Library does not list them.

### Update from the beta

When 1.0.0 is out, **Settings → Updates** offers it to 1.0.0-beta.1 like any update: back up, then select the update. Studio offers only stable releases, so a stable installation never sees a beta. The beta and 1.0.0 use the same data folder. A Git checkout updates from the same page.

## Database changes

0.3.0 uses schema version 25. 1.0.0 uses version 47. The migrations add data; they do not delete images.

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

## Extensions and style packs

- A style pack installed with 0.3.0 loads in 1.0.0. You do not need to remove or install it again.
- A newer release of a pack can add its own collections, names and icons. Update it in **Settings → Styles**.
- Code extensions use a versioned Extension API. Install compatible releases only. On a fresh installation, Studio can download starter workflows for your review. They stay off until you approve them. Cozy Organizer is an optional separate install.
- Pack authors: a pack declares its own collections and presentation in its manifest. See [architecture](ARCHITECTURE.md).

## For agents

### Stop and ask the user

- Before you choose where the backup goes.
- When jobs are queued or running. Do not update with `force`.
- When the checkout has its own commits or uncommitted changes. Show them first.
- When `git cherry-pick` or `git stash pop` has a conflict.
- When a check below does not match.
- Before you delete anything, including `app.previous`, `app.0.3.0`, `backup/before-1.0` or a stash.
- Leave workflow downloads, permission review and enablement to the user. If a run copy is blocked, report the reason and follow [Recover earlier runs](#recover-earlier-runs).

### Do not touch

- The Studio data folder and the images folder, except to copy them.
- The values in `.env.local`, or any sign-in file. Do not print them.
- Agent access, provider settings and import folders. The user sets these.

### Checklist

1. **Find the install type.** `app/portable.json` means portable; `.git` means a checkout.
   Check: you can name one of the two.
2. **Record the state.** Call `studio_status`, then `studio_workspaces`, and `studio_catalog` once for each workspace.
   Check: you wrote down `server.dataFolder`, the image totals and that no job is queued or running.
3. **Stop Studio.** Ask the user to close it, or stop the process that you started, by its PID.
   Check: `curl -s http://127.0.0.1:17223/api/health` fails to connect. Use the port in `.env.local` if it differs.
4. **Back up** the folders in [Back up](#back-up).
   Check: the copy of the data folder has `.studio/studio.sqlite`, and it has the same file count as the source.
5. **Update.**
   - Portable: follow [Update a portable ZIP](#update-a-portable-zip). If that update fails, use the manual steps.
   - Checkout: follow [Update a Git checkout](#update-a-git-checkout) in order.
     Check: `git status -sb` starts with `## main...origin/main` and shows no `ahead` or `behind`.
6. **Start Studio**, with the same command or launcher as before.
   Check: `GET /api/health` returns `ok: true` and `storage.schemaVersion: 47`.
7. **Reload the MCP connection** in your client. The old bridge process runs the old code.
   Check: `studio_status` answers and `server.dataFolder` is the same as in step 2.
8. **Compare.** Repeat step 2.
   Check: the image totals match, and `.studio/state/pre-migration/` holds one `schema-v25` copy.

## MCP changes since 0.3.0

[Studio MCP](agents/mcp.md) lists the built-in tools. Enabled extensions add their own tools at runtime.

### New tools

| Access       | Tools                                                                                                                                                                                                                                                                                     |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read only    | `studio_comfy`, `studio_wildcards`, `studio_helpers`, `studio_preview_collection_folders`, `studio_image`, `studio_library_health`, `studio_find_duplicates`, `studio_suggest_groups`, `studio_style_mixes`, `studio_preview_rename`, `studio_output_sources`, `studio_extension_runtime` |
| Organize     | `studio_save_wildcards`, `studio_import_wildcards`, `studio_add_starter_wildcards`, `studio_save_prompt_template`, `studio_set_appearance`, `studio_create_workspace`, `studio_restore_images`, `studio_request_extension_runtime`, `studio_request_comfy_setup`                          |
| Full control | `studio_set_collection_folders`, `studio_move_images`, `studio_rename_images`, `studio_undo_rename`, `studio_import_from_source`                                                                                                                                                          |

The `organizer_` tools come from the Cozy Organizer extension and exist only while it is on.

A browser agent in the open Studio page also gets page tools (`page_state`, `page_navigate`, `page_show_library`, `page_select_images`, `page_open_image`, `page_insert_wildcard`). Enabled extensions can add page actions that open a view with context.

### Changed tools

| Tool                                                        | Change                                                                                                                                                                                                                 |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `studio_status`                                             | `chatgptUsage` is replaced by `usage`, one entry for each provider that reports usage. ChatGPT details are under `detail`                                                                                              |
| `studio_catalog`                                            | New: `semantic`, `favorite`, `scope`, `origin`, `source_id`, `wildcard`, `color`; `sort` adds `deleted_desc` and `color`                                                                                               |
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

Agents use the tools, not raw HTTP, except for the [allowed routes](agents/mcp.md#agent-http-routes). Built-in run and depth routes have been retired. Use the enabled workflow’s declared tools or its Create editor. `GET /api/providers/chatgpt/usage` now answers in the common shape of `GET /api/providers/:id/usage`.

New route families, most of them for the Studio interface only:

`/api/agents/connect`, `/api/auth/google/credentials`, `/api/catalog/{ids,semantic,rename,recipe,collection-folders}`, `/api/catalog/commands/{move,rename,apply-collection-folders,undo-file-moves}`, `/api/comfy/*`, `/api/ext/*`, `/api/ext-host/*`, `/api/extensions/default-workflows*`, `/api/helpers*`, `/api/maintenance/{inputs,library/growth}`, `/api/mcp/{status,extension-tools}`, `/api/providers/custom*`, `/api/providers/secrets`, `/api/providers/:id/secrets/:slot`, `/api/providers/antigravity/{login,refresh}`, `/api/references/drafts`, `/api/styles/mixes*`, `/api/system/pick-folder`, `/api/updates/showcase`, `/api/wildcards*`, `/api/workspaces/{order,:id/appearance}`.
