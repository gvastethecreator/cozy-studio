import { LibraryError } from './errors';
import type { LocalLibrary } from './library';

const OPERATIONS = new Set([
  'status',
  'revision',
  'workspace.list',
  'workspace.read',
  'workspace.save',
  'workspace.delete',
  'workspace.trash',
  'workspace.merge',
  'session.save',
  'session.patch',
  'session.trash',
  'trash.restore',
  'trash.list',
  'trash.save',
  'trash.delete',
  'trash.clear',
  'settings.read',
  'settings.save',
  'settings.patch',
  'backup.export',
  'backup.import',
]);

function objectInput(input: unknown): Record<string, unknown> {
  if (input === undefined) return {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new LibraryError('invalid', 'payload', {
      detail: 'The operation needs an input object.',
    });
  }
  return input as Record<string, unknown>;
}

function requiredId(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 200) {
    throw new LibraryError('invalid', 'payload', { detail: 'The id is not valid.' });
  }
  return value;
}

function requiredVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new LibraryError('invalid', 'payload', { detail: 'The project version is not valid.' });
  return value;
}

/** One domain operation for HTTP and any other local caller. The library validates the payload. */
export async function runLibraryOperation(
  library: LocalLibrary,
  operation: string,
  input: unknown,
): Promise<unknown> {
  if (!OPERATIONS.has(operation))
    throw new LibraryError('invalid', 'payload', {
      detail: 'The library operation does not exist.',
    });
  const record = objectInput(input);
  switch (operation) {
    case 'status':
      return library.status();
    case 'revision':
      return library.revision();
    case 'workspace.list':
      return library.listWorkspaces();
    case 'workspace.read': {
      const workspace = library.readWorkspace(requiredId(record.id));
      if (!workspace) throw new LibraryError('not_found', 'projectNotFound');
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
    case 'session.save':
      return library.saveSession(record.workspaceId, record.session);
    case 'session.patch': {
      const { workspaceId, sessionId, ...patch } = record;
      return library.patchSession(workspaceId, sessionId, patch);
    }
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
    case 'backup.export':
      return library.exportBackup();
    case 'backup.import':
      return library.importBackup(input);
    default:
      throw new LibraryError('invalid', 'payload', {
        detail: 'The library operation does not exist.',
      });
  }
}
