import { useState } from 'react';
import { useToastUi, useWorkspaceState } from '../../contexts/GlobalContext';
import { t } from '../../lib/i18n';
import {
  LIBRARY_ARCHIVE_MAX_BYTES,
  type ArchiveReview,
} from '../../packages/shared/src/libraryArchive';
import { exportLibraryArchive, importLibraryArchive } from '../../services/studio-api/workspaces';
import { downloadBlob } from '../../utils/fileUtils';

/** A ZIP of one workspace: out of its row, or in from the heading. The result shows where it ran. */
export function useWorkspaceArchive() {
  const { adoptWorkspace } = useWorkspaceState();
  const { addToast } = useToastUi();
  // 'import', or the id of the workspace that goes out.
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<{ target: string; text: string; failed: boolean } | null>(
    null,
  );
  const begin = (target: string, text: string) => {
    setBusy(target);
    setStatus({ target, text, failed: false });
  };
  const reportError = (target: string, error: unknown) => {
    const text = [
      t(target === 'import' ? 'settings.archive.importFailed' : 'settings.archive.exportFailed'),
      error instanceof Error ? error.message : '',
    ]
      .filter(Boolean)
      .join(' ');
    setStatus({ target, text, failed: true });
    addToast(text, 'error');
  };
  const [review, setReview] = useState<(ArchiveReview & { workspaceId: string }) | null>(null);
  const exportWorkspace = async (workspaceId: string, confirmOmissions?: string) => {
    setReview(null);
    begin(workspaceId, t('settings.archive.preparing'));
    try {
      const result = await exportLibraryArchive(workspaceId, confirmOmissions);
      if ('omissions' in result) {
        setStatus(null);
        setReview({ ...result, workspaceId });
        return;
      }
      downloadBlob(result.blob, result.filename);
      const text = [
        t('settings.archive.ready', { count: result.images }),
        result.missing ? t('settings.archive.omitted', { count: result.missing }) : '',
      ]
        .filter(Boolean)
        .join(' ');
      setStatus({ target: workspaceId, text, failed: false });
      addToast(text, result.missing ? 'warning' : 'success');
    } catch (error) {
      reportError(workspaceId, error);
    } finally {
      setBusy(null);
    }
  };
  const importWorkspace = async (file: File) => {
    begin('import', t('settings.archive.importing'));
    try {
      if (file.size > LIBRARY_ARCHIVE_MAX_BYTES) throw new Error(t('settings.archive.tooLarge'));
      const result = await importLibraryArchive(file);
      adoptWorkspace(
        {
          id: result.workspace.id,
          name: result.workspace.name,
          createdAt: Date.parse(result.workspace.createdAt),
          styleScope: result.workspace.styleScope,
        },
        { activate: true },
      );
      const repeats = result.duplicates?.filter((item) => item.skipped).length ?? 0;
      const elsewhere = (result.duplicates?.length ?? 0) - repeats;
      const importedNotes = [
        t('settings.archive.imported', {
          count: result.imported,
          workspace: result.workspace.name,
        }),
        repeats ? t('settings.archive.repeated', { count: repeats }) : '',
        elsewhere ? t('settings.archive.elsewhere', { count: elsewhere }) : '',
      ];
      const message = [
        ...importedNotes,
        result.skipped.length
          ? t('settings.archive.skippedFiles', {
              count: result.skipped.length,
              list: result.skipped.map((item) => `${item.file} (${item.reason})`).join(', '),
            })
          : '',
        result.missing.length
          ? t('settings.archive.missingFromExport', { count: result.missing.length })
          : '',
        result.skippedStylePacks.length
          ? t('settings.archive.skippedPacks', { packs: result.skippedStylePacks.join(', ') })
          : '',
      ]
        .filter(Boolean)
        .join(' ');
      setStatus({ target: 'import', text: message, failed: false });
      addToast(
        importedNotes.filter(Boolean).join(' '),
        result.skipped.length || result.missing.length || result.skippedStylePacks.length
          ? 'warning'
          : 'success',
      );
    } catch (error) {
      reportError('import', error);
    } finally {
      setBusy(null);
    }
  };
  return {
    busy,
    status,
    review,
    cancelReview: () => setReview(null),
    exportWorkspace,
    importWorkspace,
  };
}
