import { LibraryError } from './errors';
import type { LocalLibrary, MigrationRequest } from './library';

const OPERATIONS = new Set([
  'status',
  'revision',
  'workspace.list',
  'workspace.read',
  'workspace.save',
  'workspace.delete',
  'workspace.trash',
  'workspace.merge',
  'session.trash',
  'trash.restore',
  'trash.list',
  'trash.save',
  'trash.delete',
  'trash.clear',
  'settings.read',
  'settings.save',
  'settings.patch',
  'cozy.list',
  'cozy.read',
  'cozy.save',
  'backup.export',
  'backup.import',
  'migration.inspect',
  'migration.apply',
]);

function objectInput(input: unknown): Record<string, unknown> {
  if (input === undefined) return {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new LibraryError('invalid', 'La operación necesita un objeto de entrada.');
  }
  return input as Record<string, unknown>;
}

function requiredId(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 200) {
    throw new LibraryError('invalid', 'El identificador no es válido.');
  }
  return value;
}

function requiredVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new LibraryError('invalid', 'La versión del proyecto no es válida.');
  return value;
}

/** One domain operation for HTTP and any other local caller. The library validates the payload. */
export async function runLibraryOperation(
  library: LocalLibrary,
  operation: string,
  input: unknown,
): Promise<unknown> {
  if (!OPERATIONS.has(operation))
    throw new LibraryError('invalid', 'La operación de biblioteca no existe.');
  const record = objectInput(input);
  switch (operation) {
    case 'status':
    case 'migration.inspect':
      return library.status();
    case 'revision':
      return library.revision();
    case 'workspace.list':
      return library.listWorkspaces();
    case 'workspace.read': {
      const workspace = library.readWorkspace(requiredId(record.id));
      if (!workspace) throw new LibraryError('not_found', 'No se encontró el proyecto.');
      return workspace;
    }
    case 'workspace.save':
      return library.saveWorkspace(input);
    case 'workspace.trash':
      library.trashWorkspace(requiredId(record.id), requiredVersion(record.version));
      return { deleted: true };
    case 'workspace.merge':
      return library.mergeWorkspaces(
        requiredId(record.targetId),
        requiredId(record.sourceId),
        requiredVersion(record.targetVersion),
        requiredVersion(record.sourceVersion),
      );
    case 'session.trash':
      return library.trashSession(
        requiredId(record.workspaceId),
        requiredId(record.sessionId),
        requiredVersion(record.version),
      );
    case 'trash.restore':
      return library.restoreTrash(requiredId(record.id));
    case 'workspace.delete':
      library.deleteWorkspace(requiredId(record.id));
      return { deleted: true };
    case 'trash.list':
      return library.listTrash();
    case 'trash.save':
      return library.saveTrash(input);
    case 'trash.delete':
      library.deleteTrash(requiredId(record.id));
      return { deleted: true };
    case 'trash.clear':
      library.clearTrash();
      return { cleared: true };
    case 'settings.read':
      return library.readSettings();
    case 'settings.save':
      return library.saveSettings(input);
    case 'settings.patch':
      return library.patchSettings(input);
    case 'cozy.list':
      return library.listCozyAssets();
    case 'cozy.read': {
      const asset = library.readCozyAsset(requiredId(record.sha256));
      if (!asset) throw new LibraryError('not_found', 'No se encontró la copia de Cozy.');
      return asset;
    }
    case 'cozy.save':
      return library.saveCozyAsset(input);
    case 'backup.export':
      return library.exportBackup();
    case 'backup.import':
      return library.importBackup(input);
    case 'migration.apply':
      return library.applyMigration(input as MigrationRequest);
    default:
      throw new LibraryError('invalid', 'La operación de biblioteca no existe.');
  }
}
