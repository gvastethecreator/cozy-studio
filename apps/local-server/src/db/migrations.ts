import { serverText, withServerText } from '../../../../packages/shared/src/serverMessages';
import type { Database } from 'bun:sqlite';
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { workspaceOutputSlugMap } from '../outputOrganization';
import { getDb } from './connection';
import { FIRST_PROVIDER_PENDING, FIRST_LANGUAGE_PENDING, setSettingValue } from './settings';
import { ensureDefaultWorkspaceRow } from './workspaces';

/**
 * Tag count of a catalog image. Migration 21 indexes this exact expression, so filters must use
 * this text to reach the index. Changing it needs a new migration that rebuilds the index.
 */
export const CATALOG_TAG_COUNT_SQL =
  "json_array_length(CASE WHEN json_valid(tags) THEN tags ELSE '[]' END)";

function now() {
  return new Date().toISOString();
}

/**
 * The oldest schema this Studio opens. Every release, from v0.1.1 on, creates it. A new database
 * starts here; Studio refuses an older database without changing it.
 */
const BASELINE_SCHEMA_VERSION = 20;
const BASELINE_UPDATE_RELEASE_URL =
  'https://github.com/gvastethecreator/cozy-studio/releases/tag/v0.2.0';

/**
 * Steps 1 to 20 of the earlier migration chain, which the baseline replaces. A new database
 * records them, so its ledger matches an updated database and Studio v0.2.0 can still open it.
 */
const BASELINE_STEP_NAMES = [
  'base-schema',
  'job-library-context',
  'job-finalization-checkpoints',
  'workspace-authority-expand',
  'drop-project-required-coupling',
  'remove-project-contract',
  'remote-execution-identity',
  'atomic-job-batches-and-attempt-history',
  'job-output-context',
  'durable-output-generations',
  'reference-import-receipts',
  'catalog-collections',
  'catalog-organization-presentation',
  'reference-import-stored-digest',
  'drop-orphan-workspace-tags',
  'drop-cross-workspace-collection-members',
  'settle-legacy-size-review-jobs',
  'catalog-organize-history',
  'catalog-smart-collections',
  'catalog-image-dhash',
] as const;

const SCHEMA_MIGRATIONS_SQL = `CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )`;

/**
 * The version-20 schema exactly as `sqlite_master` holds it after steps 1 to 20, with the added
 * columns and rebuilt tables of those steps. New and updated databases therefore have the same
 * schema text. Do not reformat or edit it: change the schema with a new migration.
 */
const BASELINE_SCHEMA_SQL = [
  `CREATE TABLE settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  `CREATE TABLE libraries (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      path TEXT NOT NULL UNIQUE,
      is_default INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    , kind TEXT NOT NULL DEFAULT 'library')`,
  `CREATE TABLE catalog_images (
      id TEXT PRIMARY KEY,
      library_id TEXT NOT NULL REFERENCES libraries(id),
      file_path TEXT NOT NULL,
      thumbnail_path TEXT,
      public_url TEXT NOT NULL,
      thumbnail_url TEXT,
      prompt TEXT,
      negative_prompt TEXT,
      aspect_ratio TEXT,
      image_size TEXT,
      width INTEGER,
      height INTEGER,
      mime_type TEXT NOT NULL,
      file_size_bytes INTEGER,
      job_id TEXT REFERENCES jobs(id),
      workspace_id TEXT,
      batch_id TEXT,
      recipe_id TEXT,
      is_favorite INTEGER DEFAULT 0,
      is_deleted INTEGER DEFAULT 0,
      deleted_at TEXT,
      tags TEXT DEFAULT '[]',
      generation_config TEXT,
      created_at TEXT NOT NULL
    , dhash TEXT)`,
  `CREATE INDEX idx_catalog_library ON catalog_images(library_id)`,
  `CREATE INDEX idx_catalog_workspace ON catalog_images(workspace_id)`,
  `CREATE INDEX idx_catalog_job ON catalog_images(job_id)`,
  `CREATE INDEX idx_catalog_favorite ON catalog_images(is_favorite)`,
  `CREATE INDEX idx_catalog_deleted ON catalog_images(is_deleted)`,
  `CREATE INDEX idx_catalog_created ON catalog_images(created_at)`,
  `CREATE INDEX idx_catalog_deleted_created_desc ON catalog_images(is_deleted, created_at DESC)`,
  `CREATE INDEX idx_catalog_workspace_key_deleted_created_desc ON catalog_images(COALESCE(workspace_id, 'default'), is_deleted, created_at DESC)`,
  `CREATE INDEX idx_catalog_deleted_workspace_created_cover ON catalog_images(is_deleted, COALESCE(workspace_id, 'default'), created_at DESC, id DESC, library_id, file_size_bytes)`,
  `CREATE TABLE user_style_presets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      domain TEXT,
      tags_json TEXT NOT NULL,
      supported_tasks_json TEXT NOT NULL,
      visual_dna_json TEXT NOT NULL,
      avoid_rules_json TEXT NOT NULL,
      attributes_json TEXT,
      assets_json TEXT,
      source_json TEXT,
      is_archived INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  `CREATE INDEX idx_user_style_archived_updated ON user_style_presets(is_archived, updated_at DESC)`,
  `CREATE TABLE workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      library_id TEXT REFERENCES libraries(id),
      filter_json TEXT,
      sort_order TEXT DEFAULT 'newest',
      created_at TEXT NOT NULL
    , updated_at TEXT)`,
  `CREATE TABLE codex_turns (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES jobs(id),
      codex_thread_id TEXT,
      codex_turn_id TEXT,
      transcript_path TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  `CREATE TABLE job_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT REFERENCES jobs(id),
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      metadata TEXT,
      created_at TEXT NOT NULL
    )`,
  `CREATE TABLE system_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level TEXT NOT NULL,
      scope TEXT NOT NULL,
      message TEXT NOT NULL,
      job_id TEXT,
      created_at TEXT NOT NULL
    )`,
  `CREATE INDEX idx_job_events_job_id_id ON job_events(job_id, id)`,
  `CREATE INDEX idx_codex_turns_job_updated_desc ON codex_turns(job_id, updated_at DESC)`,
  `CREATE TABLE "jobs" (
      id TEXT PRIMARY KEY,
      workspace_id TEXT,
      recipe_id TEXT,
      batch_id TEXT,
      aspect_ratio TEXT,
      kind TEXT NOT NULL,
      provider_id TEXT,
      source_spec_json TEXT,
      status TEXT NOT NULL,
      execution_json TEXT,
      library_id TEXT,
      library_root TEXT,
      finalization_state TEXT,
      finalization_source_path TEXT,
      finalization_file_path TEXT,
      finalization_asset_id TEXT,
      finalization_catalog_id TEXT,
      original_prompt TEXT NOT NULL,
      expanded_prompt TEXT,
      final_prompt_used TEXT NOT NULL,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    , remote_execution_json TEXT, attempt INTEGER NOT NULL DEFAULT 1, attempt_queued_at TEXT, library_context_json TEXT)`,
  `CREATE INDEX idx_jobs_created_desc ON jobs(created_at DESC)`,
  `CREATE INDEX idx_jobs_workspace_created_desc ON jobs(workspace_id, created_at DESC)`,
  `CREATE INDEX idx_jobs_status_created_desc ON jobs(status, created_at DESC)`,
  `CREATE INDEX idx_jobs_batch_id ON jobs(batch_id)`,
  `CREATE INDEX idx_jobs_recipe_created_desc ON jobs(recipe_id, created_at DESC)`,
  `CREATE INDEX idx_jobs_library_created_desc ON jobs(library_id, created_at DESC)`,
  `CREATE INDEX idx_jobs_finalization_state ON jobs(finalization_state)`,
  `CREATE TABLE "assets" (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES jobs(id),
      file_path TEXT NOT NULL,
      thumbnail_path TEXT,
      public_url TEXT NOT NULL,
      prompt TEXT NOT NULL,
      width INTEGER,
      height INTEGER,
      mime_type TEXT NOT NULL,
      created_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
  `CREATE TABLE "codex_threads" (
      id TEXT PRIMARY KEY,
      codex_thread_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  `CREATE TABLE job_batches (
        id TEXT PRIMARY KEY, request_hash TEXT NOT NULL, workspace_id TEXT NOT NULL,
        requested_count INTEGER NOT NULL CHECK(requested_count > 0), created_at TEXT NOT NULL
      )`,
  `CREATE TABLE job_batch_members (
        batch_id TEXT NOT NULL REFERENCES job_batches(id), job_id TEXT NOT NULL UNIQUE REFERENCES jobs(id),
        position INTEGER NOT NULL, PRIMARY KEY(batch_id, position)
      )`,
  `CREATE TABLE job_attempts (
        job_id TEXT NOT NULL REFERENCES jobs(id), attempt INTEGER NOT NULL, queued_at TEXT,
        archived_at TEXT NOT NULL, event_end_id INTEGER NOT NULL, job_json TEXT NOT NULL,
        PRIMARY KEY(job_id, attempt)
      )`,
  `CREATE TABLE job_batch_retries (
        request_id TEXT PRIMARY KEY, batch_id TEXT NOT NULL REFERENCES job_batches(id),
        request_hash TEXT NOT NULL, job_ids_json TEXT NOT NULL
      )`,
  `CREATE TABLE output_generations (
        generation_number INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_key TEXT NOT NULL UNIQUE
      )`,
  `CREATE TABLE reference_import_receipts (
        request_id TEXT PRIMARY KEY,
        request_hash TEXT NOT NULL,
        catalog_image_id TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        byte_length INTEGER NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL
      , stored_sha256 TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX idx_reference_import_receipts_sha256 ON reference_import_receipts(sha256)`,
  `CREATE TABLE catalog_collections (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      , emoji TEXT, last_used_at TEXT, rule_json TEXT)`,
  `CREATE UNIQUE INDEX idx_catalog_collections_workspace_name ON catalog_collections(workspace_id, name COLLATE NOCASE)`,
  `CREATE TABLE catalog_collection_images (
        collection_id TEXT NOT NULL REFERENCES catalog_collections(id) ON DELETE CASCADE,
        image_id TEXT NOT NULL REFERENCES catalog_images(id) ON DELETE CASCADE,
        added_at TEXT NOT NULL,
        PRIMARY KEY (collection_id, image_id)
      )`,
  `CREATE INDEX idx_catalog_collection_images_image ON catalog_collection_images(image_id)`,
  `CREATE TABLE catalog_tags (
        workspace_id TEXT NOT NULL,
        name TEXT NOT NULL,
        color TEXT,
        last_used_at TEXT,
        PRIMARY KEY (workspace_id, name)
      )`,
  `CREATE TABLE catalog_organize_history (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('ui', 'agent')),
        changes_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        undone_at TEXT
      )`,
  `CREATE INDEX idx_catalog_organize_history_workspace
        ON catalog_organize_history(workspace_id)`,
];

const DATABASE_MIGRATIONS = [
  {
    version: 21,
    name: 'catalog-filter-count-indexes',
    migrate(database: Database) {
      // Favorite and unorganized counts otherwise read every full image row of the workspace.
      database.run(`CREATE INDEX idx_catalog_workspace_deleted_favorite
        ON catalog_images(COALESCE(workspace_id, 'default'), is_deleted, is_favorite)`);
      // Workspace last: the grouped count for every workspace seeks this index too.
      database.run(`CREATE INDEX idx_catalog_deleted_tag_count_workspace
        ON catalog_images(is_deleted, ${CATALOG_TAG_COUNT_SQL}, COALESCE(workspace_id, 'default'))`);
    },
  },
  {
    version: 22,
    name: 'workspace-style-scope',
    migrate(database: Database) {
      // JSON list of the style packs, categories and presets linked to the workspace; NULL = none.
      database.run('ALTER TABLE workspaces ADD COLUMN style_scope_json TEXT');
    },
  },
  {
    version: 23,
    name: 'assets-job-index',
    migrate(database: Database) {
      // Every finished job looks up its asset by job; without this each lookup read the whole table.
      database.run('CREATE INDEX idx_assets_job_id ON assets(job_id)');
    },
  },
  {
    version: 24,
    name: 'store-job-prompts-once',
    migrate(database: Database) {
      // An empty final prompt means "the original prompt", and an empty asset prompt means "the
      // job's prompt": readers fall back to it (db/jobs.ts, db/assets.ts). The freed pages are
      // reused; Library maintenance with VACUUM returns them to the disk.
      database.run(`UPDATE assets SET prompt = ''
        WHERE prompt <> '' AND prompt = (
          SELECT COALESCE(NULLIF(jobs.final_prompt_used, ''), jobs.original_prompt)
          FROM jobs WHERE jobs.id = assets.job_id
        )`);
      database.run(`UPDATE jobs SET final_prompt_used = ''
        WHERE final_prompt_used <> '' AND final_prompt_used = original_prompt`);
    },
  },
  {
    version: 25,
    name: 'store-spec-prompts-once',
    migrate(database: Database) {
      // An empty prompt in a source spec means the job's original prompt, and an empty prompt in
      // a generation config means the image's own prompt column: readers put it back (db/jobs.ts,
      // catalog.ts). The key stays where it was, so the JSON reads back in the same key order.
      database.run(`UPDATE jobs SET source_spec_json = json_set(source_spec_json, '$.prompt', '')
        WHERE json_valid(source_spec_json)
          AND json_type(source_spec_json, '$.prompt') = 'text'
          AND original_prompt <> ''
          AND json_extract(source_spec_json, '$.prompt') = original_prompt`);
      database.run(`UPDATE catalog_images SET generation_config = json_set(generation_config, '$.prompt', '')
        WHERE json_valid(generation_config)
          AND json_type(generation_config, '$.prompt') = 'text'
          AND prompt <> ''
          AND json_extract(generation_config, '$.prompt') = prompt`);
    },
  },
  {
    version: 26,
    name: 'chatgpt-credit-charges',
    migrate(database: Database) {
      // One row per ChatGPT job attempt that ran while jobs spent credits. ChatGPT reports only
      // the balance, so credits are measured from balance readings (chatgptCreditMeter.ts).
      // IF NOT EXISTS lets the newest migration run again, as the migration tests do.
      database.run(`CREATE TABLE IF NOT EXISTS chatgpt_credit_charges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        batch_id TEXT,
        image_model TEXT NOT NULL,
        credits REAL,
        attribution TEXT NOT NULL CHECK (attribution IN ('exact', 'shared', 'unknown')),
        delivered INTEGER NOT NULL,
        measured_at TEXT NOT NULL
      )`);
      database.run(
        'CREATE INDEX IF NOT EXISTS idx_chatgpt_credit_charges_batch ON chatgpt_credit_charges(batch_id)',
      );
      database.run(
        'CREATE INDEX IF NOT EXISTS idx_chatgpt_credit_charges_model ON chatgpt_credit_charges(image_model, id)',
      );
    },
  },
  {
    version: 27,
    name: 'workspace-display-order',
    migrate(database: Database) {
      const columns = database.query('PRAGMA table_info(workspaces)').all() as { name: string }[];
      if (!columns.some((column) => column.name === 'display_order')) {
        database.run('ALTER TABLE workspaces ADD COLUMN display_order INTEGER NOT NULL DEFAULT 0');
        database.run(`WITH ranked AS (
          SELECT id, ROW_NUMBER() OVER (ORDER BY created_at, id) - 1 AS position FROM workspaces
        ) UPDATE workspaces SET display_order = (SELECT position FROM ranked WHERE ranked.id = workspaces.id)`);
      }
    },
  },
  {
    version: 28,
    name: 'job-multi-output-finalization',
    migrate(database: Database) {
      const columns = database.query('PRAGMA table_info(jobs)').all() as { name: string }[];
      if (!columns.some((column) => column.name === 'finalization_outputs_json')) {
        database.run('ALTER TABLE jobs ADD COLUMN finalization_outputs_json TEXT');
      }
    },
  },
  {
    version: 29,
    name: 'catalog-image-origin',
    migrate(database: Database) {
      // Where each entry came from. Only metadata changes: no file moves, no tag rewrite. The
      // backfill is the rule of inferCatalogOrigin (packages/shared/src/catalogOrigin.ts).
      const columns = database.query('PRAGMA table_info(catalog_images)').all() as {
        name: string;
      }[];
      if (!columns.some((column) => column.name === 'origin')) {
        database.run(`ALTER TABLE catalog_images ADD COLUMN origin TEXT NOT NULL DEFAULT 'imported'
          CHECK (origin IN ('generated', 'input', 'imported'))`);
      }
      const config = "CASE WHEN json_valid(generation_config) THEN generation_config ELSE '{}' END";
      database.run(`UPDATE catalog_images SET origin = CASE
          WHEN EXISTS (
            SELECT 1 FROM json_each(CASE WHEN json_valid(tags) THEN tags ELSE '[]' END)
            WHERE value = 'imported reference'
          ) OR json_extract(${config}, '$.source') = 'imported reference' THEN 'input'
          WHEN job_id IS NOT NULL
            OR json_extract(${config}, '$.imageConversion.sourceJobId') IS NOT NULL THEN 'generated'
          ELSE 'imported' END`);
      database.run(`CREATE INDEX IF NOT EXISTS idx_catalog_images_deleted_origin
        ON catalog_images (is_deleted, origin, created_at DESC, id DESC)`);
      database.run(`CREATE INDEX IF NOT EXISTS idx_catalog_images_all_created
        ON catalog_images (is_deleted, created_at DESC, id DESC)`);
    },
  },
  {
    version: 30,
    name: 'catalog-image-deleted-from-path',
    migrate(database: Database) {
      const columns = database.query('PRAGMA table_info(catalog_images)').all() as {
        name: string;
      }[];
      if (!columns.some((column) => column.name === 'deleted_from_path')) {
        database.run('ALTER TABLE catalog_images ADD COLUMN deleted_from_path TEXT');
      }
    },
  },
  {
    version: 31,
    name: 'workspace-accent-and-emoji',
    migrate(database: Database) {
      const columns = database.query('PRAGMA table_info(workspaces)').all() as { name: string }[];
      if (!columns.some((column) => column.name === 'accent')) {
        database.run('ALTER TABLE workspaces ADD COLUMN accent TEXT');
      }
      if (!columns.some((column) => column.name === 'emoji')) {
        database.run('ALTER TABLE workspaces ADD COLUMN emoji TEXT');
      }
    },
  },
  {
    version: 32,
    name: 'workspace-default-outputs-name',
    migrate(database: Database) {
      database.run(
        `UPDATE workspaces SET name = 'Outputs' WHERE id = 'default' AND (name IS NULL OR name = '' OR name = 'Default')`,
      );
    },
  },
  {
    version: 33,
    name: 'external-import-index',
    migrate(database: Database) {
      database.run(`CREATE TABLE IF NOT EXISTS external_import_index (
        source_id TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        size_bytes INTEGER,
        modified_at TEXT,
        catalog_image_id TEXT NOT NULL,
        imported_at TEXT NOT NULL,
        PRIMARY KEY (source_id, relative_path)
      )`);
      database.run(`INSERT OR IGNORE INTO external_import_index
        (source_id, relative_path, size_bytes, modified_at, catalog_image_id, imported_at)
        SELECT
          json_extract(generation_config, '$.importedFromExternalOutputSource.sourceId'),
          json_extract(generation_config, '$.importedFromExternalOutputSource.relativePath'),
          file_size_bytes,
          NULL,
          id,
          COALESCE(json_extract(generation_config, '$.importedFromExternalOutputSource.importedAt'), created_at)
        FROM catalog_images
        WHERE json_valid(generation_config)
          AND json_extract(generation_config, '$.importedFromExternalOutputSource.sourceId') IS NOT NULL
          AND json_extract(generation_config, '$.importedFromExternalOutputSource.relativePath') IS NOT NULL`);
    },
  },
  {
    version: 34,
    name: 'add-deleted-workspace-name',
    migrate(database: Database) {
      const columns = database.query('PRAGMA table_info(catalog_images)').all() as {
        name: string;
      }[];
      if (!columns.some((column) => column.name === 'deleted_workspace_name')) {
        database.run('ALTER TABLE catalog_images ADD COLUMN deleted_workspace_name TEXT');
      }
    },
  },
  {
    version: 35,
    name: 'saved-style-mixes',
    migrate(database: Database) {
      database.run(`CREATE TABLE IF NOT EXISTS saved_style_mixes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slots_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`);
      database.run(
        'CREATE INDEX IF NOT EXISTS idx_saved_style_mixes_updated ON saved_style_mixes(updated_at DESC)',
      );
    },
  },
  {
    version: 36,
    name: 'workspace-folder-names-and-file-move-log',
    migrate(database: Database) {
      const columns = database.query('PRAGMA table_info(workspaces)').all() as { name: string }[];
      if (!columns.some((column) => column.name === 'folder_name')) {
        database.run('ALTER TABLE workspaces ADD COLUMN folder_name TEXT');
      }
      // Stores the folder names Studio derived from workspace names until now, so no file moves.
      const rows = database
        .query(
          'SELECT id, name FROM workspaces WHERE folder_name IS NULL ORDER BY display_order ASC, created_at ASC, id ASC',
        )
        .all() as { id: string; name: string | null }[];
      const named = database
        .query('SELECT id, name, folder_name FROM workspaces WHERE folder_name IS NOT NULL')
        .all() as { id: string; name: string | null; folder_name: string }[];
      const slugs = workspaceOutputSlugMap([
        ...named.map((row) => ({ id: row.id, name: row.name, folderName: row.folder_name })),
        ...rows.map((row) => ({ id: row.id, name: row.name?.trim() ? row.name : 'Outputs' })),
      ]);
      const store = database.query('UPDATE workspaces SET folder_name = ? WHERE id = ?');
      for (const row of rows) store.run(slugs.get(row.id)!, row.id);
      database.run(`CREATE TABLE IF NOT EXISTS catalog_file_move_operations (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        workspace_id TEXT,
        created_at TEXT NOT NULL,
        undone_at TEXT
      )`);
      database.run(`CREATE TABLE IF NOT EXISTS catalog_file_moves (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        operation_id TEXT,
        image_id TEXT NOT NULL,
        from_path TEXT NOT NULL,
        to_path TEXT NOT NULL,
        state TEXT NOT NULL,
        created_at TEXT NOT NULL,
        finished_at TEXT
      )`);
      database.run(
        'CREATE INDEX IF NOT EXISTS idx_catalog_file_moves_operation ON catalog_file_moves(operation_id)',
      );
      database.run(
        "CREATE INDEX IF NOT EXISTS idx_catalog_file_moves_pending ON catalog_file_moves(state) WHERE state = 'pending'",
      );
    },
  },
  {
    version: 37,
    name: 'collection-folders',
    migrate(database: Database) {
      const columns = (table: string) =>
        (database.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(
          (column) => column.name,
        );
      if (!columns('workspaces').includes('collection_folders'))
        database.run(
          'ALTER TABLE workspaces ADD COLUMN collection_folders INTEGER NOT NULL DEFAULT 0',
        );
      if (!columns('catalog_collections').includes('folder_name'))
        database.run('ALTER TABLE catalog_collections ADD COLUMN folder_name TEXT');
      if (!columns('catalog_images').includes('folder_collection_id'))
        database.run('ALTER TABLE catalog_images ADD COLUMN folder_collection_id TEXT');
      database.run(`CREATE INDEX IF NOT EXISTS idx_catalog_images_folder_collection
        ON catalog_images(folder_collection_id) WHERE folder_collection_id IS NOT NULL`);
      // The Folder Collection is the image's oldest manual collection in its own workspace.
      const firstManualCollection = (image: string) => `(
        SELECT member.collection_id FROM catalog_collection_images AS member
        JOIN catalog_collections AS collection ON collection.id = member.collection_id
        WHERE member.image_id = ${image}.id AND collection.rule_json IS NULL
          AND collection.workspace_id = COALESCE(${image}.workspace_id, 'default')
        ORDER BY member.added_at ASC, member.collection_id ASC LIMIT 1
      )`;
      database.run(
        `UPDATE catalog_images SET folder_collection_id = ${firstManualCollection('catalog_images')}
         WHERE folder_collection_id IS NULL`,
      );
      // Every path that files or unfiles an image (organize, generation, moves, deletes and their
      // cascades) keeps the Folder Collection right through these two triggers.
      database.run(`CREATE TRIGGER IF NOT EXISTS catalog_folder_collection_on_add
        AFTER INSERT ON catalog_collection_images BEGIN
          UPDATE catalog_images SET folder_collection_id = NEW.collection_id
          WHERE id = NEW.image_id AND folder_collection_id IS NULL
            AND EXISTS (
              SELECT 1 FROM catalog_collections AS collection
              WHERE collection.id = NEW.collection_id AND collection.rule_json IS NULL
                AND collection.workspace_id = COALESCE(catalog_images.workspace_id, 'default')
            );
        END`);
      database.run(`CREATE TRIGGER IF NOT EXISTS catalog_folder_collection_on_remove
        AFTER DELETE ON catalog_collection_images BEGIN
          UPDATE catalog_images SET folder_collection_id = ${firstManualCollection('catalog_images')}
          WHERE id = OLD.image_id AND folder_collection_id = OLD.collection_id;
        END`);
    },
  },
  {
    version: 38,
    name: 'catalog-image-colors',
    migrate(database: Database) {
      const columns = new Set(
        (database.query('PRAGMA table_info(catalog_images)').all() as { name: string }[]).map(
          (column) => column.name,
        ),
      );
      // NULL palette: not read yet. '' : the file could not be read (like dhash).
      if (!columns.has('palette'))
        database.run('ALTER TABLE catalog_images ADD COLUMN palette TEXT');
      if (!columns.has('color_mask'))
        database.run('ALTER TABLE catalog_images ADD COLUMN color_mask INTEGER');
      if (!columns.has('color_sort'))
        database.run('ALTER TABLE catalog_images ADD COLUMN color_sort INTEGER');
    },
  },
  {
    version: 39,
    name: 'custom-generation-providers',
    migrate(database: Database) {
      // Descriptors hold no secret; keys stay in the Provider Secret store (ADR 0017).
      database.run(`CREATE TABLE IF NOT EXISTS custom_generation_providers (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        schema_version INTEGER NOT NULL,
        descriptor_json TEXT NOT NULL,
        last_success_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`);
    },
  },
  {
    version: 40,
    name: 'catalog-image-titles',
    migrate(database: Database) {
      const columns = new Set(
        (database.query('PRAGMA table_info(catalog_images)').all() as { name: string }[]).map(
          (column) => column.name,
        ),
      );
      // NULL title: the card names the image from its file name, style or prompt.
      if (!columns.has('title')) database.run('ALTER TABLE catalog_images ADD COLUMN title TEXT');
      // A rename's titles, so its File Move Log operation can put them back on undo.
      database.run(`CREATE TABLE IF NOT EXISTS catalog_title_changes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        operation_id TEXT NOT NULL,
        image_id TEXT NOT NULL,
        from_title TEXT,
        to_title TEXT,
        created_at TEXT NOT NULL
      )`);
      database.run(
        'CREATE INDEX IF NOT EXISTS idx_catalog_title_changes_operation ON catalog_title_changes(operation_id)',
      );
    },
  },
  {
    version: 41,
    name: 'wildcard-usage',
    migrate(database: Database) {
      // Ranking state for Wildcard Lists (ADR 0021). The lists themselves stay in their files.
      database.run(`CREATE TABLE IF NOT EXISTS wildcard_usage (
        list_id TEXT PRIMARY KEY,
        uses INTEGER NOT NULL DEFAULT 0,
        last_used_at TEXT,
        favorite INTEGER NOT NULL DEFAULT 0
      )`);
    },
  },
  {
    version: 42,
    name: 'input-store',
    migrate(database: Database) {
      // The Input Store index (ADR 0022). Files live in `.studio/inputs/<sha256>.<ext>`.
      database.run(`CREATE TABLE IF NOT EXISTS input_blobs (
        sha256 TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        byte_length INTEGER NOT NULL,
        width INTEGER,
        height INTEGER,
        created_at TEXT NOT NULL,
        last_used_at TEXT NOT NULL
      )`);
      // Source bytes plus an encoding name the stored file, so a repeat skips the encoder.
      database.run(`CREATE TABLE IF NOT EXISTS input_blob_aliases (
        source_sha256 TEXT NOT NULL,
        encoding TEXT NOT NULL,
        sha256 TEXT NOT NULL REFERENCES input_blobs(sha256),
        created_at TEXT NOT NULL,
        PRIMARY KEY (source_sha256, encoding)
      )`);
      // The store files each Persistent Job read, by asset position in its spec.
      database.run(`CREATE TABLE IF NOT EXISTS job_inputs (
        job_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        role TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        PRIMARY KEY (job_id, position)
      )`);
      database.run('CREATE INDEX IF NOT EXISTS idx_job_inputs_sha256 ON job_inputs(sha256)');
      // Legacy input files the user moved into the store, by Library-relative path. Old links
      // (browser state, exported specs) still open the file through this record.
      database.run(`CREATE TABLE IF NOT EXISTS input_store_moves (
        from_path TEXT PRIMARY KEY,
        sha256 TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        moved_at TEXT NOT NULL
      )`);
    },
  },
  {
    version: 43,
    name: 'catalog-content-sha256',
    migrate(database: Database) {
      const columns = new Set(
        (database.query('PRAGMA table_info(catalog_images)').all() as { name: string }[]).map(
          (column) => column.name,
        ),
      );
      // Content Identity: SHA-256 of the Library file. NULL: not hashed yet; '': unreadable.
      // Old rows fill in lazily, a bounded batch at a time.
      if (!columns.has('content_sha256')) {
        database.run('ALTER TABLE catalog_images ADD COLUMN content_sha256 TEXT');
      }
      database.run(
        `CREATE INDEX IF NOT EXISTS idx_catalog_images_content_sha256
           ON catalog_images(content_sha256, COALESCE(workspace_id, 'default'))`,
      );
    },
  },
  {
    version: 44,
    name: 'external-import-source-sha256',
    migrate(database: Database) {
      // A Library metadata edit changes the catalog hash without changing the source file.
      // Previous imports verify the linked Library copy on first use.
      const sourceHash = database
        .query(
          "SELECT 1 FROM pragma_table_info('external_import_index') WHERE name = 'source_sha256'",
        )
        .get();
      if (!sourceHash) {
        database.run('ALTER TABLE external_import_index ADD COLUMN source_sha256 TEXT');
      }
    },
  },
  {
    version: 45,
    name: 'draft-input-reservations',
    migrate(database: Database) {
      // Keep the revision even for an empty set: a late retry must not revive an old draft.
      database.run(`CREATE TABLE IF NOT EXISTS draft_inputs (
        profile TEXT NOT NULL,
        slot TEXT NOT NULL,
        revision INTEGER NOT NULL,
        digest TEXT NOT NULL,
        current_refs TEXT NOT NULL,
        previous_refs TEXT NOT NULL,
        PRIMARY KEY (profile, slot)
      )`);
    },
  },
  {
    version: 46,
    name: 'workflow-output-captures',
    migrate(database: Database) {
      // A receipt survives a rename or archive. Only purging its Catalog Entry releases it.
      database.run(`CREATE TABLE IF NOT EXISTS workflow_output_captures (
        identity_sha256 TEXT PRIMARY KEY NOT NULL,
        catalog_id TEXT NOT NULL UNIQUE REFERENCES catalog_images(id) ON DELETE CASCADE
      )`);
    },
  },
  {
    version: 47,
    name: 'catalog-read-indexes',
    migrate(database: Database) {
      // A batch lookup, a workflow URL check and an input move each ran once per item.
      database.run(
        'CREATE INDEX IF NOT EXISTS idx_catalog_batch ON catalog_images(batch_id) WHERE batch_id IS NOT NULL',
      );
      database.run(
        'CREATE INDEX IF NOT EXISTS idx_catalog_url ON catalog_images(public_url, is_deleted)',
      );
      database.run('CREATE INDEX IF NOT EXISTS idx_catalog_file ON catalog_images(file_path)');
      database.run(
        'CREATE INDEX IF NOT EXISTS idx_assets_live_created ON assets(created_at DESC) WHERE deleted_at IS NULL',
      );
      // A palette batch refreshes open galleries. Keep both the pending queue and display order indexed.
      database.run(`CREATE INDEX IF NOT EXISTS idx_catalog_pending_colors ON catalog_images(
        is_deleted, created_at DESC, id, COALESCE(workspace_id, 'default'))
        WHERE palette IS NULL`);
      database.run(`CREATE INDEX IF NOT EXISTS idx_catalog_colors ON catalog_images(
        is_deleted, color_sort IS NULL, color_sort, created_at DESC, id DESC,
        COALESCE(workspace_id, 'default'), color_mask, origin)`);
      // Index only facet values, not whole generation configs. Keep these expressions in sync with catalog.ts.
      const config = "CASE WHEN json_valid(generation_config) THEN generation_config ELSE '{}' END";
      database.run(`CREATE INDEX IF NOT EXISTS idx_catalog_facets ON catalog_images(
        is_deleted, COALESCE(workspace_id, 'default'), job_id, id,
        json_extract(${config}, '$.providerId'),
        json_extract(${config}, '$.recipeParams.presetId'),
        json_extract(${config}, '$.recipeParams.presetName'),
        ${config} -> '$.recipeParams.selectedStyles')`);
      database.run('CREATE INDEX IF NOT EXISTS idx_jobs_provider ON jobs(id, provider_id)');
      // Only a few jobs and standalone copies have wildcard picks. Keep the two candidate sets sparse.
      database.run(`CREATE INDEX IF NOT EXISTS idx_jobs_wildcards ON jobs(id)
        WHERE json_type(CASE WHEN json_valid(source_spec_json) THEN source_spec_json END,
          '$.metadata.wildcards.picks') IS NOT NULL`);
      database.run(`CREATE INDEX IF NOT EXISTS idx_catalog_wildcards ON catalog_images(id)
        WHERE job_id IS NULL AND json_type(CASE WHEN json_valid(generation_config) THEN generation_config END,
          '$.wildcardIndex') IS NOT NULL`);
      // Count tags and memberships without reading prompts or generation configs.
      database.run(`CREATE INDEX IF NOT EXISTS idx_catalog_labels ON catalog_images(
        is_deleted, COALESCE(workspace_id, 'default'), created_at DESC, id DESC, origin, tags, recipe_id)`);
    },
  },
  {
    version: 48,
    name: 'workspace-recent-styles',
    migrate(database: Database) {
      if (
        database
          .query("SELECT 1 FROM pragma_table_info('workspaces') WHERE name = 'recent_styles_json'")
          .get()
      )
        return;
      database.run('ALTER TABLE workspaces ADD COLUMN recent_styles_json TEXT');
    },
  },
  {
    version: 49,
    name: 'catalog-attachments',
    migrate(database: Database) {
      // A Model Attachment: one GLB in the Model Store per Catalog Entry (ADR 0023). No path is
      // stored; it follows from the hash and the current Studio Data Folder.
      database.run(`CREATE TABLE IF NOT EXISTS catalog_attachments (
        catalog_id TEXT NOT NULL REFERENCES catalog_images(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind = 'model'),
        format TEXT NOT NULL CHECK (format = 'glb'),
        sha256 TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        stats_json TEXT NOT NULL,
        source_catalog_id TEXT,
        job_id TEXT,
        recipe_id TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (catalog_id, kind)
      )`);
      database.run(
        'CREATE INDEX IF NOT EXISTS idx_catalog_attachments_sha256 ON catalog_attachments(sha256)',
      );
    },
  },
  {
    version: 50,
    name: 'workspace-move-undo',
    migrate(database: Database) {
      database.run(`CREATE TABLE IF NOT EXISTS catalog_workspace_moves (
        image_id TEXT PRIMARY KEY REFERENCES catalog_images(id) ON DELETE CASCADE,
        operation_id TEXT NOT NULL,
        snapshot TEXT NOT NULL
      )`);
      database.run(`CREATE TRIGGER IF NOT EXISTS invalidate_workspace_move
        AFTER UPDATE OF workspace_id ON catalog_images
        WHEN OLD.workspace_id IS NOT NEW.workspace_id BEGIN
          DELETE FROM catalog_workspace_moves WHERE image_id = OLD.id;
        END`);
    },
  },
] as const;

export const LATEST_DATABASE_SCHEMA_VERSION =
  DATABASE_MIGRATIONS.at(-1)?.version ?? BASELINE_SCHEMA_VERSION;

function hasStudioTables(database: Database) {
  return Boolean(
    database
      .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name <> 'schema_migrations'")
      .get(),
  );
}

function readAppliedVersions(database: Database) {
  const hasLedger = database
    .query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
    .get();
  if (!hasLedger) return new Set<number>();
  const rows = database.query('SELECT version FROM schema_migrations').all() as Array<{
    version: number;
  }>;
  return new Set(rows.map((row) => row.version));
}

/** The newest migration applied to the database, or null before the first. */
export function readSchemaVersion(database: Database) {
  const versions = [...readAppliedVersions(database)];
  return versions.length ? Math.max(...versions) : null;
}

/**
 * What opening this database would do, without doing it: nothing, pending migrations, or a
 * refusal because a newer Studio updated it or it predates the baseline.
 */
export function readSchemaState(database: Database): 'current' | 'pending' | 'newer' | 'too-old' {
  const applied = readAppliedVersions(database);
  if (applied.size && Math.max(...applied) > LATEST_DATABASE_SCHEMA_VERSION) return 'newer';
  if (!applied.has(BASELINE_SCHEMA_VERSION))
    return applied.size === 0 && !hasStudioTables(database) ? 'pending' : 'too-old';
  return DATABASE_MIGRATIONS.some((migration) => !applied.has(migration.version))
    ? 'pending'
    : 'current';
}

/** The newest pre-migration copy that this Studio can open, or null. */
function findOpenablePreMigrationBackup(databasePath: string) {
  const backupDir = path.join(path.dirname(databasePath), PRE_MIGRATION_BACKUP_DIR);
  const baseName = path.parse(databasePath).name;
  try {
    return (
      readdirSync(backupDir)
        .filter((name) => {
          const match = name.startsWith(`${baseName}-`) && /-schema-v(\d+)\.sqlite$/.exec(name);
          return match ? Number(match[1]) <= LATEST_DATABASE_SCHEMA_VERSION : false;
        })
        .sort()
        .map((name) => path.join(backupDir, name))
        .at(-1) ?? null
    );
  } catch {
    return null;
  }
}

/**
 * Stops before any write when the database predates the baseline, or when a newer Studio has
 * already migrated it past this build. An older build would otherwise run on a schema it does not
 * know: it mislabels new rows and handles shared reference files with older rules. A new database
 * passes.
 */
function assertSupportedSchema(database: Database, appliedVersions: Set<number>) {
  const file = database.filename && database.filename !== ':memory:' ? database.filename : null;
  const newest = appliedVersions.size ? Math.max(...appliedVersions) : null;
  if (newest !== null && newest > LATEST_DATABASE_SCHEMA_VERSION) {
    const backup = file ? findOpenablePreMigrationBackup(file) : null;
    throw withServerText(
      new Error(
        `Studio cannot open the database${file ? ` ${file}` : ''}: a newer Studio updated it to ` +
          `schema version ${newest}, and this Studio knows schema version ` +
          `${LATEST_DATABASE_SCHEMA_VERSION} and earlier. The database is unchanged. Update Studio ` +
          'to the newer version to keep using it.' +
          (backup
            ? ` The copy made before that update is ${backup}; it does not hold changes made since.`
            : ''),
      ),
      serverText(backup ? 'maintenance.newerSchemaCopy' : 'maintenance.newerSchema', {
        file: file ? ` ${file}` : '',
        found: newest,
        supported: LATEST_DATABASE_SCHEMA_VERSION,
        ...(backup && { backup }),
      }),
    );
  }
  if (appliedVersions.has(BASELINE_SCHEMA_VERSION)) return;
  if (appliedVersions.size === 0 && !hasStudioTables(database)) return;
  const found = newest !== null ? `schema version ${newest}` : 'no schema version';
  throw withServerText(
    new Error(
      `Studio cannot open the database${file ? ` ${file}` : ''}: it has ${found}, and this Studio opens schema ` +
        `version ${BASELINE_SCHEMA_VERSION} and later. The database is unchanged. To keep its data, ` +
        `open it once in Studio v0.2.0 (the release ZIP at ${BASELINE_UPDATE_RELEASE_URL}), which ` +
        'updates it to a supported version. Then open it in this Studio.',
    ),
    serverText(newest === null ? 'maintenance.unknownSchema' : 'maintenance.oldSchema', {
      file: file ? ` ${file}` : '',
      ...(newest !== null && { found: newest }),
      supported: BASELINE_SCHEMA_VERSION,
      url: BASELINE_UPDATE_RELEASE_URL,
    }),
  );
}

/** Folder beside the database file that holds the copies made before a migration. */
const PRE_MIGRATION_BACKUP_DIR = path.join('state', 'pre-migration');
const PRE_MIGRATION_BACKUP_LIMIT = 3;

/**
 * Copies an existing file database before pending migrations change it. VACUUM INTO writes one
 * consistent file that includes committed WAL pages. In-memory and new databases are skipped.
 * Studio never restores a copy by itself: a restore replaces the Library and needs the user.
 */
function writePreMigrationBackup(database: Database, fromVersion: number) {
  const databasePath = database.filename;
  if (!databasePath || databasePath === ':memory:') return;

  const backupDir = path.join(path.dirname(databasePath), PRE_MIGRATION_BACKUP_DIR);
  const baseName = path.parse(databasePath).name;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  // Timestamp first, so name order is time order for the retention below.
  const backupPath = path.join(backupDir, `${baseName}-${stamp}-schema-v${fromVersion}.sqlite`);
  // It takes its final name when it is complete, so a stopped start leaves no false backup.
  const partialPath = `${backupPath}.tmp`;
  try {
    mkdirSync(backupDir, { recursive: true });
    database.query('VACUUM INTO ?').run(partialPath);
    renameSync(partialPath, backupPath);
  } catch (error) {
    try {
      rmSync(partialPath, { force: true });
    } catch {
      // A locked partial copy must not hide the backup error below.
    }
    const reason = error instanceof Error ? error.message : String(error);
    const prefix =
      `Studio did not update the database from schema v${fromVersion} to v${LATEST_DATABASE_SCHEMA_VERSION}: ` +
      `the backup copy ${backupPath} failed (`;
    throw withServerText(
      new Error(
        prefix +
          reason +
          '). The database is unchanged. ' +
          'Free disk space or fix access to that folder, then start Studio again.',
        { cause: error },
      ),
      serverText('maintenance.migrationBackup', {
        from: fromVersion,
        to: LATEST_DATABASE_SCHEMA_VERSION,
        backup: backupPath,
        detailStart: prefix.length,
        detailEnd: prefix.length + reason.length,
      }),
    );
  }

  const backups = readdirSync(backupDir)
    .filter((name) => name.startsWith(`${baseName}-`) && /-schema-v\d+\.sqlite$/.test(name))
    .sort();
  for (const name of backups.slice(0, -PRE_MIGRATION_BACKUP_LIMIT)) {
    try {
      rmSync(path.join(backupDir, name), { force: true });
    } catch {
      // A locked old copy only uses disk space; the next migrating start removes it.
    }
  }
}

export function migrateDatabase(
  database: Database,
  /** Told what comes next, so a page can say it. It changes nothing of the migration. */
  onStep?: (step: 'backup' | 'database') => void,
) {
  const appliedVersions = readAppliedVersions(database);
  assertSupportedSchema(database, appliedVersions);
  const needsBaseline = !appliedVersions.has(BASELINE_SCHEMA_VERSION);
  const pending = DATABASE_MIGRATIONS.filter(
    (migration) => !appliedVersions.has(migration.version),
  );
  if (!needsBaseline && pending.length === 0) return;
  // A new database has nothing to protect; an existing one is at the baseline or later here.
  if (!needsBaseline) {
    onStep?.('backup');
    writePreMigrationBackup(database, Math.max(...appliedVersions));
  }
  onStep?.('database');

  database.transaction(() => {
    if (needsBaseline) {
      database.run(SCHEMA_MIGRATIONS_SQL);
      for (const sql of BASELINE_SCHEMA_SQL) database.run(sql);
      ensureDefaultWorkspaceRow(database);
      // Only a new database is eligible. Existing defaults are user settings too.
      setSettingValue(FIRST_LANGUAGE_PENDING, '1', now(), database);
      setSettingValue(FIRST_PROVIDER_PENDING, '1', now(), database);
    }
    const record = database.query(
      'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
    );
    if (needsBaseline) {
      BASELINE_STEP_NAMES.forEach((name, index) => record.run(index + 1, name, now()));
    }
    for (const migration of pending) {
      migration.migrate(database);
      record.run(migration.version, migration.name, now());
    }
  })();
}

export function migrateDb(db?: Database) {
  migrateDatabase(getDb(db));
}
