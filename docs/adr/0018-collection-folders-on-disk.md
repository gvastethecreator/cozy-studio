# ADR 0018: Collection folders on disk

## Status

Accepted (2026-12-10). Phase 1 (the File Move Log and stored Workspace Folder names) is built. Collection folders are planned.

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
- **Collection folders (later phases).** These decisions are settled and not built yet:
  - The setting is per workspace and needs workspace as the first folder level.
  - Each image has at most one **Folder Collection**: the first manual Image Collection it joins. Its file is in `<workspace folder>/<collection folder>/`. The image shows in its other collections as before. The user can pick another Folder Collection.
  - Images without a manual collection stay in the workspace folder root. Smart collections and Inputs never get folders.
  - With the setting on, organizing moves the file at once. When the setting turns on, existing images move only after a preview and the user's confirmation. That move is one undoable operation.
  - Renaming a collection renames its folder. Deleting a collection moves its images to their next collection, or to the workspace root. Turning the setting off moves nothing.
  - Collection folder names are flat. Invalid characters become `-`, reserved device names get `_`, a name has at most 60 characters, and a clash gets `-2`. The folder name is stored on the collection.
  - Agents can change the setting and read the preview. Moving existing images and undo stay with the user.
  - Imports keep their current folders in this work.

## Consequences

- Migration 36 adds `workspaces.folder_name`, `catalog_file_move_operations` and `catalog_file_moves`.
- `StudioWorkspace.folderName` reports the stored folder.
- A rename that cannot move every file keeps the old name. The user closes the program that holds the file and tries again.
- Files that an older build left in the folder of a renamed workspace still nest on "Move images". This change prevents new cases and does not repair old ones.
- Moving existing images and undo stay user-only routes in `docs/agents/agent-surface.json`.
