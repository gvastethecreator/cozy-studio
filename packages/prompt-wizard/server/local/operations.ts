import { MAX_VARIATION_SOURCES } from '../../domain/analysis/limits';
import { CATALOG_ID_PATTERN, type CatalogImageSource, type CozyCatalogAccess } from './cozyCatalog';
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
  // ADR 0020: chats and the saved prompts shelf.
  'chat.list',
  'chat.read',
  'chat.create',
  'chat.update',
  'chat.delete',
  'chat.appendTurns',
  'prompt.list',
  'prompt.save',
  'prompt.patch',
  'prompt.delete',
  'catalog.source',
]);

/** `undefined` means every project; `null` the chats and prompts outside any project. */
function optionalWorkspace(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return value;
  return requiredId(value);
}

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

/**
 * Wizard variations: what each Library image was made with (prompt, ratio, recipe, style names), at
 * most `MAX_VARIATION_SOURCES`. A gone image answers null in its place.
 */
export function catalogSources(
  catalog: CozyCatalogAccess | undefined,
  value: unknown,
): (CatalogImageSource | null)[] {
  if (!catalog?.readImageSource) throw new LibraryError('invalid', 'cozyLibraryUnavailable');
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > MAX_VARIATION_SOURCES ||
    value.some((id) => typeof id !== 'string' || !CATALOG_ID_PATTERN.test(id))
  )
    throw new LibraryError('invalid', 'payload', {
      detail: `catalogImageIds needs 1 to ${MAX_VARIATION_SOURCES} catalog ids.`,
    });
  return (value as string[]).map((id) => catalog.readImageSource!(id));
}

/** One domain operation for HTTP and any other local caller. The library validates the payload. */
export async function runLibraryOperation(
  library: LocalLibrary,
  operation: string,
  input: unknown,
  catalog?: CozyCatalogAccess,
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
    case 'chat.list':
      return library.shelf.listChats({ workspaceId: optionalWorkspace(record.workspaceId) });
    case 'chat.read':
      return library.shelf.readChat(requiredId(record.id));
    case 'chat.create':
      return library.shelf.createChat(record);
    case 'chat.update':
      return library.shelf.updateChat(record);
    case 'chat.delete':
      library.shelf.deleteChat(requiredId(record.id));
      return { deleted: true };
    case 'chat.appendTurns':
      return library.shelf.appendTurns(requiredId(record.chatId), record.turns);
    case 'prompt.list':
      return library.shelf.listPrompts({
        workspaceId: optionalWorkspace(record.workspaceId),
        ...(typeof record.query === 'string' ? { query: record.query.slice(0, 200) } : {}),
        ...(typeof record.sourceKind === 'string' ? { sourceKind: record.sourceKind } : {}),
      });
    case 'prompt.save':
      return library.shelf.savePrompts(record.prompts);
    case 'prompt.patch':
      return library.shelf.patchPrompt(record);
    case 'prompt.delete':
      library.shelf.deletePrompt(requiredId(record.id));
      return { deleted: true };
    case 'catalog.source':
      return catalogSources(catalog, record.catalogImageIds);
    default:
      throw new LibraryError('invalid', 'payload', {
        detail: 'The library operation does not exist.',
      });
  }
}
