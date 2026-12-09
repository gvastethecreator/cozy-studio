# ADR 0014: All-workspaces read scope and Catalog Entry origin

## Status

Accepted (2026-12-09).

## Context

[ADR 0012](0012-one-library-per-workspace.md) keeps Tags, Image Collections and writes scoped to one Workspace's Library, while leaving read queries unable to span workspaces (except the trash) or separate generated outputs from uploaded references and external imports. Create reference uploads also stayed uncataloged in `.studio/references/content/`, and archiving a file from a subfolder discarded its original relative path so restoring moved it to the root or default assets folder.

## Decision

- **Catalog Entry origin (`catalog_images.origin`)**: Every Catalog Entry carries `origin IN ('generated', 'input', 'imported')` (migration 29):
  - `generated`: created by a Studio Persistent Job (`job_id IS NOT NULL`) or a format conversion of a generated image (`generation_config.imageConversion.sourceJobId`).
  - `input`: reference images provided by the user (`imported reference` tag or `generation_config.source = 'imported reference'`, Create reference handoffs, and MCP/Prompt Wizard reference imports).
  - `imported`: images Studio did not generate, brought in from elsewhere (External Output Sources, Library Archives, conversions of job-less images).
  - Backfill in migration 29 mirrors `inferCatalogOrigin` (`packages/shared/src/catalogOrigin.ts`) using metadata only, without moving files or rewriting tags.
- **Explicit read scopes (`scope=workspace|all|trash`)**: `GET /api/catalog`, `GET /api/catalog/ids`, and `GET /api/catalog/facets` keep single-workspace reads as the default. Reading across all workspaces requires explicit `scope=all` (for live entries) or `scope=trash` (for archived entries), so omitting `workspace_id` never silently widens a query. Keyset cursor pagination (`cursor` + `nextCursor`) on `(created_at DESC, id DESC)` and `(created_at ASC, id ASC)` is backed by indexes `idx_catalog_images_all_created` and `idx_catalog_images_deleted_origin`.
- **Origin filtering & Unorganized**: `GET /api/catalog` and `GET /api/catalog/ids` accept `origin` (`generated`, `input`, `imported`, `outputs` for `generated` + `imported`, or `all`). Unorganized counts and `unorganized=true` filters exclude `origin = 'input'` so reference uploads do not clutter unorganized notices.
- **Trash restore path (`catalog_images.deleted_from_path`)**: Migration 30 records the entry's relative path inside its library root when soft-deleted and restores non-shared files back to that original path (with numeric suffixing only on collision), clearing `deleted_from_path`.
- **Shared reference Input trash rule**: Create reference Input entries pointing into `.studio/references/content/` share files across jobs and retries. Soft-deleting, restoring, and purging those entries update only catalog flags/rows and never move or delete the underlying reference file; re-uploading the same file into the same workspace restores the archived entry.
- **MCP boundary**: `studio_catalog` remains workspace-scoped (`workspace_id` required) in v1, returns `origin` on each entry, and accepts an optional `origin` filter.

## Consequences

- Workspaces remain separate Libraries for writes, tags, and collections; `scope=all` is strictly a read/UI projection.
- Builds older than migration 29 ignore `origin` (inserting new rows with the SQLite `DEFAULT 'imported'`) and `deleted_from_path` (`NULL`). They also treat an Input entry's shared reference file like any other image file, so archiving it and emptying the Trash in such a build moves or deletes a file that job history and other workspaces' Input entries use. Rows they mislabel stay mislabelled, because migration 29 does not run again.
- Studio now refuses to open a database whose ledger holds a schema version newer than it knows, and names the newest pre-migration copy it can open. Builds released before this guard cannot be protected from inside the database: they read no version marker, and they change files before any SQL statement that a trigger could stop.
- Existing pre-migration Create uploads in `.studio/references/content/` remain unbackfilled unless explicitly approved in a separate metadata-only step.
