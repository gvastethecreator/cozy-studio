# Workspaces

A workspace holds the images of one project. Its images, tags (with their colors) and collections are its Library. Each image belongs to one workspace, and each collection belongs to one workspace. The same tag name in another workspace is a different tag. For tag and collection names, use the filing scheme in [organize-library.md](organize-library.md).

The default workspace has the id `default` and starts with the name `Outputs`. It cannot be deleted. Individual reference imports go into it. A Library ZIP import creates a new workspace instead.

## Choose a workspace

1. Call `studio_workspaces` without arguments. Each entry has `id` and `name`.
2. Find the project that the user names. Names match without case.
3. Choose one:
   - An existing project: its `workspaceId`.
   - A new project: `workspaceName` with the project name, or `studio_create_workspace` when no image is generated yet. See "Create a workspace".
   - Variants or a comparison of an existing project: the workspace of that project, with a new collection.
   - A one-off image with no project: `workspaceId: "default"`, with tags and a collection.
   - A near match, such as `Comic` and `Comic covers`: ask the user which one to use.
4. For an existing workspace, call `studio_workspaces` with `workspaceId` to get its tags and collections.

Done when you have one `workspaceId` or `workspaceName`, and the names that it already has.

## Create a workspace

Two MCP tools create a workspace:

- `studio_create_workspace` takes `{name, accent?, emoji?}` with Organize or Full control access and creates an empty workspace. A name that exists, without case, returns that workspace with `created: false` and changes nothing.
- `studio_generate` creates one from `workspaceName` when it queues a batch. It needs Full control access.

The user can also create one in Settings > Workspaces > **New workspace**, or import a Library ZIP as described below.

- Both tools first look for a workspace with that name, trimmed and without case. If there is none, Studio creates one with the id `ws-` plus the first 12 hex characters of the SHA-256 of the lowercase name. The same name always gives the same id, so a retry after a timeout with the same `workspaceName` uses the same workspace.
- `studio_plan_generation` creates nothing. For a new workspace, its result has `workspace.willCreate: true`. When you confirm the plan, tell the user the name of the new workspace.
- Use the project name that the user uses, up to 80 characters.

Done when `studio_workspaces` lists the workspace.

## Import or export a Library ZIP

The user opens Settings > Workspaces. **Export**, behind the arrow of each workspace, downloads its original images, tags and collections. **Import**, above the list, accepts a Library ZIP up to 1 GiB and creates and selects a new workspace; it does not merge into Default or replace an existing workspace. Report missing or skipped images from the result. These controls have no MCP tool.

## Read a workspace

- `studio_workspaces` with `workspaceId` returns `workspace`, `tags` (`name`, `color`, `imageCount`), `collections` (`id`, `name`, `emoji`, `imageCount`) and `unorganized`. It also returns the last five `recentChanges`, with `operationId`, `source`, `createdAt`, `undoneAt` and change counts.
- `studio_catalog` with `workspace_id` lists its images. `workspace_id` is required, and a search never reads another workspace. Add `collection_id` to list one collection, or `color` (such as `blue`) to find images by color; `sort: "color"` groups them by main color. Studio reads colors on this computer the first time a query uses them: while the result's `colorPending` is above 0, some images are not read yet, so repeat the call.
- `studio_jobs` with `workspaceId` lists its jobs.

## Move images to another workspace

With Full control access, `studio_move_images` takes `{workspaceId, imageIds}` and moves up to 100 images per call to an existing workspace, file and catalog entry together. Call it only when the user asked for the move, and confirm the target workspace and the image count first.

- Use a `workspaceId` from `studio_workspaces`. An unknown workspace returns 404 `unknown_workspace` and moves nothing. The tool never creates a workspace: when the target is missing, create it first with `studio_create_workspace`.
- Read the source with `studio_catalog` and its `workspace_id`, then send its image ids in calls of up to 100. Report after each call.
- Each image keeps its tags and leaves the collections of its old workspace. To keep the grouping, add the moved images to a collection in the target with `studio_organize_images`.
- The result lists `moved`, `skipped` (`already_in_workspace`, `archived`, `not_found`) and `failed`. `archived` means the image is in the Trash. A failed image did not move. Send `retryImageIds` again in a new call. A repeated call skips images already moved.
- When the user asks to undo, call `studio_undo_move` with `{moves: [{id, operationId}]}` from the moved rows (up to 100). After a restart, recover the latest references with `{previewImageIds: [...]}` first. Report renamed and deleted collections and each skipped image. An image filed since the move stays in its new collections. Never remove those memberships on your own.
- Below Full control, tell the user to select the images in the Library and choose **Move to workspace…** in the selection bar.

## Collection folders

With Full control access, `studio_set_collection_folders` takes `{workspaceId, collectionFolders}`. While it is on, a new image generated with a `collection` is saved in a subfolder named after that collection, inside the workspace folder. Images without a collection stay in the workspace folder. `studio_workspaces` shows `collectionFolders: true` for a workspace that has it on.

- It applies only while `workspace` is the first output subfolder and an Output Folder is selected (`studio_settings`, `outputOrganization.subfolderTokens`).
- Turning it on or off moves no file. Ask the user before you change it.
- `studio_preview_collection_folders` takes `{workspaceId}` and shows which existing images would move into their collection folders (`moveCount`, `collections`, up to 50 `moves`). It moves nothing. To move them, the user opens that workspace in Settings > Workspaces and confirms **Move images**, which also has Undo; agents cannot move or undo them.
- While it is on, `studio_organize_images` moves a file when the image joins its first collection, or leaves the collection whose folder holds it. `studio_undo_organize` moves it back. Tell the user that files move on disk before you organize such a workspace.
- When the user renames or deletes a collection, its folder moves too: renamed, or emptied into each image's next collection or the workspace folder.
- An image in several collections keeps the folder of the first manual collection it joined. The user can pick another one with **Use as folder** in the image details; agents cannot.

## Set how a workspace looks

With Organize access, `studio_set_appearance` takes `{workspaceId, accent?, emoji?, tagColors?}` and sets the workspace accent color, its emoji and the colors of its tags in one transaction. Send only what changes; `null` clears a value. One unknown tag rejects the whole call with `unknownTags`. Ask the user before you replace colors or icons they chose. There is no undo: to go back, call it again with the earlier values from `studio_workspaces`.

## Changes that only the user makes

Agent tools do not rename or delete workspaces, rename tags or collections, or set favorites. When the user asks for one of these changes, tell them where to make it:

| Change                                             | Where in Studio                                                                                                                                                                           |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rename a workspace                                 | Settings > **Workspaces**, behind the arrow of the workspace.                                                                                                                             |
| Delete a workspace                                 | Settings > **Workspaces**, behind the arrow of the workspace. Its images move to the Trash, where the user can restore them, and its tags and collections are deleted. Default is locked. |
| Mark a favorite                                    | **Add to favorites** in the image viewer.                                                                                                                                                 |
| Rename tags and collections, set collection emojis | Settings > Library > **Tags & collections**.                                                                                                                                              |

To group images from two workspaces, add them to a collection in each workspace.

## Export a workspace

Call `studio_export_workspace` with `workspaceId`. If `ready` is false, show the names and reasons in `omissions`. Ask whether to export without those files. Only if the user agrees, repeat the call with the returned `confirmOmissions` value. When ready, download the ZIP from this Studio at `downloadPath`. If the download returns 409, the list changed. Review it again before continuing.
