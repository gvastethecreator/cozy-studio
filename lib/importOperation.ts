import type {
  ExternalOutputSourceFile,
  ImportExternalOutputSourceResult,
} from '../packages/shared/src/outputSources';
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

export function summarizeImportOperationResult(
  result: ImportExternalOutputSourceResult,
): ImportOperationSummary {
  const importedCount = result.imported.length;
  const skippedCount = result.skipped.length;

  return {
    importedCount,
    skippedCount,
    importedSourceFiles: new Set(result.imported.map((item) => item.sourceFile)),
    toast: {
      message: t('settings.importSources.importedFiles', { count: String(importedCount) }),
      type: skippedCount > 0 ? 'info' : 'success',
    },
  };
}

const SKIP_REASON_KEYS = {
  already_imported: 'settings.importSources.reason.already_imported',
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

export function removeImportedOutputSourceFiles(
  files: ExternalOutputSourceFile[],
  summary: Pick<ImportOperationSummary, 'importedSourceFiles'>,
) {
  return files.filter((file) => !summary.importedSourceFiles.has(file.relativePath));
}
