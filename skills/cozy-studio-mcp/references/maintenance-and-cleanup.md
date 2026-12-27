# Maintenance and cleanup

Agent Library and storage maintenance is read-only, with one exception: `studio_restore_images` brings images back from the Trash. No MCP tool deletes images or moves them to the Trash, compacts storage, prunes logs or resets Studio data. You inspect, explain and propose; the user applies these changes. App updates and pack removal use separate tools and consent rules in [SKILL.md](../SKILL.md).

## "Clean up my library" means organize

Follow [organize-library.md](organize-library.md). Propose tags and collections, not deletion.

If the user wants images out of the Library, they move them to the Trash in Studio: select the images in the Library, then click **Move to Trash** in the details panel, or choose it in the menu of one image. **Trash** in the navigation rail opens the Trash. There the user restores images or deletes them permanently. To read the Trash, call `studio_catalog` with `scope: "trash"`. When the user asks to bring images back, call `studio_restore_images` with their ids.

## Find duplicates

1. Scan.
   - Call `studio_find_duplicates` with `workspaceId`. Call it again while `pending` or `contentPending` is above zero; Studio keeps the hashes between calls. `contentPending` counts images without exact identity yet; imports and restores use it to find the same bytes. For same-file groups only, pass `mode: "exact"`. Use `mode: "similar"` to see look-alikes without exact copies. Point out groups with `metadataDiffers: true` for manual review. They can have distinct prompts, tags, favorites, recipes or collection memberships. Never treat visual similarity as proof of identical content.
   - Done when `pending` and `contentPending` are zero.
   - `exactGroups` are images with the same file; `groups` are images that look alike, without the copies already in an exact group.

2. Report.
   - Same-file groups first. For each group, name the suggested `keeperId` and why (size, favorite, newest), and the copies. Report `skipped` files.
   - Done when the user has every group.

3. Hand over.
   - The user resolves the groups in Settings > Maintenance > **Exact copies** > **Find**: they keep at least one image and confirm which copies move to the Trash. This does not delete them permanently. No tool moves the copies (**Never delete, trash or move images**).

## Check Studio state

If `studio_status.jobs.waitingForSpace` lists IDs or `studio_job` reports `waitingForSpace: true`, keep Studio open. Free space or reconnect the Library drive. Studio saves from memory and resumes the queue automatically. Do not retry the request. Closing Studio or cancelling loses unsaved images.

| Question                                         | Tool                                                                                                                                                                         |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is Studio healthy? Is an update available?       | `studio_status`: `health`, `update` and `notice`.                                                                                                                            |
| How fast does the Library grow? How full is it?  | `studio_library_health`: `growth` (12 weeks), the storage audit (`storage`, with the Model Store of 3D models in `storage.directories.models`) and the Trash size (`trash`). |
| Are input images waiting to move?                | `studio_library_health`: `inputStore.moveRecommended` and `inputStore.legacy` (files and bytes still in the old reference folders).                                          |
| How many images have no tags and no collection?  | `studio_status`: `unorganized.total` for all workspaces, `unorganized.workspaces` for each one. For one workspace: `studio_workspaces` with `workspaceId`.                   |
| What is running, queued or waiting for review?   | `studio_status` `jobs`, or `studio_jobs` with `summary: true`: counts, batches in progress and failures of the last 24 hours, with no job lists.                             |
| Which jobs failed, and why?                      | `studio_jobs` with `status: "failed"`, then `studio_job` with `detail: true`.                                                                                                |
| Which packs are installed? Which have an update? | `studio_extensions` and `studio_available_extensions` (`updateAvailable`).                                                                                                   |

`studio_library_health` reports `storage.inputStoreReview.withoutKnownServerReference` as file and byte counts for indexed inputs older than 30 days. A null review is unavailable. The audit excludes attachments registered by Create, including pending saves. Older or offline browser drafts may still use an input (`cleanupBlockedBy: "untracked_browser_drafts"`). Never suggest deleting those files or count their bytes as recoverable space.

A retry of failed jobs spends usage: see [generate-and-compare.md](generate-and-compare.md). For pack updates and removal, see [styles-and-packs.md](styles-and-packs.md).

Done when you can name each finding and the step that fixes it.

## Audit storage

Call `studio_library_health` first: its `storage` is the same audit. With a shell in the Studio checkout, run only these commands for the repair plan and dry runs. They open the Studio database read-only.

| Command                                              | Result                                                                                                                                                                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run storage:audit`                              | The size of SQLite, WAL and SHM files, logs, transcripts, references, inline payloads, missing thumbnails, duplicate references and compactable payloads. It prints no private content. |
| `bun run scripts/studio-storage-maintenance.ts plan` | A repair plan made from the audit.                                                                                                                                                      |
| `bun run storage:compact`                            | A dry run of the inline-payload compaction.                                                                                                                                             |
| `bun run storage:thumbnails:backfill`                | A dry run of the missing-thumbnail backfill.                                                                                                                                            |

Without a shell, the dry runs are in Settings > Maintenance. **Compact** in the Database row and **Rebuild** in the Thumbnails row first show what they would do and ask. Ask the user to open one, share the text and press **Cancel**.

Done when you have the audit and, for each fix, its dry-run result.

## Writes that the user does

Show the dry-run result. Then give the user the control or the command. The confirm tokens in these commands are for the user (**Ask before destructive steps**).

| Change                     | In Studio                                                                                                                                                                                                                              | From a shell                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Compact inline payloads    | Settings > Maintenance > Database > **Compact**. It shows the plan and asks.                                                                                                                                                           | Stop Studio, then `bun run storage:compact -- --write --confirm=compact-inline-payloads`.    |
| Create missing thumbnails  | Settings > Maintenance > Thumbnails > **Rebuild**. It shows the plan and asks.                                                                                                                                                         | `bun run storage:thumbnails:backfill -- --limit=1000 --write --confirm=backfill-thumbnails`. |
| Prune diagnostic logs      | Settings > Maintenance > Logs > **Clean up**. It asks first.                                                                                                                                                                           | `bun run tooling:logs:prune`                                                                 |
| Move inputs into the store | Input Store notice > **Move N images**. It moves the old reference files into `.studio/inputs/` and updates every entry and job that uses them; no image is lost and old links keep working.                                           |                                                                                              |
| Hide finished jobs         | **Clear** in the Jobs header. It keeps the images and the job records.                                                                                                                                                                 |                                                                                              |
| Empty the Trash            | **Empty Trash** in the Trash, or Settings > Maintenance > Trash > **Empty** for every workspace. This cannot be undone.                                                                                                                |                                                                                              |
| Delete everything          | Settings > Maintenance > Studio data > **Delete all…**. It deletes the database, `outputs`, the Trash, references and thumbnails of all workspaces, and signs out of ChatGPT, Codex, xAI and Google. The user types a word to confirm. |                                                                                              |

**Leave user-only actions to the user** says when to mention permanent deletion or **Delete all**. For a stuck Studio, start with the audit and [troubleshooting.md](troubleshooting.md).

Done when the user has the dry-run result and the exact control or command for each write they want.
