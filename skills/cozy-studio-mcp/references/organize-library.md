# Organize the Library

This file covers three jobs:

- File new images while you generate them.
- Organize the existing images of a workspace.
- Give the user the manual path in the Studio UI.

## Filing scheme

Use the same scheme when you generate and when you organize.

- **Tags** describe one image. Give each image 2-5 tags: subject (`cover`, `character`), project (`neon-city`), variant (`ink`, `v2`) and, after a review, status (`pick`, `rework`). A comparison uses the tags in [generate-and-compare.md](generate-and-compare.md).
- **Collections** hold a set that the user opens as one unit: a deliverable, a chapter or a comparison. Use one collection per set, for example `Neon City covers`.
- Reuse the names that `studio_workspaces` with `workspaceId` returns: `character`, not a new `characters`.
- Tag format: letters, numbers, `_` or `-`, with no spaces, up to 64 characters. A leading `#` is optional. Studio stores `#Cover` as `cover`.
- Limits: 8 tags in each tag list of a call, 32 tags on one image, 80 characters in a collection name. Collection names match without case.
- Tags and collections belong to one workspace. A tag name in another workspace is a different tag with its own color. An image can be in many collections.
- Smart Collections are living views, not manual filing targets. `studio_workspaces` marks them with `kind: "smart"` and returns their rule. Reuse only manual collection names when generating or organizing.

## Find similar images

Use `studio_catalog` with `workspace_id` and `ranked: "status"` first. If unavailable, explain that Image Search is optional in Settings → Extensions. Only the user can install or enable it, download files or change its index. If the phase is `ready`, `indexing` or `paused` and `indexed` is positive, search that workspace with one of these inputs.

- `"ranked": {"text": "a sailboat at sunset"}` accepts up to 512 characters.
- `"ranked": {"imageId": "example-id"}` uses a visible image that matches all filters and excludes it from the results.

Studio ranks up to 100 nearest indexed outputs. The results can be partial during indexing. Filters such as `collection_id`, `favorite`, `unorganized`, `color` and `#tags` in `q` narrow candidates before ranking. Omit literal search terms, `sort`, Inputs and Trash. Use `offset` and `limit` to page. Check the status and example again after a conflict.

Review thumbnails with the user before organizing. Pass only the reviewed IDs to `studio_organize_images`. A similarity search is a selection aid, never a complete inventory or proof of a duplicate.

## Smart Collections

When the user wants a living view, such as all favorites from the last 30 days, use `studio_save_smart_collection` with Organize or Full control access:

```json
{
  "workspaceId": "default",
  "name": "Recent favorites",
  "emoji": "⭐",
  "rule": { "favorite": true, "withinDays": 30 }
}
```

Try the rule first: `studio_catalog` with `workspace_id`, `rule` and `limit: 1` returns the `total` it matches and saves nothing.

The tool creates the collection or updates the smart collection with the same name. A manual collection with that name is an error. Rules can filter search text and `#tags` (`q`), favorites, unorganized images, provider, workflow (`recipeId`), style (`stylePresetId`), a rolling number of days, ISO date boundaries (`createdFrom` inclusive, `createdTo` exclusive), or a named `color` such as `blue` (the same names as `studio_catalog` `color`). All fields narrow the results together. Imported images retain provider matching when their metadata has a provider.

Read the result with `studio_catalog`, sending both `workspace_id` and `collection_id`. Search filters narrow the saved rule further. Counts update as images change; matching a Smart Collection does not organize an image. Never pass a smart name to `studio_organize_images` or to generation filing. In the UI, use Collections → New smart collection, then Edit rules to change it.

## Colors and icons

Use `studio_set_appearance` to give a workspace an accent color and an emoji, and to color its tags: `{ "workspaceId": "default", "accent": "blue", "emoji": "📥", "tagColors": [{ "name": "storyboard", "color": "#6887e6" }] }`. Send only what changes. Tag names must match `studio_workspaces`.

## Organize while generating

Every `studio_generate` call files its outputs. `studio_plan_generation` takes the same fields.

1. Choose the workspace with [workspaces.md](workspaces.md).
2. For an existing workspace, read its names with `studio_workspaces` and `workspaceId`.
3. Set the filing fields:
   - `workspaceId`, or `workspaceName` to find or create the workspace by name. Set one of them, not both.
   - `tags`: 2-5 hashtags from the filing scheme.
   - `collection`: the set name.
   - **Organize while generating** says when to send `tags: []` or `collection: null`.
4. When previewing, check `workspace` (with `willCreate`) and `filing` in the `studio_plan_generation` result.
5. When the batch completes, tell the user the workspace, the tags and the collection. `studio_catalog` with `workspace_id` and `batch_id` lists the images.

Studio applies the filing to each image when it saves the image. `studio_retry_batch` uses the original filing again. `studio_job` with `detail: true` shows the filing as `libraryOrganization`.

Done when every output has the planned tags and collection, or the user chose to opt out.

## Organize existing images

Offer once after the task when `studio_status` returns `organizeNotice`. Start here when the user wants to organize, sort, tag or clean up images. Steps 1-4 need only Read only access. Step 5 needs Organize or Full control.

### 1. Choose the scope

- Start from `unorganized.workspaces` in `studio_status`: each entry has the workspace `id`, `name` and unorganized `count`. When the user names other workspaces, call `studio_workspaces` for the list. For each candidate, call `studio_workspaces` with `workspaceId`. The result has `tags`, `collections` (with `id` and `imageCount`) and `unorganized`.
- Work on one workspace at a time. One `studio_organize_images` call changes one workspace.
- Choose the mode with the user:
  - **Unorganized only**: the images with no tags and no collection.
  - **Full reorganization**: every image. Use it when images have tags but no collection, or when the user wants a new scheme.

Done when you know the `workspaceId`, its names and the mode.

### 2. Read the whole set

Read every image before the first write.

- Page `studio_catalog` with `workspace_id`, `sort: "asc"` and `limit: 100`. Start at `offset: 0` and add 100 until `hasMore` is false. For the unorganized-only mode, add `unorganized: true`. `sort: "asc"` keeps the order stable, and new images go to the end.
- Rows show `tags` but not collections. For a full reorganization, page `studio_catalog` with `workspace_id` and `collection_id` for each collection from step 1, and record the members.
- For each image, record `id`, `prompt`, `tags`, `thumbnailPath`, `filePath` and its collections. For more than one page, keep this inventory in a working file.

Done when your inventory has as many images as the `total` of the last page.

### 3. Look and compare

`studio_library_health` reports `storage.catalog.knownExactDuplicates`, the total number of extra live entries with the same known bytes as another image in their workspace. Older images may still lack a hash. Use `studio_find_duplicates` in the chosen workspace to review the groups.

- Work one page (100 rows) at a time: open its images, write each image's planned change into the working file, then go to the next page. The working file, not your context, holds the decisions.
- Open images as **Look through thumbnails** says. If `filePath` does not open either, mark the image as missing.
- Group the images by prompt and tags, then inspect each image's thumbnail before proposing its tags or collection. A large group still needs per-image review; sampling does not cover unseen images.
- Compare similar images to find near duplicates, the best take and the variants.
- Sort by what the user needs: subject, use, variant and status.
- If your client cannot open local files, group by prompt and tags only. Tell the user that you did not look at the images.

Done when the working file gives each image a planned change or the mark "leave as is".

### 4. Propose and wait

Show the scheme as one table:

| Collection or tag  | Rule                                | Images | Example ids        |
| ------------------ | ----------------------------------- | ------ | ------------------ |
| `Neon City covers` | Final cover candidates for the book | 24     | `img-a1`, `img-b7` |
| `rework`           | Wrong hands or broken text          | 6      | `img-c3`           |

Add the totals: images to change, images to leave as is, new tags and new collections. Tell the user that the calls only add and remove tags and collection membership.

Ask the user to confirm or edit the scheme. Apply nothing before they confirm. After an edit, show the changed rows again.

Done when the user confirmed this exact scheme.

### 5. Apply in batches

- Check `mcpAccessLabel` in `studio_status`. If it is `Read only`, ask the user to set Agent access (MCP) to Organize in Studio Settings > Agents.
- One call applies the same changes to all of its images. Group the images that get the same `addTags`, `removeTags`, `addToCollection` and `removeFromCollection`. Split each group into calls of at most 100 `imageIds`.
- A call adds the images to one collection. An image that joins two collections needs two calls.
- `removeTags` matches stored names exactly. Copy them from the row's `tags`, for example `imported reference`.
- After each call, report the change, `imageCount` and `collection.created`. Then send the next call.
- To resume, or to see what is left in the unorganized-only mode, read `unorganized: true` again from offset 0. Organized images leave that filter, so an old offset skips images.

Done when every planned call returned its result.

### 6. Verify and report

- Call `studio_workspaces` with `workspaceId`. Compare the `imageCount` of each collection and the `unorganized` count with the scheme.
- Page `studio_catalog` with `workspace_id` and `collection_id` for each collection that you changed. Check the `tags` of some rows.
- Tell the user the result for each collection and tag, and the images that you left as is. Tell them where to find the images: the workspace, then **Collections** or a `#tag` search in Library.

Done when the counts match the scheme, or you told the user the reason for each difference.

### Errors

| Result                                                                                           | Cause                                                 | Action                                                              |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------- |
| 400 `Every image must be live and in workspaceId. Nothing changed.` with `imageIds`              | Those images are deleted or are in another workspace. | Remove them from the call, tell the user, then send the call again. |
| 400 `<tag error> Nothing changed.` with `imageIds`, for example `Use an array of up to 32 tags.` | The tag change does not fit those images.             | Change the tags for those images, or remove them from the call.     |
| 400 collection name error without `imageIds`                                                     | `addToCollection` is not a valid name.                | Use up to 80 characters and no control characters.                  |
| 400 `removeFromCollection is not a collection in this workspace. Nothing changed.`               | The collection name is wrong.                         | Read the names with `studio_workspaces` and `workspaceId`.          |
| 400 `Unknown workspaceId.` from `studio_workspaces`                                              | No workspace has that id.                             | Call `studio_workspaces` without arguments for the ids.             |
| Any other failure                                                                                | The call is one transaction, so nothing changed.      | Call `studio_status`, then send the same call again.                |

### Undo

Call `studio_undo_organize` with the `operationId` returned by `studio_organize_images`. An unchanged call returns `operationId: null` and writes no history.

- Undo only your own calls unless the user asks. The newest active change in that workspace must be undone first. A 409 `newer_change` names the newer `operationId`. Stop and report it.
- After a timeout, find the last five changes in `studio_workspaces` with `workspaceId`, under `recentChanges`. Each entry has `operationId`, `source`, `createdAt`, `undoneAt` and counts. Repeating an undo is safe and returns `alreadyUndone: true`.
- Studio keeps 100 changes per workspace. A missing or expired change returns 404. Do not reconstruct an inverse call from current membership.
- Undo restores only the changed pairs. It reports `skippedImageIds` for missing or moved images and tags that no longer fit the 32-tag limit. Images in the Trash can still be updated. Renamed tags and deleted collections are left alone.
- A collection created by the call stays, empty. No image is deleted, moved to the Trash or moved to another workspace.

The user can also click **Undo** on the success toast or open **Recent changes** in the Tags or Collections menu. Undone entries remain visible.

## Rename images

Rename only when the user asks. A rename changes the file name on disk and the title on the card; both come back with one undo.

1. Read the images with `studio_catalog` and pick `imageIds` in the order the user wants; `{counter}` counts along that order.
2. Call `studio_preview_rename` (read) with a `template`, such as `{pattern: "{collection}-{counter}", case: "lower"}`, or with `names` you wrote after looking at each `thumbnailPath`. Good names say what the image shows in 2 to 6 words; they do not repeat the workspace name or the date unless the user asks.
3. Show the user the rows with `status: "rename"`, the `suffixed` ones (the name was taken, so `-2` was added) and the skipped ones with their reason. Inputs (uploaded references), Trash images, missing files and images of running jobs are skipped.
4. After the user confirms, call `studio_rename_images` (Full control) with the same `imageIds` and `template` or `names`, plus `planToken`. A 409 `plan_stale` means the Library changed: show the new `preview` and ask again.
5. Report `renamedCount`, `skipped` and `failed`, and keep `operationId`. `studio_undo_rename` with it puts file names and titles back.

At most 1000 images per call. The extension never changes, and a name is made safe for Windows file names; the title keeps it as written. Details: `docs/mcp/contract.md`.

## Images in the Trash

`studio_catalog` with `workspace_id` and `scope: "trash"` lists the images of that workspace in the Trash. They are not valid references. When the user asks to bring images back, call `studio_restore_images` (Organize access) with `workspaceId` and up to 100 `imageIds`; images that are not in that workspace's Trash are left as they are. Report the images in `restoredIds` as restored. An image whose exact bytes are already a live image of the workspace stays in the Trash and comes back in `skipped` with `already_in_library` and `duplicateOf`: tell the user that image is already in the Library. The user's policy `duplicateImports.sameWorkspace: "import"` lets those restores go ahead. Moving images to the Trash and deleting them permanently stay with the user ([maintenance-and-cleanup.md](maintenance-and-cleanup.md)).

## Images with a 3D model

A row with `hasModel: true` keeps a GLB model beside its picture; `has_model: true` in `studio_catalog` lists only those. Organize, move and rename them like any image: the model goes with the image. `studio_image` gives `image.model` with its `filePath` in the Model Store; never move or delete that file.

## Imported images

`studio_import_reference` and `studio_import_reference_file` put each image in the Default workspace (`workspaceId: "default"`) with the tag `imported reference`. These images never count as unorganized. List them with `studio_catalog`, `workspace_id: "default"` and `q` set to `#"imported reference"`. When the user wants them filed for a project, add them to a collection in Default with `studio_organize_images`. Move them to the project workspace with `studio_move_images` only when the user asks for the move. An import of bytes the workspace already holds files nothing new: the result has `skipped: "already_in_library"` and `duplicateOf`, and `catalogImageId` is the existing image, so use it as the reference.

## Images from ComfyUI and other tools

An External Output Source is a folder another tool writes images to, such as ComfyUI. The user registers it, or sets the ComfyUI folder and URL, in Settings > Library > Bring in images (**Leave user-only actions to the user**).

1. Find the source.
   - Call `studio_output_sources`. Use an id from `sources`. A folder under `detected` or a ComfyUI install whose `status` is not `registered` needs the user to register it first.
   - Call it again with `sourceId` to list the files. `alreadyImported` means the bytes at that path match a previous import from this source, even in another workspace or the Trash.
   - Done when you have the `sourceId` and the files to import.

2. Import and file.
   - With Full control, call `studio_import_from_source` with `sourceId`, the `workspaceId`, and `files` or `importAllNew: true`, plus `tags` and `collection` as for a generation (**Organize while generating**).
   - With `importAllNew`, call again while `remainingCount` is above zero. It skips unchanged files across workspaces and leaves the Trash alone. A replacement with different bytes counts as new even at the same size.
   - Use `files` to import a known path into another workspace or restore it from the Trash. By default an unchanged path already linked to a live image in the destination returns `already_imported`.
   - A file whose bytes the workspace already holds is skipped with `already_in_library` and linked to that image (`duplicateOf`); a copy in the workspace Trash comes back (`duplicateIn: "trash"`). A copy in another workspace is imported, and its item names that image. Tell the user how many were already in the Library. These are the defaults of the user's duplicate import policy (`duplicateImports` in `studio_settings`); with other choices a file can be copied anyway (`duplicateOf` on the imported item) or left out because another workspace holds it (`skipped` with `duplicateIn: "other_workspace"`).
   - Done when every file is in `imported` or `skipped` with a reason you reported.

3. Find the imported images later.
   - Call `studio_catalog` with `source_id` (the `sourceId`) to list what came from one source. `q` also matches the source's name and the original path.
   - Each imported image has `importedFrom: {sourceId, label, file}`. Report it as the origin; do not add tags that repeat it. An import adds only the name of the file's subfolder as a tag. Images from older versions can also carry `external-output-source`, `source-…` and a provider id or `unknown-provider` as tags. Studio hides those tags from the user and counts an image that has only them, and no collection, as unorganized; leave the tags alone.

## Manual path in the Studio UI

Give these steps when the user wants to organize by hand, or when Agent access stays Read only.

1. Open the workspace from **Workspace** in the header.
2. In the Library toolbar, open the first menu (**Outputs**, **Inputs** or **All**) and turn on **Unorganized**. The grid shows the images with no tags and no collection.
3. Click **Select all**, or press Ctrl+A.
4. Click **Tags and collections**. Add hashtags, and check or create a collection. The changes save immediately, and organized images leave the filter.
5. Do steps 3-4 again until the grid shows "Every image in this workspace has tags or a collection."

To rename tags and collections, or to set tag colors and collection emojis, the user opens Settings > Library > **Tags & collections**. To delete a collection, the user opens **Collections** in the Library toolbar. Its images stay in the Library.

For suggestions, choose **Library actions (…) > Suggest collections** in a workspace of the Library, with or without the **Unorganized** filter. Studio reads the images that are in no collection (also when they have tags) and groups them by how their prompts start, then by style, workflow and single words, without provider usage. The user reviews and edits the proposed organization before applying it; suggestions do not change images by themselves. If the panel covers only the newest images, or lists "more groups", report that instead of treating it as a full-workspace review.

An agent reads the same groups with `studio_suggest_groups` (`workspaceId`): each group has `name`, `reason`, `count` and `imageIds`, from the full prompts, not the 240 characters `studio_catalog` returns. A group can mix two subjects, so look at some of its images before you propose it. After the user confirms, apply a group with `studio_organize_images`, 100 images per call, and keep the `operationId` for `studio_undo_organize`. Applied groups leave the scope, so a second call returns the next groups. Pass `source: "references"` to group the imported references in no collection by the first word of their file name (not a number or a hash, at least 3 images); `references` in the result counts them. Poor file names such as `IMG_1234.jpg` give poor groups, so look at some images first. Studio uses saved vectors to group remaining references by look, even with Image Search disabled. Suggest never starts a download.

## Organizer plans (`organizer_*` MCP tools)

These tools come from the Organizer code extension. They exist only while the Organizer extension is enabled in Settings > Extensions. The extension accepts structured multi-group organization plans for review in the Studio UI before anything changes:

1. Call `organizer_propose_plan` (Organize access) with `{ workspaceIds?, agentLabel?, guidance?, groups: [{ workspaceId, collection, tags, imageIds, imageTags?, reason }], unchangedIds? }`. `imageTags` adds tags to single images of a group, `{ imageId: [tag] }`, on top of the group `tags`, so a word that one image matched never lands on the whole group. A plan covers at most 500 unique images (group images plus `unchangedIds`); a larger plan is refused with a 400, never cut. Studio validates every workspace, collection name, hashtag, and image ID without changing the Library, and stores the plan as `pending_review`.
2. Ask the user to review, edit, and apply the plan in the **Organizer** view in Studio. The user can leave single images or whole groups out. Studio's **Apply** button confirms and applies in one step.
3. After the user applies in Studio, read `organizer_get_plan` (`planId`) and report its status. Without `planId`, it lists the 20 newest plans, including plans the user made in Studio. Report: `applied`, or `failed` with its error. A plan that failed before its first change is `pending_review` again, with the reason in `error`: nothing changed, so the user can fix it and apply again. The user put a `dismissed` plan aside: do not apply it. Do not call `organizer_apply_plan` for a plan the user applied in Studio; it only returns the applied plan. `organizer_apply_plan` is for a plan the user confirmed without applying, and it returns `409 plan_not_confirmed` before that. It writes in validated batches of at most 100 images. Before writing, Studio re-checks every image: an image that was trashed, moved or would pass the tag limit leaves the plan, and the call returns `409 plan_stale`; the plan is `pending_review` again, so ask the user to review it.
4. To let Studio draft the plan itself, call `organizer_suggest_plan` (Organize access) with `{ workspaceIds?, mode?, imageIds?, guidance?, lookAtImages?, locale? }` instead of step 1. `mode` is `unorganized` (default), `full` or `selection` (with `imageIds`). `locale` (`en` or `es`) is the language of the names of new collections: use the user's. The plan always fits one run that can be undone; suggest again for the rest. Without `lookAtImages` it reads each image's prompt and tags and returns a `pending_review` plan at once. With `lookAtImages: true` the local model looks at each image (set it up first, see the next section): the plan starts as `analyzing` and reports `progress` (`done` of `total`); poll `organizer_get_plan` every few seconds until `pending_review`, `failed` or `cancelled`. `409 model_missing` means no model is downloaded; `409 busy` means another plan is still analyzing. Tags in the plan's `newTags` are tags the workspace does not use yet. Neither mode spends provider usage. Then continue with step 2.
5. To roll back an entire multi-batch run, call `organizer_undo_run` (`planId`). Studio first checks that no newer change in those workspaces is still active; if one is, it reverses nothing and returns `409 newer_change` with that operation. Otherwise it reverses the recorded `operationIds` newest-first. An operation whose history Studio no longer keeps is reported, and the plan becomes `partially_undone` instead of `undone`. Nothing is deleted, moved to the Trash or moved to another workspace.

## Organizer local tagger setup

Organizer can suggest tags from the pixels with a local vision model. Studio downloads the model only after the user confirms; you prepare the request.

1. Call `studio_extension_runtime` with `{ extensionId: "cozy.organizer", folders: true }`. Read `models` (size, license, `installed`, `recommended`), `folder` and `folderOptions`. Once the engine is downloaded, `recommended` follows the graphics memory in `engine.gpuMiB`. If `available` is false, this computer has no engine build: say so and stop.
2. Pick the recommended model unless the user asked for another. Pick a folder: keep the current one when `fits` is true; otherwise suggest the option with `fits: true` and the most free space. Never suggest a folder inside a Library.
3. Call `studio_request_extension_runtime` with `{ extensionId: "cozy.organizer", action: "download", modelId, folder?, note? }`. Nothing downloads yet.
4. Tell the user the model, its size, the folder and its free space, and that they confirm in Settings > Extensions > Organizer. Then poll `studio_extension_runtime` until `job.state` is `done`, `failed` or `cancelled`, and report it.
5. To free the space later, request `action: "remove"` the same way.
6. Read `organizer_get_settings` for `newTagLimit` (how many new tags per image it may suggest, default 2) and for the wildcard lists whose words may become tags. Change it with `organizer_update_settings` (Organize access) only when the user asks.
