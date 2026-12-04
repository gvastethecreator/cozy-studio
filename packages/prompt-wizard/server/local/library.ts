import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { Database } from 'bun:sqlite';
import { COZY_ASSET_QUOTA_BYTES, type CozyAssetRecord } from '../../domain/integrations/cozyAssets';
import { mergeWorkspaceSnapshot } from '../../domain/storage/workspaceMerge';
import { parseCozyGenerationLink } from '../../domain/integrations/cozy';
import { LibraryError } from './errors';
import {
  LIBRARY_BACKUP_VERSION,
  isLegacyBackupShape,
  migrationIdOrThrow,
  parseLegacyBackup,
  validateAssetPayload,
  validatePreferences,
  validateTrash,
  validateWorkspace,
  type LegacyBackupDocument,
  type VersionedAsset,
  type VersionedBackup,
} from './validate';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS documents (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE TABLE IF NOT EXISTS cozy_assets (
  sha256 TEXT PRIMARY KEY,
  byte_length INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  bytes BLOB NOT NULL,
  provenance TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);`;

interface DocumentRow {
  id: string;
  body: string;
}

interface AssetRow {
  sha256: string;
  byte_length: number;
  mime_type: string;
  bytes: Uint8Array;
  provenance: string;
}

export interface LibraryStatus {
  libraryId: string;
  revision: number;
  location: string;
  occupied: boolean;
  workspaceCount: number;
  trashCount: number;
  assetCount: number;
  migrations: string[];
}

export interface MigrationRequest {
  migrationId: string;
  mode: 'import-if-empty' | 'replace';
  backupConfirmed?: boolean;
  workspaces: unknown[];
  trash: unknown[];
  cozyAssets?: unknown[];
  preferences?: unknown;
}

export interface MigrationResult {
  status: 'applied' | 'already-applied';
  revision: number;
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
    this.db
      .prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)')
      .run('libraryId', crypto.randomUUID());
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  status(): LibraryStatus {
    const counts = this.counts();
    return {
      libraryId: this.meta('libraryId')!,
      revision: this.revision(),
      location: this.filePath,
      occupied: counts.workspaces + counts.trash + counts.assets > 0,
      workspaceCount: counts.workspaces,
      trashCount: counts.trash,
      assetCount: counts.assets,
      migrations: this.migrationIds(),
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
      const current = this.readSettings() ?? {};
      preferences = validatePreferences({
        ...current,
        ...patch,
        ...(patch.cloudConfig
          ? {
              cloudConfig: { ...(current.cloudConfig as object), ...(patch.cloudConfig as object) },
            }
          : {}),
      });
      this.setMeta('preferences', JSON.stringify(preferences));
    });
    return preferences;
  }

  listCozyAssets(): { sha256: string; byteLength: number }[] {
    const rows = this.db
      .prepare('SELECT sha256, byte_length FROM cozy_assets ORDER BY sha256')
      .all() as {
      sha256: string;
      byte_length: number;
    }[];
    return rows.map((row) => ({ sha256: row.sha256, byteLength: Number(row.byte_length) }));
  }

  readCozyAsset(sha256: string): VersionedAsset | null {
    if (!/^[a-f0-9]{64}$/.test(sha256))
      throw new LibraryError('invalid', 'El digest de Cozy no es válido.');
    const row = this.db
      .prepare(
        'SELECT sha256, byte_length, mime_type, bytes, provenance FROM cozy_assets WHERE sha256 = ?',
      )
      .get(sha256) as AssetRow | undefined;
    if (!row) return null;
    return encodeAsset(row);
  }

  async saveCozyAsset(value: unknown): Promise<CozyAssetRecord['provenance']> {
    const existing = this.listCozyAssets();
    const record = await validateAssetPayload(value, existing);
    const stored = existing.find((entry) => entry.sha256 === record.sha256);
    if (stored) {
      const current = this.readCozyAsset(record.sha256);
      if (!current) throw new LibraryError('invalid', 'La copia de Cozy guardada está dañada.');
      return current.provenance;
    }
    let provenance = record.provenance;
    this.transaction(() => {
      const current = this.readCozyAsset(record.sha256);
      if (current) {
        provenance = current.provenance;
        return false;
      }
      const used = this.listCozyAssets().reduce((total, asset) => total + asset.byteLength, 0);
      if (used + record.byteLength > COZY_ASSET_QUOTA_BYTES)
        throw new LibraryError('too_large', 'La copia supera la cuota del almacén local.');
      this.insertAsset(record);
    });
    return provenance;
  }

  exportBackup(): VersionedBackup {
    this.db.exec('BEGIN');
    try {
      const backup = this.backupSnapshot();
      this.db.exec('COMMIT');
      return backup;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private backupSnapshot(): VersionedBackup {
    return {
      schemaVersion: LIBRARY_BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      revision: this.revision(),
      workspaces: this.listWorkspaces(),
      trash: this.listTrash(),
      preferences: this.readSettings(),
      cozyAssets: this.assetRows().map(encodeAsset),
    };
  }

  async importBackup(value: unknown): Promise<VersionedBackup> {
    // Old exports contain documents only; they must not erase settings or retained image bytes.
    const input = isLegacyBackupShape(value)
      ? {
          schemaVersion: LIBRARY_BACKUP_VERSION,
          ...parseLegacyBackup(JSON.stringify(value)),
          preferences: this.readSettings(),
          cozyAssets: this.assetRows().map(encodeAsset),
        }
      : objectValue(value, 'El backup está malformado.');
    if (input.schemaVersion !== LIBRARY_BACKUP_VERSION) {
      throw new LibraryError('invalid', 'El backup no tiene la versión actual de la biblioteca.');
    }
    if (
      !Array.isArray(input.workspaces) ||
      !Array.isArray(input.trash) ||
      !Array.isArray(input.cozyAssets)
    ) {
      throw new LibraryError('invalid', 'El backup está malformado.');
    }
    const preferences = input.preferences === null ? null : validatePreferences(input.preferences);
    const startingRevision = this.revision();
    const assets = await this.stageAssets(input.cozyAssets, []);
    const workspaces = input.workspaces.map((item) => validateWorkspace(item));
    const trash = input.trash.map((item) => validateTrash(item));
    this.linkAndVerifyCopies(workspaces, trash, assets);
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
      this.db.prepare('DELETE FROM cozy_assets').run();
      for (const asset of assets) this.insertAsset(asset);
      if (preferences === null) this.db.prepare(`DELETE FROM meta WHERE key = 'preferences'`).run();
      else this.setMeta('preferences', JSON.stringify(preferences));
      this.verifyCopiedDocuments(workspaces, trash);
    });
    return this.exportBackup();
  }

  async applyMigration(request: MigrationRequest): Promise<MigrationResult> {
    const migrationId = migrationIdOrThrow(request.migrationId);
    if (request.mode !== 'import-if-empty' && request.mode !== 'replace') {
      throw new LibraryError('invalid', 'El modo de migración no es válido.');
    }
    if (this.migrationIds().includes(migrationId)) {
      return { status: 'already-applied', revision: this.revision() };
    }
    const conflict =
      'La biblioteca local ya tiene datos. Exporta un respaldo y confirma la importación; no se sobrescribió nada.';
    if (request.mode === 'import-if-empty' && this.status().occupied) {
      throw new LibraryError('conflict', conflict);
    }
    if (request.mode === 'replace' && request.backupConfirmed !== true) {
      throw new LibraryError(
        'invalid',
        'Exporta un respaldo de la biblioteca actual antes de importar.',
      );
    }
    if (!Array.isArray(request.workspaces) || !Array.isArray(request.trash)) {
      throw new LibraryError('invalid', 'La migración no contiene proyectos válidos.');
    }
    const workspaces = request.workspaces.map((item) => validateWorkspace(item));
    const trash = request.trash.map((item) => validateTrash(item));
    const preferences =
      request.preferences === undefined ? undefined : validatePreferences(request.preferences);
    const startingRevision = this.revision();
    const assets = await this.stageAssets(request.cozyAssets ?? [], this.listCozyAssets());
    this.linkAndVerifyCopies(workspaces, trash, [...this.assetRows().map(encodeAsset), ...assets]);
    let skipped: 'already-applied' | 'conflict' | null = null;
    this.transaction(() => {
      if (this.migrationIds().includes(migrationId)) {
        skipped = 'already-applied';
        return false;
      }
      if (this.revision() !== startingRevision)
        throw new LibraryError(
          'conflict',
          'La biblioteca cambió mientras se preparaba la migración. No se sobrescribió nada.',
        );
      const counts = this.counts();
      if (
        request.mode === 'import-if-empty' &&
        counts.workspaces + counts.trash + counts.assets > 0
      ) {
        skipped = 'conflict';
        return false;
      }
      this.replaceDocuments('workspace', workspaces);
      this.replaceDocuments('trash', trash);
      for (const asset of assets) this.insertAsset(asset, true);
      if (preferences !== undefined) this.setMeta('preferences', JSON.stringify(preferences));
      this.verifyCopiedDocuments(workspaces, trash);
      this.setMeta(`migration:${migrationId}`, new Date().toISOString());
      this.setMeta('revision', String(this.revision() + 1));
      return false;
    }, false);
    if (skipped === 'conflict') throw new LibraryError('conflict', conflict);
    if (skipped === 'already-applied')
      return { status: 'already-applied', revision: this.revision() };
    return { status: 'applied', revision: this.revision() };
  }

  /** Lenient {workspaces, trash} file import. A thrown error leaves the previous rows committed. */
  importLegacyDocument(json: string, maxRecordBytes?: number): LegacyBackupDocument {
    const document = parseLegacyBackup(json, maxRecordBytes);
    this.transaction(() => {
      this.db.prepare(`DELETE FROM documents WHERE kind IN ('workspace', 'trash')`).run();
      for (const item of document.workspaces)
        this.putDocument('workspace', String((item as { id: string }).id), item);
      for (const item of document.trash)
        this.putDocument('trash', String((item as { id: string }).id), item);
    });
    return this.exportLegacyDocument();
  }

  exportLegacyDocument(): LegacyBackupDocument {
    return { workspaces: this.listWorkspaces(), trash: this.listTrash() };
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
    for (const row of this.assetRows()) encodeAsset(row);
  }

  private async stageAssets(
    values: readonly unknown[],
    existing: { sha256: string; byteLength: number }[],
  ): Promise<CozyAssetRecord[]> {
    const staged: CozyAssetRecord[] = [];
    const seen = existing.map((entry) => ({ ...entry }));
    for (const value of values) {
      const record = await validateAssetPayload(value, seen);
      if (seen.some((entry) => entry.sha256 === record.sha256)) continue;
      seen.push({ sha256: record.sha256, byteLength: record.byteLength });
      staged.push(record);
    }
    const used = seen.reduce((total, entry) => total + entry.byteLength, 0);
    if (used > COZY_ASSET_QUOTA_BYTES) {
      throw new LibraryError('too_large', 'La copia supera la cuota del almacén local.');
    }
    return staged;
  }

  private linkAndVerifyCopies(
    workspaces: Record<string, unknown>[],
    trash: Record<string, unknown>[],
    assets: { sha256: string; provenance: CozyAssetRecord['provenance'] }[],
  ): void {
    const byCatalog = new Map(
      assets.map((asset) => [asset.provenance.catalogImageId, asset.sha256]),
    );
    const digests = new Set(assets.map((asset) => asset.sha256));
    const documents = [...workspaces, ...trash.map((item) => item.data as Record<string, unknown>)];
    for (const document of documents) {
      if (!document || typeof document !== 'object') continue;
      const sessions = Array.isArray(document.sessions) ? document.sessions : [document];
      for (const session of sessions) {
        if (!Array.isArray(session.results)) continue;
        for (const result of session.results) {
          if (!Array.isArray(result.cozyGenerations)) continue;
          result.cozyGenerations = result.cozyGenerations.map((value: unknown) => {
            const link = parseCozyGenerationLink(value);
            const copies = new Map(
              (link.localCopies ?? []).map((copy) => [copy.catalogImageId, copy.sha256]),
            );
            for (const id of link.catalogImageIds) {
              const digest = byCatalog.get(id);
              if (digest && !copies.has(id)) copies.set(id, digest);
            }
            for (const digest of copies.values()) {
              if (!digests.has(digest))
                throw new LibraryError(
                  'invalid',
                  'Faltan bytes de una copia conservada de Cozy. No se importó el backup.',
                );
            }
            return copies.size
              ? {
                  ...link,
                  localCopies: [...copies].map(([catalogImageId, sha256]) => ({
                    catalogImageId,
                    sha256,
                  })),
                }
              : link;
          });
        }
      }
    }
  }

  private counts(): { workspaces: number; trash: number; assets: number } {
    const documents = this.db
      .prepare(`SELECT kind, COUNT(*) AS n FROM documents GROUP BY kind`)
      .all() as { kind: string; n: number }[];
    const assets = this.db.prepare('SELECT COUNT(*) AS n FROM cozy_assets').get() as { n: number };
    const count = (kind: string) => Number(documents.find((row) => row.kind === kind)?.n ?? 0);
    return { workspaces: count('workspace'), trash: count('trash'), assets: Number(assets.n) };
  }

  private migrationIds(): string[] {
    const rows = this.db
      .prepare(`SELECT key FROM meta WHERE key LIKE 'migration:%' ORDER BY key`)
      .all() as { key: string }[];
    return rows.map((row) => row.key.slice('migration:'.length));
  }

  private listKind(kind: string): Record<string, unknown>[] {
    const rows = this.db
      .prepare('SELECT id, body FROM documents WHERE kind = ? ORDER BY id')
      .all(kind) as unknown as DocumentRow[];
    return rows.map((row) => this.parseStored(row.body));
  }

  private readDocument(kind: string, id: string): Record<string, unknown> | null {
    const row = this.db
      .prepare('SELECT body FROM documents WHERE kind = ? AND id = ?')
      .get(kind, id) as { body: string } | undefined;
    return row ? this.parseStored(row.body) : null;
  }

  private parseStored(body: string): Record<string, unknown> {
    try {
      const value = JSON.parse(body) as unknown;
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
      return value as Record<string, unknown>;
    } catch {
      throw new LibraryError('invalid', 'Un registro guardado está dañado y no se reescribió.');
    }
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

  private insertAsset(record: CozyAssetRecord, ignoreExisting = false): void {
    const statement = ignoreExisting
      ? `INSERT OR IGNORE INTO cozy_assets (sha256, byte_length, mime_type, bytes, provenance) VALUES (?, ?, ?, ?, ?)`
      : `INSERT INTO cozy_assets (sha256, byte_length, mime_type, bytes, provenance) VALUES (?, ?, ?, ?, ?)`;
    this.db
      .prepare(statement)
      .run(
        record.sha256,
        record.byteLength,
        record.mimeType,
        Buffer.from(record.bytes),
        JSON.stringify(record.provenance),
      );
  }

  private assetRows(): AssetRow[] {
    return this.db
      .prepare(
        'SELECT sha256, byte_length, mime_type, bytes, provenance FROM cozy_assets ORDER BY sha256',
      )
      .all() as unknown as AssetRow[];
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

function encodeAsset(row: AssetRow): VersionedAsset {
  const bytes = Buffer.from(row.bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== row.sha256 || Number(row.byte_length) !== bytes.length) {
    throw new LibraryError('invalid', 'Una copia de Cozy guardada está dañada y no se reescribió.');
  }
  let provenance: CozyAssetRecord['provenance'];
  try {
    provenance = JSON.parse(row.provenance) as CozyAssetRecord['provenance'];
  } catch {
    throw new LibraryError('invalid', 'La procedencia de Cozy guardada está dañada.');
  }
  return {
    sha256,
    byteLength: bytes.length,
    mimeType: row.mime_type,
    bytesBase64: bytes.toString('base64'),
    provenance,
  };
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
