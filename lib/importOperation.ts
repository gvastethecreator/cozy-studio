import type {
  ExternalOutputSourceFile,
  ImportExternalOutputSourceResult,
} from '../packages/shared/src/outputSources';
import { ALREADY_IN_LIBRARY } from '../packages/shared/src/types';
import type { Toast } from '../types';
import { t } from './i18n';

export interface ImportOperationSummary {
  importedCount: number;
  skippedCount: number;
  importedSourceFiles: Set<string>;
  toast: {
    message: string;
    type: Toast['type'];
  };
}

/** New Library entries: an entry brought back from the Trash is not new. */
export function countNewImports(result: ImportExternalOutputSourceResult) {
  return result.imported.filter((item) => item.duplicateIn !== 'trash').length;
}

/** What an import found already in the Library (Content Identity), counted across batches. */
export interface ImportDuplicateCounts {
  alreadyInLibrary: number;
  restored: number;
  otherWorkspace: number;
}

export function countImportDuplicates(
  result: ImportExternalOutputSourceResult,
  into: ImportDuplicateCounts = { alreadyInLibrary: 0, restored: 0, otherWorkspace: 0 },
): ImportDuplicateCounts {
  into.alreadyInLibrary += result.alreadyInLibraryCount ?? 0;
  for (const item of result.imported) {
    if (item.duplicateIn === 'trash') into.restored += 1;
    if (item.duplicateIn === 'other_workspace') into.otherWorkspace += 1;
  }
  return into;
}

/** The toast note for those files, e.g. " (2 already in the Library)"; empty when none. */
export function describeImportDuplicates(counts: ImportDuplicateCounts) {
  return (
    [
      ['settings.importSources.alreadyInLibrarySuffix', counts.alreadyInLibrary],
      ['settings.importSources.restoredSuffix', counts.restored],
      ['settings.importSources.otherWorkspaceSuffix', counts.otherWorkspace],
    ] as const
  )
    .filter(([, count]) => count > 0)
    .map(([key, count]) => ` ${t(key, { count: String(count) })}`)
    .join('');
}

export function summarizeImportOperationResult(
  result: ImportExternalOutputSourceResult,
): ImportOperationSummary {
  const importedCount = countNewImports(result);
  // A file whose bytes the workspace already holds is linked, not a problem to report.
  const linked = result.skipped.filter((item) => item.reason === ALREADY_IN_LIBRARY);
  const skippedCount = result.skipped.length - linked.length;
  const duplicates = countImportDuplicates(result);

  return {
    importedCount,
    skippedCount,
    importedSourceFiles: new Set([...result.imported, ...linked].map((item) => item.sourceFile)),
    toast: {
      message: `${t('settings.importSources.importedFiles', { count: String(importedCount) })}${describeImportDuplicates(duplicates)}`,
      type: skippedCount > 0 || duplicates.otherWorkspace > 0 ? 'info' : 'success',
    },
  };
}

const SKIP_REASON_KEYS = {
  'storage.full': 'server.storage.full',
  'library.diskFull': 'server.library.diskFull',
  'storage.unavailable': 'server.storage.unavailable',
  already_imported: 'settings.importSources.reason.already_imported',
  already_in_library: 'settings.importSources.reason.already_in_library',
  path_outside_source: 'settings.importSources.reason.path_outside_source',
  unsupported_file_type: 'settings.importSources.reason.unsupported_file_type',
  not_a_file: 'settings.importSources.reason.not_a_file',
} as const;

/** Names a skipped file's reason; a reason the server wrote as text stays as it is. */
export function describeImportSkipReason(reason: string) {
  return reason in SKIP_REASON_KEYS
    ? t(SKIP_REASON_KEYS[reason as keyof typeof SKIP_REASON_KEYS])
    : reason;
}

/** What Settings shows of an import folder: its images, or why Studio could not open it. */
export interface OutputSourceListing {
  /** Counts only completed requests. Stop leaves the current request running. */
  progress?: { completed: number; stop?: () => void };
  files: ExternalOutputSourceFile[];
  /** Images imported before that are not among `files`. */
  importedCount: number;
  /** The folder holds more images than Studio lists at once. */
  hasMore: boolean;
  error: string | null;
}

/** The files are still in their folder after an import: the list keeps them, marked as imported. */
export function markImportedOutputSourceFiles(
  files: ExternalOutputSourceFile[],
  summary: Pick<ImportOperationSummary, 'importedSourceFiles'>,
): ExternalOutputSourceFile[] {
  return files.map((file) =>
    summary.importedSourceFiles.has(file.relativePath) ? { ...file, alreadyImported: true } : file,
  );
}
