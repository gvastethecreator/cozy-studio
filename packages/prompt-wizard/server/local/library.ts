import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Database } from 'bun:sqlite';
import type { OrganizerPlan } from '../../../shared/src/organizer';
import { DEFAULT_ANALYSIS_PROVIDER_ID } from '../../domain/analysis/providers';
import { stripRetiredVisualAnalysisFields } from '../../domain/analysis/validation';
import { LibraryError, type LibraryErrorReason } from './errors';
import { assertImageEdge, decodeBase64 } from './images';
import {
  IMAGE_ID_PATTERN,
  LIBRARY_BACKUP_VERSION,
  READABLE_BACKUP_VERSIONS,
  RETIRED_PREFERENCE_KEYS,
  isImageMimeType,
  isLegacyBackupShape,
  parseLegacyBackup,
  normalizeRetiredVideoData,
  validatePreferences,
  validateSession,
  validateTrash,
  validateWorkspace,
  validateWorkspaceMeta,
  type BackupImage,
  type VersionedBackup,
} from './validate';

const BASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS documents (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);`;

/**
 * Version 4: one row per session. A session image is a Cozy catalog id; `images` holds
 * only the bytes of sessions migrated from v3 without a catalog id. Created after the backup.
 */
const SESSION_SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  version INTEGER NOT NULL,
  image_id TEXT,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_by_workspace ON sessions (workspace_id, position);
CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  mime_type TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  bytes BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS organizer_plans (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  source TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS organizer_plans_updated ON organizer_plans (updated_at DESC);`;

/**
 * Version of the stored documents, kept in `meta.schemaVersion` (absent means 1).
 * Version 2 removed the Cozy byte copies, the video and laboratory sessions and retired settings.
 * Version 3 moved the retired video format, presets and text (`normalizeRetiredVideoData`).
 * Version 4 moves each session to its own row; the project document keeps only
 * metadata, and the "No project" tray is marked with `inbox`. Inline image bytes move, once, to
 * `images` and stay there: Cozy's reference import re-encodes to WebP, so moving them to the
 * catalog would lose detail. New images enter Cozy's catalog and the session keeps the id.
 * The cleanup is idempotent: an older library runs every step, after the same backup.
 */
export const LIBRARY_SCHEMA_VERSION = 4;

const RETIRED_SESSION_MODES = new Set(['VIDEO_ANALYSIS', 'LABORATORY']);
const RETIRED_PROVIDER_IDS = new Set(['grok', 'antigravity', 'gemini']);
/** Names the inbox tray had before it was marked with `inbox` (both languages and the oldest). */
const LEGACY_INBOX_NAMES = new Set(['No project', 'Sin proyecto', 'Análisis Rápido']);
const BACKUP_ALIAS = 'cleanup_backup';

interface DocumentRow {
  id: string;
  body: string;
}

interface SessionRow {
  id: string;
  workspace_id: string;
  position: number;
  version: number;
  image_id: string | null;
  body: string;
}

export interface LibraryStatus {
  libraryId: string;
  revision: number;
  location: string;
  workspaceCount: number;
  trashCount: number;
}

export interface SessionWrite {
  session: Record<string, unknown>;
  version: number;
  missing?: string[];
}

type JsonRecord = Record<string, unknown>;

type WorkspaceMeta = JsonRecord & {
  id: string;
  version: number;
  deletedSessionIds?: string[];
  inbox?: boolean;
};

const PATCH_FORBIDDEN_KEYS = new Set(['id', 'version']);

export class LocalLibrary {
  private closed = false;

  constructor(
    private readonly db: Database,
    readonly filePath: string,
  ) {}

  open(): void {
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA busy_timeout = 5000');
    this.db.exec('PRAGMA synchronous = NORMAL');
    this.db.exec(BASE_SCHEMA);
    const existing = this.meta('libraryId') !== null;
    this.db
      .prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)')
      .run('libraryId', crypto.randomUUID());
    const version = this.schemaVersion();
    if (version > LIBRARY_SCHEMA_VERSION) {
      throw new LibraryError('invalid', 'newerVersion');
    }
    if (version === LIBRARY_SCHEMA_VERSION || !existing) {
      this.db.exec(SESSION_SCHEMA);
      if (!existing) this.setMeta('schemaVersion', String(LIBRARY_SCHEMA_VERSION));
      this.recoverInterruptedOrganizerPlans();
      return;
    }
    this.backupBeforeCleanup();
    this.transaction(() => {
      this.db.exec(SESSION_SCHEMA);
      this.cleanStoredData();
    });
    this.recoverInterruptedOrganizerPlans();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    // `true` finalizes the prepared statements; without it Bun keeps the file open on Windows,
    // and eraseLibrary could not delete it.
    this.db.close(true);
  }

  status(): LibraryStatus {
    const counts = this.counts();
    return {
      libraryId: this.meta('libraryId')!,
      revision: this.revision(),
      location: this.filePath,
      workspaceCount: counts.workspaces,
      trashCount: counts.trash,
    };
  }

  revision(): number {
    const value = this.meta('revision');
    if (value === null) return 0;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new LibraryError('invalid', 'revisionCorrupt');
    }
    return parsed;
  }

  /** Distinct Cozy catalog image IDs that have at least one analyzed session. */
  listAnalyzedCatalogIds(): string[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT json_extract(body, '$.media.catalogImageId') AS catalog_id
         FROM sessions
         WHERE json_valid(body)
           AND json_extract(body, '$.isAnalyzed') = 1
           AND json_extract(body, '$.media.catalogImageId') IS NOT NULL`,
      )
      .all() as Array<{ catalog_id: string | null }>;
    return rows.map((row) => row.catalog_id).filter((id): id is string => Boolean(id));
  }

  // --- Cozy Organizer plans ---------------------------------------------------------------

  listOrganizerPlans(limit = 20): OrganizerPlan[] {
    const clamped = Math.max(1, Math.min(50, Math.floor(limit)));
    const rows = this.db
      .prepare('SELECT body FROM organizer_plans ORDER BY updated_at DESC LIMIT ?')
      .all(clamped) as Array<{ body: string }>;
    return rows.map((row) => this.parseStored(row.body) as unknown as OrganizerPlan);
  }

  readOrganizerPlan(id: string): OrganizerPlan | null {
    const safeId = requireStoredId(id);
    const row = this.db.prepare('SELECT body FROM organizer_plans WHERE id = ?').get(safeId) as
      | { body: string }
      | undefined;
    return row ? (this.parseStored(row.body) as unknown as OrganizerPlan) : null;
  }

  saveOrganizerPlan(plan: OrganizerPlan): OrganizerPlan {
    const safeId = requireStoredId(plan.id);
    const body = JSON.stringify(plan);
    this.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO organizer_plans (id, status, source, updated_at, body)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             status = excluded.status,
             source = excluded.source,
             updated_at = excluded.updated_at,
             body = excluded.body`,
        )
        .run(safeId, plan.status, plan.source, plan.updatedAt, body);
      // A plan that wrote to the Library keeps its undo handle; only finished previews and
      // reversed runs beyond the newest 30 are pruned.
      this.db
        .prepare(
          `DELETE FROM organizer_plans
           WHERE status IN ('pending_review', 'confirmed', 'undone', 'cancelled')
             AND id NOT IN (
               SELECT id FROM organizer_plans ORDER BY updated_at DESC LIMIT 30
             )`,
        )
        .run();
    });
    return plan;
  }

  /**
   * A run that was applying or analyzing when Studio stopped cannot still be running. An
   * `applying` plan becomes `failed`, so its saved batches can be undone or finished; an
   * `analyzing` plan becomes `failed` with nothing written. Runs once when the library opens.
   */
  private recoverInterruptedOrganizerPlans(): void {
    const rows = this.db
      .prepare(`SELECT body FROM organizer_plans WHERE status IN ('applying', 'analyzing')`)
      .all() as Array<{ body: string }>;
    for (const row of rows) {
      const plan = this.parseStored(row.body) as unknown as OrganizerPlan;
      this.saveOrganizerPlan({
        ...plan,
        status: 'failed',
        progress: null,
        error: plan.status === 'applying' ? 'interrupted_apply' : 'interrupted_analysis',
        updatedAt: new Date().toISOString(),
      });
    }
  }

  /** Summarized text from analyzed Wizard sessions keyed by Cozy catalog image id. */
  listVisualSummariesByCatalogId(): Map<string, string> {
    const rows = this.db
      .prepare(
        `SELECT
           json_extract(body, '$.media.catalogImageId') AS catalog_id,
           json_extract(body, '$.name') AS session_name,
           json_extract(body, '$.analysis.summary') AS summary,
           json_extract(body, '$.analysis.sceneGraph.summary') AS scene_summary,
           json_extract(body, '$.analysis.transferableStyle.summary') AS style_summary
         FROM sessions
         WHERE json_valid(body)
           AND json_extract(body, '$.isAnalyzed') = 1
           AND json_extract(body, '$.media.catalogImageId') IS NOT NULL`,
      )
      .all() as Array<{
      catalog_id: string | null;
      session_name: unknown;
      summary: unknown;
      scene_summary: unknown;
      style_summary: unknown;
    }>;
    const map = new Map<string, string>();
    for (const row of rows) {
      if (!row.catalog_id) continue;
      const parts = [row.session_name, row.summary, row.scene_summary, row.style_summary]
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim());
      if (parts.length > 0) {
        map.set(row.catalog_id, parts.join(' ').slice(0, 600));
      }
    }
    return map;
  }

  // --- Projects ---------------------------------------------------------------------------

  /** Every project with its sessions, built from the rows. No image bytes. */
  listWorkspaces(): JsonRecord[] {
    const sessions = new Map<string, JsonRecord[]>();
    for (const row of this.db
      .prepare('SELECT * FROM sessions ORDER BY workspace_id, position')
      .all() as unknown as SessionRow[]) {
      const list = sessions.get(row.workspace_id) ?? [];
      list.push(this.sessionFromRow(row));
      sessions.set(row.workspace_id, list);
    }
    return this.rows('workspace').map((row) =>
      withSessions(this.parseStored(row.body), sessions.get(row.id) ?? []),
    );
  }

  readWorkspace(id: string): JsonRecord | null {
    const meta = this.readMeta(requireStoredId(id));
    return meta ? withSessions(meta, this.sessionsOf(meta.id)) : null;
  }

  /** `workspace.save`: metadata only. Sessions are written with `saveSession`. */
  saveWorkspace(value: unknown): JsonRecord {
    let saved!: JsonRecord;
    this.transaction(() => {
      const meta = this.writeWorkspaceMeta(value);
      saved = withSessions(meta, this.sessionsOf(meta.id));
    });
    return saved;
  }

  private writeWorkspaceMeta(value: unknown): WorkspaceMeta {
    const incoming = validateWorkspaceMeta(value) as WorkspaceMeta;
    const stored = this.readMeta(incoming.id);
    if (stored && stored.version !== incoming.version) {
      throw new LibraryError('conflict', 'projectChangedRefresh');
    }
    const next: WorkspaceMeta = { ...incoming, version: stored ? stored.version + 1 : 1 };
    // The tombstones and the tray mark belong to the library, not to the caller's copy.
    delete next.deletedSessionIds;
    if (stored?.deletedSessionIds?.length) next.deletedSessionIds = stored.deletedSessionIds;
    if (stored) {
      delete next.inbox;
      if (stored.inbox) next.inbox = true;
    } else if (next.inbox) {
      if (this.inboxId()) throw new LibraryError('conflict', 'inboxExists');
    } else delete next.inbox;
    this.putDocument('workspace', next.id, next);
    return next;
  }

  private requireWorkspace(id: string, version?: unknown): WorkspaceMeta {
    const workspace = this.readMeta(id);
    if (!workspace) throw new LibraryError('not_found', 'projectNotFound');
    if (version !== undefined && workspace.version !== version) {
      throw new LibraryError('conflict', 'projectChanged');
    }
    return workspace;
  }

  trashWorkspace(id: string, version: number): void {
    this.transaction(() => {
      const workspace = this.requireWorkspace(id, version);
      this.putDocument('trash', id, {
        id,
        type: 'WORKSPACE',
        data: withSessions(workspace, this.sessionsOf(id)),
        deletedAt: Date.now(),
      });
      this.db.prepare('DELETE FROM sessions WHERE workspace_id = ?').run(id);
      this.db.prepare("DELETE FROM documents WHERE kind = 'workspace' AND id = ?").run(id);
    });
  }

  mergeWorkspaces(
    targetId: string,
    sourceId: string,
    targetVersion: number,
    sourceVersion: number,
  ): JsonRecord {
    if (targetId === sourceId) throw new LibraryError('invalid', 'pickTwoProjects');
    let saved!: JsonRecord;
    this.transaction(() => {
      const target = this.requireWorkspace(targetId, targetVersion);
      this.requireWorkspace(sourceId, sourceVersion);
      let position = this.edgePosition(targetId, 'last');
      for (const row of this.sessionRows(sourceId)) {
        position += 1;
        this.db
          .prepare('UPDATE sessions SET workspace_id = ?, position = ? WHERE id = ?')
          .run(targetId, position, row.id);
      }
      const meta = this.bumpMeta({ ...target, updatedAt: Date.now() });
      this.db.prepare("DELETE FROM documents WHERE kind = 'workspace' AND id = ?").run(sourceId);
      saved = withSessions(meta, this.sessionsOf(targetId));
    });
    return saved;
  }

  deleteWorkspace(id: string): void {
    this.transaction(() => {
      const existing = this.readMeta(requireStoredId(id));
      if (!existing) return false;
      this.db.prepare('DELETE FROM sessions WHERE workspace_id = ?').run(id);
      this.db.prepare("DELETE FROM documents WHERE kind = 'workspace' AND id = ?").run(id);
      this.collectImages();
      return true;
    });
  }

  // --- Sessions ----------------------------------------------------------------------

  readSession(workspaceId: string, sessionId: string): JsonRecord {
    const row = this.sessionRow(requireStoredId(sessionId));
    if (!row || row.workspace_id !== workspaceId)
      throw new LibraryError('not_found', 'sessionNotFound');
    return this.sessionFromRow(row);
  }

  /**
   * `session.save`: writes one session row. A new session is created with version 1 at the top of
   * the project; an existing one needs its stored version.
   */
  saveSession(workspaceId: unknown, value: unknown): SessionWrite {
    const projectId = requireStoredId(workspaceId);
    let saved!: SessionWrite;
    this.transaction(() => {
      const workspace = this.requireWorkspace(projectId);
      const incoming = validateSession(cleanSessionForWrite(value));
      const id = String(incoming.id);
      const row = this.sessionRow(id);
      let version = 1;
      let position: number;
      if (row) {
        if (row.workspace_id !== projectId)
          throw new LibraryError('conflict', 'sessionOtherProject');
        if (row.version !== incoming.version) throw sessionConflict();
        version = row.version + 1;
        position = row.position;
      } else {
        if (workspace.deletedSessionIds?.includes(id)) {
          throw new LibraryError('conflict', 'sessionTrashed');
        }
        position = this.edgePosition(projectId, 'first') - 1;
      }
      saved = { session: this.putSession(projectId, position, version, incoming, row), version };
    });
    return saved;
  }

  /**
   * `session.patch`: replaces top-level keys and upserts Cozy receipts by `requestId`, in one
   * transaction and one new version. Receipts for prompts or pieces that no longer exist are
   * dropped and reported in `missing`.
   */
  patchSession(workspaceId: unknown, sessionId: unknown, patch: unknown): SessionWrite {
    const projectId = requireStoredId(workspaceId);
    const id = requireStoredId(sessionId);
    const input = objectValue(patch, 'patchMalformed');
    if (Object.keys(input).some((key) => !['version', 'set', 'receipts'].includes(key)))
      throw new LibraryError('invalid', 'patchMalformed');
    let saved!: SessionWrite;
    this.transaction(() => {
      const row = this.sessionRow(id);
      if (!row || row.workspace_id !== projectId)
        throw new LibraryError('not_found', 'sessionNotFound');
      if (input.version !== undefined && input.version !== row.version) throw sessionConflict();
      const session = this.sessionFromRow(row);
      if (input.set !== undefined) {
        const set = objectValue(input.set, 'patchMalformed');
        for (const [key, value] of Object.entries(set)) {
          if (PATCH_FORBIDDEN_KEYS.has(key)) throw new LibraryError('invalid', 'patchIdVersion');
          if (value === null) delete session[key];
          else if (value !== undefined) session[key] = value;
        }
      }
      const missing = input.receipts === undefined ? [] : applyReceipts(session, input.receipts);
      const next = validateSession(cleanSessionForWrite(session));
      const version = row.version + 1;
      saved = {
        session: this.putSession(projectId, row.position, version, next, row),
        version,
        missing,
      };
    });
    return saved;
  }

  trashSession(workspaceId: string, sessionId: string, version: number): JsonRecord {
    let saved!: JsonRecord;
    this.transaction(() => {
      const workspace = this.requireWorkspace(workspaceId, version);
      const row = this.sessionRow(sessionId);
      if (!row || row.workspace_id !== workspaceId)
        throw new LibraryError('not_found', 'sessionNotFound');
      this.putDocument('trash', sessionId, {
        id: sessionId,
        type: 'SESSION',
        data: this.sessionFromRow(row),
        workspaceId,
        deletedAt: Date.now(),
      });
      this.db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
      const meta = this.bumpMeta({
        ...workspace,
        updatedAt: Date.now(),
        deletedSessionIds: [...new Set([...(workspace.deletedSessionIds ?? []), sessionId])],
      });
      saved = withSessions(meta, this.sessionsOf(workspaceId));
    });
    return saved;
  }

  // --- Images kept from v3 -------------------------------------------------------

  /** The bytes a v3 session kept (`media.imageId`), for the image route and the MCP tools. */
  readImage(imageId: string): { mimeType: string; bytes: Uint8Array } | null {
    if (!IMAGE_ID_PATTERN.test(imageId)) return null;
    const row = this.db.prepare('SELECT mime_type, bytes FROM images WHERE id = ?').get(imageId) as
      | { mime_type: string; bytes: Uint8Array }
      | undefined;
    return row ? { mimeType: row.mime_type, bytes: row.bytes } : null;
  }

  // --- Trash ------------------------------------------------------------------------------

  restoreTrash(id: string): JsonRecord {
    let saved!: JsonRecord;
    this.transaction(() => {
      const item = this.readDocument('trash', requireStoredId(id));
      if (!item) throw new LibraryError('not_found', 'trashItemNotFound');
      if (item.type === 'WORKSPACE') {
        if (this.readMeta(id)) throw new LibraryError('conflict', 'projectIdExists');
        const workspace = validateWorkspace(item.data);
        // A tray restored next to a newer tray becomes an ordinary project.
        if (workspace.inbox && this.inboxId()) delete workspace.inbox;
        const meta = this.writeWorkspaceMeta({ ...workspace, version: 0 });
        let position = 0;
        for (const session of workspace.sessions as JsonRecord[]) {
          if (this.sessionRow(String(session.id)))
            throw new LibraryError('conflict', 'sessionExists');
          this.putSession(id, position++, Number(session.version) || 1, session, undefined);
        }
        saved = withSessions(meta, this.sessionsOf(id));
      } else if (item.type === 'SESSION') {
        const workspaceId = requireStoredId(item.workspaceId);
        const workspace = this.requireWorkspace(workspaceId);
        if (this.sessionRow(id)) throw new LibraryError('conflict', 'sessionExists');
        const session = validateSession(item.data);
        this.putSession(
          workspaceId,
          this.edgePosition(workspaceId, 'first') - 1,
          Number(session.version) || 1,
          session,
          undefined,
        );
        const meta = this.bumpMeta({
          ...workspace,
          updatedAt: Date.now(),
          deletedSessionIds: (workspace.deletedSessionIds ?? []).filter((item) => item !== id),
        });
        saved = withSessions(meta, this.sessionsOf(workspaceId));
      } else throw new LibraryError('invalid', 'notProjectOrSession');
      this.db.prepare("DELETE FROM documents WHERE kind = 'trash' AND id = ?").run(id);
    });
    return saved;
  }

  listTrash(): JsonRecord[] {
    return this.listKind('trash');
  }

  saveTrash(value: unknown): JsonRecord {
    const item = validateTrash(value);
    this.transaction(() => this.putDocument('trash', String(item.id), item));
    return item;
  }

  deleteTrash(id: string): void {
    this.transaction(() => {
      const existing = this.readDocument('trash', requireStoredId(id));
      if (!existing) return false;
      this.db.prepare("DELETE FROM documents WHERE kind = 'trash' AND id = ?").run(id);
      this.collectImages();
      return true;
    });
  }

  clearTrash(): void {
    this.transaction(() => {
      const row = this.db
        .prepare(`SELECT COUNT(*) AS n FROM documents WHERE kind = 'trash'`)
        .get() as { n: number } | undefined;
      if (Number(row?.n ?? 0) === 0) return false;
      this.db.prepare(`DELETE FROM documents WHERE kind = 'trash'`).run();
      this.collectImages();
      return true;
    });
  }

  // --- Settings and backups ---------------------------------------------------------------

  readSettings(): JsonRecord | null {
    const value = this.meta('preferences');
    if (value === null) return null;
    try {
      return validatePreferences(JSON.parse(value) as unknown);
    } catch (error) {
      if (error instanceof LibraryError) throw error;
      throw new LibraryError('invalid', 'preferencesCorrupt');
    }
  }

  saveSettings(value: unknown): JsonRecord {
    const preferences = validatePreferences(value);
    const encoded = JSON.stringify(preferences);
    if (this.meta('preferences') === encoded) return preferences;
    this.transaction(() => this.setMeta('preferences', encoded));
    return preferences;
  }

  patchSettings(value: unknown): JsonRecord {
    const patch = validatePreferences(value);
    let preferences!: JsonRecord;
    this.transaction(() => {
      preferences = validatePreferences({ ...this.readSettings(), ...patch });
      this.setMeta('preferences', JSON.stringify(preferences));
    });
    return preferences;
  }

  exportBackup(): VersionedBackup {
    this.db.exec('BEGIN');
    try {
      const workspaces = this.listWorkspaces();
      const trash = this.listTrash();
      const referenced = referencedImageIds(workspaces, trash);
      const images: BackupImage[] = [];
      for (const imageId of referenced) {
        const image = this.readImage(imageId);
        if (image)
          images.push({
            id: imageId,
            mimeType: image.mimeType,
            data: Buffer.from(image.bytes).toString('base64'),
          });
      }
      const backup: VersionedBackup = {
        schemaVersion: LIBRARY_BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        revision: this.revision(),
        workspaces,
        trash,
        images,
        preferences: this.readSettings(),
      };
      this.db.exec('COMMIT');
      return backup;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /**
   * Replaces the library. Older backups pass through the same cleanup as the stored data; their
   * inline images move to `images`.
   */
  importBackup(value: unknown): VersionedBackup {
    // Old exports contain documents only; they must not erase settings.
    const input = isLegacyBackupShape(value)
      ? {
          schemaVersion: 3,
          ...parseLegacyBackup(JSON.stringify(value)),
          preferences: this.readSettings(),
        }
      : objectValue(value, 'backupMalformed');
    if (!READABLE_BACKUP_VERSIONS.includes(Number(input.schemaVersion))) {
      throw new LibraryError('invalid', 'backupNoVersion');
    }
    if (!Array.isArray(input.workspaces) || !Array.isArray(input.trash)) {
      throw new LibraryError('invalid', 'backupMalformed');
    }
    const preferences =
      input.preferences === null || input.preferences === undefined
        ? null
        : validatePreferences(cleanPreferences(input.preferences));
    const images = new Map<string, PendingImage>();
    for (const image of Array.isArray(input.images) ? input.images : []) {
      const pending = decodeBackupImage(image);
      images.set(pending.id, pending);
    }
    const extract = (data: string, mimeType: unknown) => {
      const pending = decodePendingImage(data, mimeType);
      images.set(pending.id, pending);
      return pending;
    };
    const startingRevision = this.revision();
    const workspaces = input.workspaces.map((item) =>
      validateWorkspace(cleanWorkspace(item, extract)),
    );
    const trash = input.trash
      .map((item) => cleanTrashItem(item, extract))
      .filter((item) => item !== null)
      .map((item) => validateTrash(item));
    const needed = referencedImageIds(workspaces, trash);
    for (const imageId of needed) {
      if (!images.has(imageId)) throw new LibraryError('invalid', 'backupMissingImage');
    }
    this.transaction(() => {
      if (this.revision() !== startingRevision)
        throw new LibraryError('conflict', 'libraryChangedRestore');
      this.db.prepare("DELETE FROM documents WHERE kind IN ('workspace', 'trash')").run();
      this.db.prepare('DELETE FROM sessions').run();
      this.db.prepare('DELETE FROM images').run();
      for (const imageId of needed) {
        const image = images.get(imageId)!;
        this.insertImage(imageId, image.mimeType, image.size, image.bytes);
      }
      const ids = new Set<string>();
      for (const workspace of workspaces) {
        const id = String(workspace.id);
        if (ids.has(id)) throw new LibraryError('invalid', 'backupDuplicateIds');
        ids.add(id);
        const { sessions, ...meta } = workspace;
        meta.version = Math.max(startingRevision, Number(meta.version)) + 1;
        this.putDocument('workspace', id, meta);
        let position = 0;
        for (const session of sessions as JsonRecord[]) {
          if (this.sessionRow(String(session.id)))
            throw new LibraryError('invalid', 'backupDuplicateIds');
          this.putSession(id, position++, Number(session.version) || 1, session, undefined);
        }
      }
      const trashIds = new Set<string>();
      for (const item of trash) {
        if (trashIds.has(String(item.id))) throw new LibraryError('invalid', 'backupDuplicateIds');
        trashIds.add(String(item.id));
        this.putDocument('trash', String(item.id), item);
      }
      if (preferences === null) this.db.prepare(`DELETE FROM meta WHERE key = 'preferences'`).run();
      else this.setMeta('preferences', JSON.stringify(preferences));
      this.verifyImportedCounts(workspaces, trash);
    });
    return this.exportBackup();
  }

  // --- Schema steps -----------------------------------------------------------------------

  private schemaVersion(): number {
    const value = this.meta('schemaVersion');
    if (value === null) return 1;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new LibraryError('invalid', 'libraryVersionCorrupt');
    }
    return parsed;
  }

  /** Writes `<file>.bak-<date>` with VACUUM INTO and reads it back before the cleanup. */
  private backupBeforeCleanup(): void {
    if (this.filePath === ':memory:') return;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    let target = `${this.filePath}.bak-${stamp}`;
    for (let index = 2; existsSync(target); index += 1) {
      target = `${this.filePath}.bak-${stamp}-${index}`;
    }
    try {
      this.db.prepare('VACUUM INTO ?').run(target);
      this.verifyBackup(target);
    } catch (error) {
      try {
        if (existsSync(target)) rmSync(target, { force: true });
      } catch {
        /* A locked partial copy must not hide the error below. */
      }
      const reason = error instanceof Error ? ` (${error.message})` : '';
      throw new LibraryError('invalid', 'backupCopyFailed', { target, detail: reason });
    }
  }

  /** The copy passes `integrity_check`, has the same rows and every document parses. */
  private verifyBackup(target: string): void {
    this.db.prepare(`ATTACH DATABASE ? AS ${BACKUP_ALIAS}`).run(target);
    try {
      const check = this.db.prepare(`PRAGMA ${BACKUP_ALIAS}.integrity_check`).get() as
        | JsonRecord
        | undefined;
      if (!check || Object.values(check)[0] !== 'ok') throw new Error('integrity_check');
      for (const table of ['documents', 'meta']) {
        const source = this.db.prepare(`SELECT COUNT(*) AS n FROM main.${table}`).get() as {
          n: number;
        };
        const copy = this.db
          .prepare(`SELECT COUNT(*) AS n FROM ${BACKUP_ALIAS}.${table}`)
          .get() as { n: number };
        if (Number(source.n) !== Number(copy.n)) throw new Error(`${table} count`);
      }
      for (const row of this.db.prepare(`SELECT body FROM ${BACKUP_ALIAS}.documents`).all() as {
        body: string;
      }[]) {
        JSON.parse(row.body);
      }
    } finally {
      this.db.exec(`DETACH DATABASE ${BACKUP_ALIAS}`);
    }
  }

  /** One-time cleanup to the current schema version. Runs inside the caller's transaction. */
  private cleanStoredData(): void {
    const extract = (data: string, mimeType: unknown) => {
      const pending = decodePendingImage(data, mimeType);
      if (!this.imageExists(pending.id))
        this.insertImage(pending.id, pending.mimeType, pending.size, pending.bytes);
      return pending;
    };
    let inboxMarked = false;
    for (const row of this.rows('workspace')) {
      const stored = parseLoose(row.body);
      if (!stored) continue;
      const cleaned = cleanWorkspace(stored, extract) as JsonRecord;
      const sessions = Array.isArray(cleaned.sessions) ? (cleaned.sessions as unknown[]) : [];
      const { sessions: _sessions, revivedSessionIds: _revived, ...meta } = cleaned;
      if (!inboxMarked && typeof meta.name === 'string' && LEGACY_INBOX_NAMES.has(meta.name)) {
        meta.inbox = true;
        inboxMarked = true;
      }
      // A browser holding the old snapshot must not write it back.
      meta.version = Number.isInteger(stored.version) ? Number(stored.version) + 1 : 1;
      this.putDocument('workspace', row.id, meta);
      let position = 0;
      for (const value of sessions) {
        if (!isRecord(value) || typeof value.id !== 'string') continue;
        const version = Number.isInteger(value.version) ? Number(value.version) : 1;
        this.putSession(row.id, position++, version, { ...value, version }, undefined);
      }
    }
    for (const row of this.rows('trash')) {
      const stored = parseLoose(row.body);
      if (!stored) continue;
      const cleaned = cleanTrashItem(stored, extract);
      if (cleaned === null) {
        this.db.prepare("DELETE FROM documents WHERE kind = 'trash' AND id = ?").run(row.id);
      } else if (JSON.stringify(cleaned) !== row.body) {
        this.putDocument('trash', row.id, cleaned);
      }
    }
    const preferences = this.meta('preferences');
    const parsed = preferences === null ? null : parseLoose(preferences);
    if (parsed) {
      const cleaned = JSON.stringify(cleanPreferences(parsed));
      if (cleaned !== preferences) this.setMeta('preferences', cleaned);
    }
    this.db.exec('DROP TABLE IF EXISTS cozy_assets');
    this.db.prepare(`DELETE FROM meta WHERE key LIKE 'migration:%'`).run();
    this.setMeta('schemaVersion', String(LIBRARY_SCHEMA_VERSION));
  }

  // --- Rows -------------------------------------------------------------------------------

  private transaction(work: () => boolean | void, bumpRevision = true): void {
    this.db.exec('BEGIN IMMEDIATE');
    let open = true;
    try {
      const revisionBefore = this.revision();
      const changed = work();
      if (bumpRevision && changed !== false && this.revision() === revisionBefore) {
        this.setMeta('revision', String(revisionBefore + 1));
      }
      this.db.exec('COMMIT');
      open = false;
    } catch (error) {
      if (open) {
        try {
          this.db.exec('ROLLBACK');
        } catch {
          /* The transaction already ended. */
        }
      }
      if (error instanceof LibraryError) throw error;
      const message = error instanceof Error ? error.message : '';
      if (message.includes('SQLITE_BUSY') || message.includes('database is locked')) {
        throw new LibraryError('conflict', 'libraryBusy');
      }
      throw error;
    }
  }

  private verifyImportedCounts(workspaces: JsonRecord[], trash: JsonRecord[]): void {
    const sessions = workspaces.reduce(
      (total, workspace) => total + (workspace.sessions as unknown[]).length,
      0,
    );
    const counts = this.counts();
    const storedSessions = this.db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as {
      n: number;
    };
    if (
      counts.workspaces !== workspaces.length ||
      counts.trash !== trash.length ||
      Number(storedSessions.n) !== sessions
    )
      throw new LibraryError('invalid', 'copyVerifyFailed');
  }

  private counts(): { workspaces: number; trash: number } {
    const documents = this.db
      .prepare(`SELECT kind, COUNT(*) AS n FROM documents GROUP BY kind`)
      .all() as { kind: string; n: number }[];
    const count = (kind: string) => Number(documents.find((row) => row.kind === kind)?.n ?? 0);
    return { workspaces: count('workspace'), trash: count('trash') };
  }

  private rows(kind: string): DocumentRow[] {
    return this.db
      .prepare('SELECT id, body FROM documents WHERE kind = ? ORDER BY id')
      .all(kind) as unknown as DocumentRow[];
  }

  private listKind(kind: string): JsonRecord[] {
    return this.rows(kind).map((row) => this.parseStored(row.body));
  }

  private readDocument(kind: string, id: string): JsonRecord | null {
    const row = this.db
      .prepare('SELECT body FROM documents WHERE kind = ? AND id = ?')
      .get(kind, id) as { body: string } | undefined;
    return row ? this.parseStored(row.body) : null;
  }

  private readMeta(id: string): WorkspaceMeta | null {
    const meta = this.readDocument('workspace', id) as WorkspaceMeta | null;
    if (meta && !Number.isInteger(meta.version))
      throw new LibraryError('invalid', 'projectCorrupt');
    return meta;
  }

  private bumpMeta(meta: WorkspaceMeta): WorkspaceMeta {
    const next = { ...meta, version: meta.version + 1 };
    if (!next.deletedSessionIds?.length) delete next.deletedSessionIds;
    this.putDocument('workspace', next.id, next);
    return next;
  }

  private inboxId(): string | null {
    for (const row of this.rows('workspace'))
      if (parseLoose(row.body)?.inbox === true) return row.id;
    return null;
  }

  private sessionRow(id: string): SessionRow | null {
    return (
      (this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined) ??
      null
    );
  }

  private sessionRows(workspaceId: string): SessionRow[] {
    return this.db
      .prepare('SELECT * FROM sessions WHERE workspace_id = ? ORDER BY position')
      .all(workspaceId) as unknown as SessionRow[];
  }

  private sessionsOf(workspaceId: string): JsonRecord[] {
    return this.sessionRows(workspaceId).map((row) => this.sessionFromRow(row));
  }

  private sessionFromRow(row: SessionRow): JsonRecord {
    return { ...this.parseStored(row.body), version: Number(row.version) };
  }

  /** Lowest (`first`) or highest (`last`) position in a project; 0 when it has no sessions. */
  private edgePosition(workspaceId: string, edge: 'first' | 'last'): number {
    const row = this.db
      .prepare(
        `SELECT ${edge === 'first' ? 'MIN' : 'MAX'}(position) AS p FROM sessions WHERE workspace_id = ?`,
      )
      .get(workspaceId) as { p: number | null } | undefined;
    return Number(row?.p ?? 0);
  }

  /** Writes one validated session row. Checks its image and collects an image it dropped. */
  private putSession(
    workspaceId: string,
    position: number,
    version: number,
    session: JsonRecord,
    previous: SessionRow | null | undefined,
  ): JsonRecord {
    const media = session.media as { imageId?: string } | undefined;
    const imageId = media?.imageId ?? null;
    if (imageId && !this.imageExists(imageId))
      throw new LibraryError('invalid', 'sessionImageMissing');
    const stored = { ...session, version };
    this.db
      .prepare(`
      INSERT INTO sessions (id, workspace_id, position, version, image_id, body)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET workspace_id = excluded.workspace_id,
        position = excluded.position, version = excluded.version,
        image_id = excluded.image_id, body = excluded.body
    `)
      .run(String(session.id), workspaceId, position, version, imageId, JSON.stringify(stored));
    if (previous?.image_id && previous.image_id !== imageId) this.collectImages();
    return stored;
  }

  private imageExists(imageId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 AS found FROM images WHERE id = ?').get(imageId));
  }

  private insertImage(
    imageId: string,
    mimeType: string,
    size: { width: number; height: number },
    bytes: Uint8Array,
  ): void {
    this.db
      .prepare(
        'INSERT INTO images (id, mime_type, width, height, created_at, bytes) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(imageId, mimeType, size.width, size.height, Date.now(), bytes);
  }

  /** Drops kept v3 images that no session or trash item uses any more. */
  private collectImages(): void {
    const used = new Set(
      (
        this.db
          .prepare('SELECT DISTINCT image_id AS id FROM sessions WHERE image_id IS NOT NULL')
          .all() as { id: string }[]
      ).map((row) => row.id),
    );
    for (const imageId of referencedImageIds([], this.listKind('trash'))) used.add(imageId);
    for (const row of this.db.prepare('SELECT id FROM images').all() as { id: string }[]) {
      if (!used.has(row.id)) this.db.prepare('DELETE FROM images WHERE id = ?').run(row.id);
    }
  }

  private parseStored(body: string): JsonRecord {
    const value = parseLoose(body);
    if (!value) throw new LibraryError('invalid', 'recordCorrupt');
    return value;
  }

  private putDocument(kind: string, id: string, value: unknown): void {
    this.db
      .prepare(`
      INSERT INTO documents (kind, id, body) VALUES (?, ?, ?)
      ON CONFLICT(kind, id) DO UPDATE SET body = excluded.body
    `)
      .run(kind, id, JSON.stringify(value));
  }

  private meta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  private setMeta(key: string, value: string): void {
    this.db
      .prepare(`
      INSERT INTO meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `)
      .run(key, value);
  }
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseLoose(body: string): JsonRecord | null {
  try {
    const value = JSON.parse(body) as unknown;
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function withSessions(meta: JsonRecord, sessions: JsonRecord[]): JsonRecord {
  const latest = sessions.reduce(
    (time, session) => Math.max(time, Number(session.updatedAt) || 0),
    Number(meta.updatedAt) || 0,
  );
  return { ...meta, updatedAt: latest, sessions };
}

function sessionConflict(): LibraryError {
  return new LibraryError('conflict', 'sessionChangedElsewhere');
}

/** A session on its way in: the same normalization as the stored data, before validation. */
function cleanSessionForWrite(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const session = normalizeRetiredVideoData(value);
  if (isRecord(session.visualAnalysis))
    session.visualAnalysis = stripRetiredVisualAnalysisFields(session.visualAnalysis);
  return session;
}

/** Upserts receipts by `requestId`. Returns the prompt or piece ids that no longer exist. */
function applyReceipts(session: JsonRecord, value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 1_000)
    throw new LibraryError('invalid', 'receiptsInvalid');
  const missing = new Set<string>();
  for (const entry of value) {
    const item = objectValue(entry, 'receiptMalformed');
    const receipt = objectValue(item.receipt, 'receiptMalformed');
    if (
      typeof receipt.requestId !== 'string' ||
      !receipt.requestId ||
      receipt.requestId.length > 200
    )
      throw new LibraryError('invalid', 'receiptNoRequestId');
    const byResult = typeof item.resultId === 'string';
    const targetId = byResult ? item.resultId : item.elementId;
    if (typeof targetId !== 'string' || (byResult && item.elementId !== undefined))
      throw new LibraryError('invalid', 'receiptNeedsTarget');
    const list = byResult ? session.results : session.elements;
    const key = byResult ? 'cozyGenerations' : 'generations';
    const target = Array.isArray(list)
      ? (list as unknown[]).find((candidate) => isRecord(candidate) && candidate.id === targetId)
      : undefined;
    if (!isRecord(target)) {
      missing.add(targetId);
      continue;
    }
    const receipts = Array.isArray(target[key]) ? (target[key] as unknown[]) : [];
    const index = receipts.findIndex(
      (existing) => isRecord(existing) && existing.requestId === receipt.requestId,
    );
    target[key] =
      index < 0
        ? [...receipts, receipt]
        : receipts.map((existing, position) => (position === index ? receipt : existing));
  }
  return [...missing];
}

interface PendingImage {
  id: string;
  mimeType: string;
  size: { width: number; height: number };
  bytes: Uint8Array;
}

type ExtractImage = (data: string, mimeType: unknown) => PendingImage;

function decodePendingImage(data: string, mimeType: unknown): PendingImage {
  if (!isImageMimeType(mimeType)) throw new LibraryError('invalid', 'imageTypeInvalid');
  const bytes = decodeBase64(data);
  const size = assertImageEdge(bytes, mimeType);
  return { id: createHash('sha256').update(bytes).digest('hex'), mimeType, size, bytes };
}

function decodeBackupImage(value: unknown): PendingImage {
  const image = objectValue(value, 'backupImageMalformed');
  if (typeof image.data !== 'string') throw new LibraryError('invalid', 'backupImageMalformed');
  const pending = decodePendingImage(image.data, image.mimeType);
  if (image.id !== pending.id) throw new LibraryError('invalid', 'backupImageIdMismatch');
  return pending;
}

/** Image ids used by projects (with their sessions) and by trash items. */
function referencedImageIds(workspaces: JsonRecord[], trash: JsonRecord[]): Set<string> {
  const ids = new Set<string>();
  const fromSession = (session: unknown) => {
    if (!isRecord(session) || !isRecord(session.media)) return;
    if (typeof session.media.imageId === 'string') ids.add(session.media.imageId);
  };
  const fromWorkspace = (workspace: unknown) => {
    if (isRecord(workspace) && Array.isArray(workspace.sessions))
      workspace.sessions.forEach(fromSession);
  };
  workspaces.forEach(fromWorkspace);
  for (const item of trash) {
    if (item.type === 'SESSION') fromSession(item.data);
    else if (item.type === 'WORKSPACE') fromWorkspace(item.data);
  }
  return ids;
}

/**
 * Null drops the session: video and laboratory sessions are removed with their data. Inline image
 * bytes (versions 1–3) move to `images` through `extract`; the session keeps the id.
 */
function cleanSession(value: unknown, extract: ExtractImage): unknown {
  if (!isRecord(value)) return value;
  if (typeof value.mode === 'string' && RETIRED_SESSION_MODES.has(value.mode)) return null;
  const { labChat: _labChat, ...session } = value;
  // Extractor and gallery sessions hold an image analysis; they stay as image sessions.
  if (typeof session.mode === 'string' && session.mode !== 'ANALYZER') session.mode = 'ANALYZER';
  const media = session.media;
  if (
    isRecord(media) &&
    (media.type === 'VIDEO' ||
      (typeof media.mimeType === 'string' && media.mimeType.startsWith('video/')))
  ) {
    delete session.media;
  } else if (isRecord(media)) {
    session.media = cleanMedia(media, extract);
  }
  if (Array.isArray(session.results)) session.results = session.results.map(cleanResult);
  const cleaned = normalizeRetiredVideoData(session);
  if (isRecord(cleaned.visualAnalysis))
    cleaned.visualAnalysis = stripRetiredVisualAnalysisFields(cleaned.visualAnalysis);
  return cleaned;
}

function cleanMedia(media: JsonRecord, extract: ExtractImage): JsonRecord | undefined {
  const { data, previewUrl, thumbnail: _thumbnail, storageUrl: _storageUrl, ...kept } = media;
  if (typeof kept.imageId === 'string') return kept;
  const inline =
    typeof data === 'string' && data
      ? data
      : typeof previewUrl === 'string' && previewUrl.startsWith('data:')
        ? previewUrl.slice(previewUrl.indexOf(',') + 1)
        : '';
  // A session whose image cannot be read keeps its report, without the image.
  if (!inline) return undefined;
  try {
    const image = extract(inline, kept.mimeType);
    return { ...kept, imageId: image.id, width: image.size.width, height: image.size.height };
  } catch (error) {
    if (error instanceof LibraryError) return undefined;
    throw error;
  }
}

/** Generation receipts keep the catalog ids; the local byte copies are gone. */
function cleanResult(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.cozyGenerations)) return value;
  return {
    ...value,
    cozyGenerations: value.cozyGenerations.map((link) => {
      if (!isRecord(link)) return link;
      const { localCopies: _localCopies, ...kept } = link;
      return kept;
    }),
  };
}

function cleanWorkspace(value: unknown, extract: ExtractImage): unknown {
  if (!isRecord(value) || !Array.isArray(value.sessions)) return value;
  const removed: string[] = [];
  const sessions: unknown[] = [];
  for (const session of value.sessions) {
    const cleaned = cleanSession(session, extract);
    if (cleaned !== null) sessions.push(cleaned);
    else if (isRecord(session) && typeof session.id === 'string') removed.push(session.id);
  }
  const { revivedSessionIds: _revived, ...workspace } = value;
  if (!removed.length) return { ...workspace, sessions };
  const deleted = Array.isArray(value.deletedSessionIds) ? value.deletedSessionIds : [];
  return { ...workspace, sessions, deletedSessionIds: [...new Set([...deleted, ...removed])] };
}

function cleanTrashItem(value: unknown, extract: ExtractImage): unknown {
  if (!isRecord(value)) return value;
  if (value.type === 'SESSION') {
    const data = cleanSession(value.data, extract);
    return data === null ? null : { ...value, data };
  }
  if (value.type === 'WORKSPACE') return { ...value, data: cleanWorkspace(value.data, extract) };
  return value;
}

function cleanPreferences(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const preferences = { ...value };
  for (const key of RETIRED_PREFERENCE_KEYS) delete preferences[key];
  if (
    typeof preferences.analysisProviderId === 'string' &&
    RETIRED_PROVIDER_IDS.has(preferences.analysisProviderId)
  ) {
    preferences.analysisProviderId = DEFAULT_ANALYSIS_PROVIDER_ID;
  }
  return preferences;
}

function objectValue(value: unknown, reason: LibraryErrorReason): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new LibraryError('invalid', reason);
  return value as JsonRecord;
}

function requireStoredId(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 200) {
    throw new LibraryError('invalid', 'payload', { detail: 'The id is not valid.' });
  }
  return value;
}

export function openLibrary(filePath: string): LocalLibrary {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const database = new Database(filePath);
  const library = new LocalLibrary(database, filePath);
  try {
    library.open();
  } catch (error) {
    try {
      database.close();
    } catch {
      /* The open already failed. */
    }
    throw error;
  }
  return library;
}
