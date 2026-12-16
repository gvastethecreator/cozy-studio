import { useEffect, useRef } from 'react';
import {
  IconFileDownload as DropIcon,
  IconFileText as FileIcon,
  IconFileZip as ZipIcon,
  IconFolderFilled as FolderIcon,
  IconX as Remove,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { FileUploadInput } from '@/components/ui/file-upload';
import { formatBytes, useT } from '../../lib/i18n';
import { WILDCARD_IMPORT_EXTENSIONS } from '../../packages/shared/src/wildcards/limits';
import { selectionFromInput, type WildcardSelection } from './wildcardImport';

const ACCEPT = ['.zip', ...WILDCARD_IMPORT_EXTENSIONS].join(',');

/** What an import copies: a place to drop or choose one file or folder, then the chosen one. */
export function WildcardImportSource({
  picked,
  dragging,
  disabled,
  onPick,
}: {
  picked: WildcardSelection | null;
  dragging: boolean;
  disabled: boolean;
  onPick: (pick: WildcardSelection | null) => void;
}) {
  const { t } = useT();
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const cleared = useRef(false);

  useEffect(() => {
    if (!picked && cleared.current) chooseButton.current?.focus();
    cleared.current = !!picked;
  }, [picked]);

  if (picked) {
    const Icon = picked.folder ? FolderIcon : /\.zip$/i.test(picked.name) ? ZipIcon : FileIcon;
    return (
      <div className="wildcard-import-picked">
        <span className="wildcard-import-icon">
          <Icon width={18} height={18} aria-hidden="true" />
        </span>
        <span className="wildcard-import-text">
          <strong data-tooltip={picked.name}>{picked.name}</strong>
          <span>
            {picked.folder
              ? `${t('wildcards.manage.importFiles', { count: picked.files.length })} · `
              : null}
            {formatBytes(picked.bytes)}
          </span>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          aria-label={t('wildcards.manage.importRemove')}
          data-tooltip={t('wildcards.manage.importRemove')}
          onClick={() => onPick(null)}
        >
          <Remove width={15} height={15} aria-hidden="true" />
        </Button>
      </div>
    );
  }

  const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = selectionFromInput(event.target.files!);
    // The same choice again must still count as a change.
    event.target.value = '';
    if (next) onPick(next);
  };
  return (
    <div className="wildcard-import-drop" data-dragging={dragging || undefined}>
      <span className="wildcard-import-icon">
        <DropIcon width={18} height={18} aria-hidden="true" />
      </span>
      <span className="wildcard-import-text">
        <strong>{t('wildcards.manage.importDrop')}</strong>
        <span>{t('wildcards.manage.importFormats')}</span>
      </span>
      <span className="wildcard-import-actions">
        <Button
          ref={chooseButton}
          type="button"
          variant="secondary"
          size="sm"
          data-wildcard-choose
          onClick={() => fileInput.current?.click()}
        >
          {t('wildcards.manage.chooseFile')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => folderInput.current?.click()}
        >
          {t('wildcards.manage.chooseFolder')}
        </Button>
      </span>
      <FileUploadInput
        ref={fileInput}
        accept={ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        onChange={choose}
      />
      <FileUploadInput
        ref={folderInput}
        webkitdirectory=""
        tabIndex={-1}
        aria-hidden="true"
        onChange={choose}
      />
    </div>
  );
}
