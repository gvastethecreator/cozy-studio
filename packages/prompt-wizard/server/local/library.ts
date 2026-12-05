import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { Database } from 'bun:sqlite';
import { DEFAULT_ANALYSIS_PROVIDER_ID } from '../../domain/analysis/providers';
import { mergeWorkspaceSnapshot } from '../../domain/storage/workspaceMerge';
import { LibraryError } from './errors';
import {
  LIBRARY_BACKUP_VERSION,
  PREVIOUS_BACKUP_VERSION,
  RETIRED_PREFERENCE_KEYS,
  isLegacyBackupShape,
  parseLegacyBackup,
  normalizeRetiredVideoData,
  validatePreferences,
  validateTrash,
  validateWorkspace,
  type VersionedBackup,
} from './validate';

const SCHEMA = `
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
 * Version of the stored documents, kept in `meta.schemaVersion` (absent means 1).
 * Version 2 removed the Cozy byte copies, the video and laboratory sessions and retired settings.
 * Version 3 moved the retired video format, presets and text (`normalizeRetiredVideoData`).
 * The cleanup is idempotent: a version 2 library runs it again, after the same backup.
 */
export const LIBRARY_SCHEMA_VERSION = 3;

const RETIRED_SESSION_MODES = new Set(['VIDEO_ANALYSIS', 'LABORATORY']);
const RETIRED_PROVIDER_IDS = new Set(['grok', 'antigravity', 'gemini']);
const BACKUP_ALIAS = 'cleanup_backup';

interface DocumentRow {
  id: string;
  body: string;
}

export interface LibraryStatus {
  libraryId: string;
  revision: number;
  location: string;
  workspaceCount: number;
  trashCount: number;
}

type WorkspaceRecord = Record<string, unknown> & {
  id: string;
  sessions: {
    id: string;
    updatedAt?: number;
    isAnalyzed?: boolean;
    technicalAnalysis?: string | null;
    analysisProvenance?: { analyzedAt?: number };
    results?: readonly unknown[];
  }[];
  deletedSessionIds?: string[];
  revivedSessionIds?: string[];
};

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
    this.db.exec(SCHEMA);
    const existing = this.meta('libraryId') !== null;
    this.db
      .prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)')
      .run('libraryId', crypto.randomUUID());
    const version = this.schemaVersion();
    if (version > LIBRARY_SCHEMA_VERSION) {
      throw new LibraryError(
        'invalid',
        'La biblioteca la guardó una versión más nueva de Prompt Wizard. No se modificó.',
      );
    }
    if (version === LIBRARY_SCHEMA_VERSION) return;
    if (!existing) {
      this.setMeta('schemaVersion', String(LIBRARY_SCHEMA_VERSION));
      return;
    }
    this.backupBeforeCleanup();
    this.transaction(() => this.cleanStoredData());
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
      throw new LibraryError('invalid', 'La revisión guardada está dañada y no se reescribió.');
    }
    return parsed;
  }

  listWorkspaces(): Record<string, unknown>[] {
    return this.listKind('workspace');
  }

  readWorkspace(id: string): Record<string, unknown> | null {
    return this.readDocument('workspace', requireStoredId(id));
  }

  saveWorkspace(value: unknown): Record<string, unknown> {
    let saved!: Record<string, unknown>;
    this.transaction(() => {
      saved = this.writeWorkspace(value);
    });
    return saved;
  }

  private writeWorkspace(value: unknown): Record<string, unknown> {
    const incoming = validateWorkspace(value) as WorkspaceRecord;
    const stored = this.readDocument('workspace', incoming.id) as WorkspaceRecord | null;
    if (stored && !Array.isArray(stored.sessions)) {
      throw new LibraryError('invalid', 'El proyecto guardado está dañado y no se reescribió.');
    }
    if (stored && stored.version !== incoming.version) {
      throw new LibraryError(
        'conflict',
        'El proyecto cambió en otra sesión. Actualiza la biblioteca antes de guardar; no se sobrescribió nada.',
      );
    }
    const merged = stored
      ? (mergeWorkspaceSnapshot(stored, incoming) as Record<string, unknown>)
      : incoming;
    merged.version = stored ? Number(stored.version) + 1 : 1;
    this.putDocument('workspace', incoming.id, merged);
    return merged;
  }

  private requireWorkspace(id: string, version?: unknown): WorkspaceRecord {
    const workspace = this.readWorkspace(id) as WorkspaceRecord | null;
    if (!workspace) throw new LibraryError('not_found', 'No se encontró el proyecto.');
    if (version !== undefined && workspace.version !== version) {
      throw new LibraryError(
        'conflict',
        'El proyecto cambió en otra sesión. No se sobrescribió nada.',
      );
    }
    return workspace;
  }

  trashWorkspace(id: string, version: number): void {
    this.transaction(() => {
      const workspace = this.requireWorkspace(id, version);
      this.putDocument('trash', id, {
        id,
        type: 'WORKSPACE',
        data: workspace,
        deletedAt: Date.now(),
      });
      this.db.prepare("DELETE FROM documents WHERE kind = 'workspace' AND id = ?").run(id);
    });
  }

  trashSession(workspaceId: string, sessionId: string, version: number): Record<string, unknown> {
    let saved!: Record<string, unknown>;
    this.transaction(() => {
      const workspace = this.requireWorkspace(workspaceId, version);
      const session = workspace.sessions.find((item) => item.id === sessionId);
      if (!session) throw new LibraryError('not_found', 'No se encontró la sesión.');
      this.putDocument('trash', sessionId, {
        id: sessionId,
        type: 'SESSION',
        data: session,
        workspaceId,
        deletedAt: Date.now(),
      });
      saved = this.writeWorkspace({
        ...workspace,
        updatedAt: Date.now(),
        sessions: workspace.sessions.filter((item) => item.id !== sessionId),
        deletedSessionIds: [...new Set([...(workspace.deletedSessionIds ?? []), sessionId])],
      });
    });
    return saved;
  }

  restoreTrash(id: string): Record<string, unknown> {
    let saved!: Record<string, unknown>;
    this.transaction(() => {
      const item = this.readDocument('trash', requireStoredId(id));
      if (!item) throw new LibraryError('not_found', 'No se encontró el elemento de la papelera.');
      if (item.type === 'WORKSPACE') {
        if (this.readWorkspace(id))
          throw new LibraryError('conflict', 'Ya existe un proyecto con ese identificador.');
        saved = this.writeWorkspace(item.data);
      } else if (item.type === 'SESSION') {
        const workspace = this.requireWorkspace(requireStoredId(item.workspaceId));
        if (workspace.sessions.some((session) => session.id === id))
          throw new LibraryError('conflict', 'Ya existe esa sesión.');
        saved = this.writeWorkspace({
          ...workspace,
          updatedAt: Date.now(),
          sessions: [item.data, ...workspace.sessions],
          deletedSessionIds: (workspace.deletedSessionIds ?? []).filter(
            (sessionId) => sessionId !== id,
          ),
          revivedSessionIds: [id],
        });
      } else throw new LibraryError('invalid', 'Este elemento no es un proyecto ni una sesión.');
      this.db.prepare("DELETE FROM documents WHERE kind = 'trash' AND id = ?").run(id);
    });
    return saved;
  }

  mergeWorkspaces(
    targetId: string,
    sourceId: string,
    targetVersion: number,
    sourceVersion: number,
  ): Record<string, unknown> {
    if (targetId === sourceId)
      throw new LibraryError('invalid', 'Selecciona dos proyectos distintos.');
    let saved!: Record<string, unknown>;
    this.transaction(() => {
      const target = this.requireWorkspace(targetId, targetVersion);
      const source = this.requireWorkspace(sourceId, sourceVersion);
      saved = this.writeWorkspace({
        ...target,
        updatedAt: Date.now(),
        sessions: [...target.sessions, ...source.sessions],
      });
      this.db.prepare("DELETE FROM documents WHERE kind = 'workspace' AND id = ?").run(sourceId);
    });
    return saved;
  }

  deleteWorkspace(id: string): void {
    this.deleteDocument('workspace', requireStoredId(id));
  }

  listTrash(): Record<string, unknown>[] {
    return this.listKind('trash');
  }

  saveTrash(value: unknown): Record<string, unknown> {
    const item = validateTrash(value);
    this.transaction(() => this.putDocument('trash', String(item.id), item));
    return item;
  }

  deleteTrash(id: string): void {
    this.deleteDocument('trash', requireStoredId(id));
  }

  clearTrash(): void {
    this.transaction(() => {
      const row = this.db
        .prepare(`SELECT COUNT(*) AS n FROM documents WHERE kind = 'trash'`)
        .get() as { n: number } | undefined;
      if (Number(row?.n ?? 0) === 0) return false;
      this.db.prepare(`DELETE FROM documents WHERE kind = 'trash'`).run();
      return true;
    });
  }

  readSettings(): Record<string, unknown> | null {
    const value = this.meta('preferences');
    if (value === null) return null;
    try {
      return validatePreferences(JSON.parse(value) as unknown);
    } catch (error) {
      if (error instanceof LibraryError) throw error;
      throw new LibraryError(
        'invalid',
        'Las preferencias guardadas están dañadas y no se reescribieron.',
      );
    }
  }

  saveSettings(value: unknown): Record<string, unknown> {
    const preferences = validatePreferences(value);
    const encoded = JSON.stringify(preferences);
    if (this.meta('preferences') === encoded) return preferences;
    this.transaction(() => this.setMeta('preferences', encoded));
    return preferences;
  }

  patchSettings(value: unknown): Record<string, unknown> {
    const patch = validatePreferences(value);
    let preferences!: Record<string, unknown>;
    this.transaction(() => {
      preferences = validatePreferences({ ...this.readSettings(), ...patch });
      this.setMeta('preferences', JSON.stringify(preferences));
    });
    return preferences;
  }

  exportBackup(): VersionedBackup {
    this.db.exec('BEGIN');
    try {
      const backup: VersionedBackup = {
        schemaVersion: LIBRARY_BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        revision: this.revision(),
        workspaces: this.listWorkspaces(),
        trash: this.listTrash(),
        preferences: this.readSettings(),
      };
      this.db.exec('COMMIT');
      return backup;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Replaces the library. Older backups pass through the same cleanup as the stored data. */
  importBackup(value: unknown): VersionedBackup {
    // Old exports contain documents only; they must not erase settings.
    const input = isLegacyBackupShape(value)
      ? {
          schemaVersion: LIBRARY_BACKUP_VERSION,
          ...parseLegacyBackup(JSON.stringify(value)),
          preferences: this.readSettings(),
        }
      : objectValue(value, 'El backup está malformado.');
    if (
      input.schemaVersion !== LIBRARY_BACKUP_VERSION &&
      input.schemaVersion !== PREVIOUS_BACKUP_VERSION
    ) {
      throw new LibraryError(
        'invalid',
        'El backup no tiene una versión conocida de la biblioteca.',
      );
    }
    if (!Array.isArray(input.workspaces) || !Array.isArray(input.trash)) {
      throw new LibraryError('invalid', 'El backup está malformado.');
    }
    const preferences =
      input.preferences === null || input.preferences === undefined
        ? null
        : validatePreferences(cleanPreferences(input.preferences));
    const startingRevision = this.revision();
    const workspaces = input.workspaces.map((item) => validateWorkspace(cleanWorkspace(item)));
    const trash = input.trash
      .map(cleanTrashItem)
      .filter((item) => item !== null)
      .map((item) => validateTrash(item));
    this.transaction(() => {
      if (this.revision() !== startingRevision)
        throw new LibraryError(
          'conflict',
          'La biblioteca cambió mientras se preparaba la restauración. No se sobrescribió nada.',
        );
      for (const workspace of workspaces)
        workspace.version = Math.max(startingRevision, Number(workspace.version)) + 1;
      this.replaceDocuments('workspace', workspaces);
      this.replaceDocuments('trash', trash);
      if (preferences === null) this.db.prepare(`DELETE FROM meta WHERE key = 'preferences'`).run();
      else this.setMeta('preferences', JSON.stringify(preferences));
      this.verifyCopiedDocuments(workspaces, trash);
    });
    return this.exportBackup();
  }

  private schemaVersion(): number {
    const value = this.meta('schemaVersion');
    if (value === null) return 1;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new LibraryError('invalid', 'La versión de la biblioteca está dañada. No se modificó.');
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
      throw new LibraryError(
        'invalid',
        `No se pudo crear la copia de seguridad ${target}${reason}. La biblioteca no cambió.`,
      );
    }
  }

  private verifyBackup(target: string): void {
    this.db.prepare(`ATTACH DATABASE ? AS ${BACKUP_ALIAS}`).run(target);
    try {
      const check = this.db.prepare(`PRAGMA ${BACKUP_ALIAS}.integrity_check`).get() as
        | Record<string, unknown>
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
    } finally {
      this.db.exec(`DETACH DATABASE ${BACKUP_ALIAS}`);
    }
  }

  /** One-time cleanup to the current schema version. Runs inside the caller's transaction. */
  private cleanStoredData(): void {
    for (const row of this.rows('workspace')) {
      const stored = parseLoose(row.body);
      if (!stored) continue;
      const cleaned = cleanWorkspace(stored) as Record<string, unknown>;
      if (JSON.stringify(cleaned) === row.body) continue;
      // A browser holding the old snapshot must not write the removed sessions back.
      if (Number.isInteger(stored.version)) cleaned.version = Number(stored.version) + 1;
      this.putDocument('workspace', row.id, cleaned);
    }
    for (const row of this.rows('trash')) {
      const stored = parseLoose(row.body);
      if (!stored) continue;
      const cleaned = cleanTrashItem(stored);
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
        throw new LibraryError(
          'conflict',
          'La biblioteca local está ocupada. Reintenta la escritura.',
        );
      }
      throw error;
    }
  }

  private verifyCopiedDocuments(
    workspaces: Record<string, unknown>[],
    trash: Record<string, unknown>[],
  ): void {
    for (const [kind, expected] of [
      ['workspace', workspaces],
      ['trash', trash],
    ] as const) {
      const stored = this.listKind(kind);
      if (stored.length !== expected.length)
        throw new LibraryError('invalid', 'La copia no superó la verificación.');
      const byId = new Map(stored.map((item) => [item.id, JSON.stringify(item)]));
      if (expected.some((item) => byId.get(item.id) !== JSON.stringify(item)))
        throw new LibraryError('invalid', 'La copia no superó la verificación.');
    }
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

  private listKind(kind: string): Record<string, unknown>[] {
    return this.rows(kind).map((row) => this.parseStored(row.body));
  }

  private readDocument(kind: string, id: string): Record<string, unknown> | null {
    const row = this.db
      .prepare('SELECT body FROM documents WHERE kind = ? AND id = ?')
      .get(kind, id) as { body: string } | undefined;
    return row ? this.parseStored(row.body) : null;
  }

  private parseStored(body: string): Record<string, unknown> {
    const value = parseLoose(body);
    if (!value)
      throw new LibraryError('invalid', 'Un registro guardado está dañado y no se reescribió.');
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

  private replaceDocuments(kind: string, items: readonly Record<string, unknown>[]): void {
    const ids = new Set<string>();
    for (const item of items) {
      const id = String(item.id);
      if (ids.has(id))
        throw new LibraryError('invalid', 'El backup contiene identificadores duplicados.');
      ids.add(id);
    }
    this.db.prepare('DELETE FROM documents WHERE kind = ?').run(kind);
    for (const item of items) this.putDocument(kind, String(item.id), item);
  }

  private deleteDocument(kind: string, id: string): void {
    this.transaction(() => {
      const existing = this.db
        .prepare('SELECT id FROM documents WHERE kind = ? AND id = ?')
        .get(kind, id);
      if (!existing) return false;
      this.db.prepare('DELETE FROM documents WHERE kind = ? AND id = ?').run(kind, id);
      return true;
    });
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

type JsonRecord = Record<string, unknown>;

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

/** Null drops the session: video and laboratory sessions are removed with their data. */
function cleanSession(value: unknown): unknown {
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
  }
  if (Array.isArray(session.results)) session.results = session.results.map(cleanResult);
  return normalizeRetiredVideoData(session);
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

function cleanWorkspace(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.sessions)) return value;
  const removed: string[] = [];
  const sessions: unknown[] = [];
  for (const session of value.sessions) {
    const cleaned = cleanSession(session);
    if (cleaned !== null) sessions.push(cleaned);
    else if (isRecord(session) && typeof session.id === 'string') removed.push(session.id);
  }
  if (!removed.length) return { ...value, sessions };
  const deleted = Array.isArray(value.deletedSessionIds) ? value.deletedSessionIds : [];
  return { ...value, sessions, deletedSessionIds: [...new Set([...deleted, ...removed])] };
}

function cleanTrashItem(value: unknown): unknown {
  if (!isRecord(value)) return value;
  if (value.type === 'SESSION') {
    const data = cleanSession(value.data);
    return data === null ? null : { ...value, data };
  }
  if (value.type === 'WORKSPACE') return { ...value, data: cleanWorkspace(value.data) };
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

function objectValue(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new LibraryError('invalid', message);
  return value as Record<string, unknown>;
}

function requireStoredId(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 200) {
    throw new LibraryError('invalid', 'El identificador no es válido.');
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
