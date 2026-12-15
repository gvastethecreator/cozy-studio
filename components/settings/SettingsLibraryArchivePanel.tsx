import { FileUploadInput } from '@/components/ui/file-upload';
import { Button } from '@/components/ui/button';
import { useRef, useState } from 'react';
import { useToastUi, useWorkspaceState } from '../../contexts/GlobalContext';
import { LIBRARY_ARCHIVE_MAX_BYTES } from '../../packages/shared/src/libraryArchive';
import { exportLibraryArchive, importLibraryArchive } from '../../services/studio-api/workspaces';
import { downloadBlob } from '../../utils/fileUtils';
import { t } from '../../lib/i18n';

export function SettingsLibraryArchivePanel() {
  const { activeWorkspaceId, adoptWorkspace } = useWorkspaceState();
  const { addToast } = useToastUi();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const reportError = (error: unknown) => {
    const message = error instanceof Error ? error.message : t('settings.archive.failed');
    setStatus(message);
    addToast(message, 'error');
  };
  const exportWorkspace = async () => {
    setBusy(true);
    setStatus(t('settings.archive.preparing'));
    try {
      const result = await exportLibraryArchive(activeWorkspaceId);
      downloadBlob(result.blob, result.filename);
      const message = [
        t('settings.archive.downloaded', { count: result.images }),
        result.missing ? t('settings.archive.missingOnDisk', { count: result.missing }) : '',
      ]
        .filter(Boolean)
        .join(' ');
      setStatus(message);
      addToast(message, result.missing ? 'warning' : 'success');
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };
  const importWorkspace = async (file: File) => {
    setBusy(true);
    setStatus(t('settings.archive.importing'));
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
      setStatus(message);
      addToast(
        importedNotes.filter(Boolean).join(' '),
        result.skipped.length || result.missing.length || result.skippedStylePacks.length
          ? 'warning'
          : 'success',
      );
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-(--space-2)">
      <div className="flex flex-wrap gap-(--space-2)">
        <Button
          variant="secondary"
          type="button"
          disabled={busy}
          onClick={() => void exportWorkspace()}
          aria-label={t('settings.archive.exportLabel')}
          className="px-(--space-3)"
        >
          {t('settings.archive.exportLabel')}
        </Button>
        <Button
          variant="secondary"
          type="button"
          disabled={busy}
          onClick={() => picker.current?.click()}
          className="px-(--space-3)"
        >
          {t('settings.archive.import')}
        </Button>
        <FileUploadInput
          ref={picker}

          accept=".zip,application/zip"
          className="hidden"
          aria-label={t('settings.archive.zipLabel')}
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void importWorkspace(file);
          }}
        />
      </div>
      <p
        role="status"
        aria-live="polite"
        className="mt-(--space-2) break-words text-xs studio-muted"
      >
        {status}
      </p>
    </div>
  );
}
