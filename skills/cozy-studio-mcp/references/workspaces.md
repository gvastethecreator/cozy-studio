# Workspaces

A workspace holds the images of one project. Its images, tags (with their colors) and collections are its Library. Each image belongs to one workspace, and each collection belongs to one workspace. The same tag name in another workspace is a different tag. For tag and collection names, use the filing scheme in [organize-library.md](organize-library.md).

The Default workspace has the id `default` and the name `Default`. It cannot be deleted. Individual reference imports go into it. A Library ZIP import creates a new workspace instead.

## Choose a workspace

1. Call `studio_workspaces` without arguments. Each entry has `id` and `name`.
2. Find the project that the user names. Names match without case.
3. Choose one:
   - An existing project: its `workspaceId`.
   - A new project: `workspaceName` with the project name. See "Create a workspace".
   - Variants or a comparison of an existing project: the workspace of that project, with a new collection.
   - A one-off image with no project: `workspaceId: "default"`, with tags and a collection.
   - A near match, such as `Comic` and `Comic covers`: ask the user which one to use.
4. For an existing workspace, call `studio_workspaces` with `workspaceId` to get its tags and collections.

Done when you have one `workspaceId` or `workspaceName`, and the names that it already has.

## Create a workspace

Among MCP tools, only `studio_generate` creates a workspace, from `workspaceName`. It needs Full control access. No agent tool creates an empty workspace. The user can create one with **Create workspace** (+) in the header, or import a Library ZIP as described below.

- Studio first looks for a workspace with that name, trimmed and without case. If there is none, Studio creates one with the id `ws-` plus the first 12 hex characters of the SHA-256 of the lowercase name. The same name always gives the same id, so a retry after a timeout with the same `workspaceName` uses the same workspace.
- `studio_plan_generation` creates nothing. For a new workspace, its result has `workspace.willCreate: true`. When you confirm the plan, tell the user the name of the new workspace.
- Use the project name that the user uses, up to 80 characters.

Done when `studio_workspaces` lists the workspace after the batch is queued.

## Import or export a Library ZIP

The user opens Settings > **Data folder & imports > Library archive**. Export downloads the active workspace's original images, tags and collections. Import accepts a Library ZIP up to 1 GiB and creates and selects a new workspace; it does not merge into Default or replace an existing workspace. Report missing or skipped images from the result. These controls have no MCP tool.

## Read a workspace

- `studio_workspaces` with `workspaceId` returns `workspace`, `tags` (`name`, `color`, `imageCount`), `collections` (`id`, `name`, `emoji`, `imageCount`) and `unorganized`. It also returns the last five `recentChanges`, with `operationId`, `source`, `createdAt`, `undoneAt` and change counts.
- `studio_catalog` with `workspace_id` lists its images. `workspace_id` is required, and a search never reads another workspace. Add `collection_id` to list one collection.
- `studio_jobs` with `workspaceId` lists its jobs.

## Move images to another workspace

With Full control access, `studio_move_images` takes `{workspaceId, imageIds}` and moves up to 100 images per call to an existing workspace, file and catalog entry together. Call it only when the user asked for the move, and confirm the target workspace and the image count first.

- Use a `workspaceId` from `studio_workspaces`. An unknown workspace returns 404 `unknown_workspace` and moves nothing. The tool never creates a workspace: when the target is missing, ask the user to create it in Studio first (the workspace menu in the header).
- Read the source with `studio_catalog` and its `workspace_id`, then send its image ids in calls of up to 100. Report after each call.
- Each image keeps its tags and leaves the collections of its old workspace. To keep the grouping, add the moved images to a collection in the target with `studio_organize_images`.
- The result lists `moved`, `skipped` (`already_in_workspace`, `archived`, `not_found`) and `failed`. A failed image did not move. Send `retryImageIds` again in a new call. A repeated call skips images already moved.
- There is no undo. To move images back, call it again with the old `workspaceId`. It never deletes or archives images.
- Below Full control, tell the user to select the images in the Library and choose **Move to workspace…** in the selection bar.

## Changes that only the user makes

Agent tools do not rename or delete workspaces, or set favorites. When the user asks for one of these changes, tell them where to make it:

| Change                                                            | Where in Studio                                                                                                                                                                                     |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rename a workspace                                                | Click the name of the active workspace in the header.                                                                                                                                               |
| Delete a workspace                                                | Open the workspace menu in the header, then **Delete workspace**. Its images move to Archived Images, where the user can restore them, and its tags and collections are deleted. Default is locked. |
| Mark a favorite                                                   | **Add to favorites** in the image viewer.                                                                                                                                                           |
| Rename tags and collections, set tag colors and collection emojis | Settings > **Tags & collections**.                                                                                                                                                                  |

To group images from two workspaces, add them to a collection in each workspace.
