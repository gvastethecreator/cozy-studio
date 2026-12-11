# ADR 0018: Collection folders on disk

## Status

Accepted (2026-12-10). Phase 1 (the File Move Log and stored Workspace Folder names) is built. Phase 2 (the per-workspace setting, the Folder Collection of each image, and new generations saved in their collection folder) is built. Phase 3 (live moves on organize and "Use as folder") is built. Phase 4 (moving existing images after a preview) is built. Phase 5 (collection renames and deletes move the folder) is built. Imports and the Inputs Library keep their folders; they are open for later work.

## Context

[ADR 0012](0012-one-library-per-workspace.md) gives each Workspace one Library with no disk folder of its own. While workspace is the first output folder level, Output Folder images live in `<output root>/<workspace folder>/...`. That one setting covers every workspace. Users want an optional second level: inside a workspace folder, one subfolder per Image Collection, chosen per workspace.

Two defects block that level:

- The workspace folder name was derived from the workspace name each time it was read. A rename left existing files in the old folder. The next "Move images" then nested them as `<new>/<old>/...`. Freeing a name could also change another workspace's `-2` folder.
- A file move renamed the file, then updated the rows. A crash between the two left the row on the old path.

## Decision

- **Workspace Folder names are stored.** `workspaces.folder_name` holds the folder of each workspace. Migration 36 stores the names that Studio derived before, so no file moves. A new workspace gets a unique name when it is created. Default stays `default`.
- **A rename moves the folder with the name.** While workspace is the first folder level, renaming a workspace moves its Output Folder files from the old folder to the new one. If a file cannot move, the files that moved go back, and the rename fails with no change. While the level is off, the stored name changes only when the old folder does not exist, so a later "Move images" still finds files there.
- **Every file move goes through the File Move Log.** Before a rename on disk, Studio writes the move to `catalog_file_moves`. The rows and the log entry commit together. At startup, Studio undoes every move that has no commit: the image goes back to the path its row names. A move across volumes copies, compares SHA-256 and only then deletes the source.
- **Bulk moves can be undone.** "Move images" (`apply-workspace-folders`) is one operation in `catalog_file_move_operations`. `POST /api/catalog/commands/undo-file-moves` moves its files back. An image that moved again, went to the Trash, or whose old path is taken stays where it is and is reported. A workspace rename is undone by renaming again.
- **New generations go to their collection folder (phase 2).** `workspaces.collection_folders` turns the level on per workspace. At intake, a job that files into a manual collection captures that collection's folder name in `JobLibraryContext.collectionFolder`, and the output path puts it after the workspace folder. A job queued before the change keeps the path it captured. A smart collection with the requested name gives no folder.
- **The Folder Collection is kept by SQLite.** `catalog_images.folder_collection_id` names it. Migration 37 sets it to the oldest manual membership in the image's workspace. An insert trigger sets it when it is empty; a delete trigger moves it to the next manual membership, or clears it. A move to another workspace drops the old collections, so the image has no Folder Collection there until it joins one, and its file leaves the old collection folder.
- **Files follow their Folder Collection (phase 3).** In a workspace with collection folders on, every membership change (organize, its undo, collection create and patch, Cozy Organizer) moves the changed files whose Folder Collection changed, after the catalog transaction and through the File Move Log. Only a file inside its own Workspace Folder moves; a file left elsewhere by an older layout waits for the bulk move. An organize that removes images from their Folder Collection records them, so its undo restores that Folder Collection and moves the files back. A file that cannot move stays where it is, Studio logs a warning and the app shows a short notice (`catalog.batch_changed` with `fileMoveFailures`); the collection change stands.
- **"Use as folder" (phase 3).** The image details show which collection holds the file and offer the others. Choosing one moves the file. If the file cannot move, the earlier Folder Collection stays and the request answers `409`. It is a user action: `POST /api/catalog/:id/folder-collection` has no agent tool. The details mark the collection that holds the file with a filled map pin, so the mark does not look like a collection's folder emoji.
- **Moving existing images (phase 4).** With collection folders on, Settings > Workspaces offers **Move images** for that workspace, and opens it when the switch turns on. `GET /api/catalog/collection-folders/preview` lists the files that would move: each live image of the workspace in the Output Folder whose file is inside its Workspace Folder but not in the folder of its Folder Collection, or in a collection folder without one. Files outside the Workspace Folder are only counted; "Move images" in Generation & output moves them first. After the user confirms, `POST /api/catalog/commands/apply-collection-folders` moves them as one `collection-folders-apply` operation, which `undo-file-moves` takes like `apply-workspace-folders`. Undo, like the bulk move, removes collection folders it leaves empty; the Workspace Folder stays. Collections that share a folder name (see Consequences) get separate folders here: the older collection keeps the name.
- **Renaming or deleting a collection moves its folder (phase 5).** With collection folders on, renaming a manual collection moves the files of its Folder Collection images from the old folder to the new one as one `collection-rename` operation, then saves the name and the new folder name. If a file cannot move, the files that moved go back and `PATCH /api/catalog/collections/:id` answers `409` with `failed`: the collection keeps its name, like a workspace rename. A case-only rename keeps the folder. With the setting off, a rename clears the stored folder name, so the next file that needs a folder gets the new name and **Move images** moves the old files. Deleting a collection reads its members first; the delete trigger gives each image its next manual collection, and their files move there, or to the workspace folder, through the phase 3 sync. A file that cannot move stays and the app shows the notice. Neither change has an undo today, so neither move does: renaming back moves the folder back. The routes already were user-only.
- **Collection folder decisions.** All of these are built:
  - Images without a manual collection stay in the workspace folder root. Smart collections and Inputs never get folders.
  - With the setting on, organizing moves the file at once (built in phase 3). When the setting turns on, existing images move only after a preview and the user's confirmation. That move is one undoable operation (built in phase 4).
  - Renaming a collection renames its folder. Deleting a collection moves its images to their next collection, or to the workspace root (built in phase 5). Turning the setting off moves nothing.
  - Collection folder names are flat. Invalid characters and spaces become `-`, reserved device names get `_`, a name has at most 60 characters, and a clash gets `-2`. The folder name is stored on the collection the first time a file needs it (built in phase 2).
  - Agents can change the setting and read the preview (`studio_preview_collection_folders`, built in phase 4). Moving existing images and undo stay with the user.
  - Imports keep their current folders in this work. Moving imported files into collection folders is not planned yet.

## Consequences

- Migration 36 adds `workspaces.folder_name`, `catalog_file_move_operations` and `catalog_file_moves`.
- Migration 37 adds `workspaces.collection_folders`, `catalog_collections.folder_name`, `catalog_images.folder_collection_id` and the two triggers that keep it.
- `StudioWorkspace.collectionFolders` reports the setting; agents change it with `studio_set_collection_folders`.
- Phases 3, 4 and 5 need no migration.
- Phase 5 fixes `DELETE /api/catalog/collections/:id`, which answered `404` after deleting a collection with images: bun:sqlite counts the cascaded member rows in `changes`.
- Organizing an image in a workspace with collection folders on can move its file. `studio_organize_images` says so, and the skill tells agents to warn the user.
- Two new collections whose names make the same folder, both created by jobs queued before either finished, share that folder until the user moves existing images; that move gives the newer collection its own folder.
- `StudioWorkspace.folderName` reports the stored folder.
- A workspace or collection rename that cannot move every file keeps the old name. The user closes the program that holds the file and tries again.
- Files that an older build left in the folder of a renamed workspace still nest on "Move images". This change prevents new cases and does not repair old ones.
- Moving existing images and undo stay user-only routes in `docs/agents/agent-surface.json`.
