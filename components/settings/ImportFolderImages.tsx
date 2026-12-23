import { Checkbox } from '@/components/ui/checkbox';
import type { ExternalOutputSourceFile } from '../../packages/shared/src/outputSources';
import { formatBytes, useT } from '../../lib/i18n';
import { getExternalOutputSourceThumbnailUrl } from '../../services/studio-api/outputSources';

/** The new images of one import folder, to choose which ones to bring in. */
export function ImportFolderImages({
  sourceId,
  files,
  selected,
  disabled,
  onSelect,
}: {
  sourceId: string;
  files: ExternalOutputSourceFile[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  onSelect: (paths: string[]) => void;
}) {
  const { t } = useT();
  const toggle = (path: string) =>
    onSelect(
      selected.has(path) ? [...selected].filter((item) => item !== path) : [...selected, path],
    );
  return (
    <div className="max-h-72 space-y-1 overflow-y-auto overscroll-contain">
      {files.map((file) => (
        <label
          key={file.relativePath}
          className="flex cursor-pointer items-center justify-between gap-(--space-3) rounded-[var(--wb-radius)] px-(--space-2) py-1 transition-colors hover:bg-[color:var(--wb-panel)]"
        >
          <span className="flex min-w-0 items-center gap-(--space-2)">
            <Checkbox
              checked={selected.has(file.relativePath)}
              disabled={disabled}
              aria-label={t('settings.importSources.selectFile', { path: file.relativePath })}
              className="size-3.5 shrink-0 accent-[var(--wb-accent)]"
              onCheckedChange={() => toggle(file.relativePath)}
            />
            <img
              src={getExternalOutputSourceThumbnailUrl(sourceId, file)}
              alt=""
              loading="lazy"
              decoding="async"
              width={36}
              height={36}
              className="size-9 shrink-0 rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)] object-cover"
              onError={(event) => {
                event.currentTarget.style.visibility = 'hidden';
              }}
            />
            <span className="break-all">{file.relativePath}</span>
          </span>
          <span className="shrink-0 text-[color:var(--wb-muted)]">
            {formatBytes(file.sizeBytes)}
          </span>
        </label>
      ))}
    </div>
  );
}
