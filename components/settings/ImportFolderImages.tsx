import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { IconCheck as Check, IconPhotoOff as NoPreview } from '@tabler/icons-react';
import type { ExternalOutputSourceFile } from '../../packages/shared/src/outputSources';
import { formatBytes, useT } from '../../lib/i18n';
import { getExternalOutputSourceThumbnailUrl } from '../../services/studio-api/outputSources';

/** One line of pictures; the last place opens the rest, which load as they scroll into view. */
const FIRST = 9;

/** The new images of one import folder. A click chooses one, Shift+click every one up to it. */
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
  const { t, language } = useT();
  const gridRef = useRef<HTMLDivElement>(null);
  const [showAll, setShowAll] = useState(false);
  // One picture is in the Tab order; the arrow keys move between them.
  const [current, setCurrent] = useState(0);
  const anchor = useRef(0);
  const folded = !showAll && files.length > FIRST;
  const shown = folded ? files.slice(0, FIRST - 1) : files;
  const reachable = Math.min(current, shown.length - 1);

  const choose = (index: number, event: MouseEvent) => {
    const path = files[index]!.relativePath;
    const next = new Set(selected);
    if (event.shiftKey) {
      const [from, to] = [anchor.current, index].sort((a, b) => a - b) as [number, number];
      for (const file of files.slice(from, to + 1)) next.add(file.relativePath);
    } else if (!next.delete(path)) next.add(path);
    anchor.current = index;
    setCurrent(index);
    onSelect([...next]);
  };

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const tiles = [...(gridRef.current?.querySelectorAll<HTMLElement>('button') ?? [])];
    const at = tiles.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const top = tiles[0]!.offsetTop;
    const columns = tiles.filter((tile) => tile.offsetTop === top).length;
    const next = {
      ArrowRight: at + 1,
      ArrowLeft: at - 1,
      ArrowDown: at + columns,
      ArrowUp: at - columns,
      Home: 0,
      End: tiles.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const tile = tiles[next];
    if (!tile) return;
    if (next < shown.length) setCurrent(next);
    tile.focus();
  };

  return (
    <div
      ref={gridRef}
      role="group"
      aria-label={t('settings.importSources.images')}
      className="import-images"
      onKeyDown={move}
    >
      {shown.map((file, index) => {
        const chosen = selected.has(file.relativePath);
        const date = file.modifiedAt
          ? new Date(file.modifiedAt).toLocaleDateString(language, { dateStyle: 'medium' })
          : null;
        return (
          <button
            key={file.relativePath}
            type="button"
            role="checkbox"
            aria-checked={chosen}
            aria-label={t('settings.importSources.selectFile', { path: file.relativePath })}
            data-tooltip={[file.relativePath, date, formatBytes(file.sizeBytes)]
              .filter(Boolean)
              .join(' · ')}
            tabIndex={index === reachable ? 0 : -1}
            disabled={disabled}
            className="import-image"
            onClick={(event) => choose(index, event)}
          >
            <Thumbnail src={getExternalOutputSourceThumbnailUrl(sourceId, file)} />
            <span aria-hidden="true" className="import-image-check">
              <Check width={12} height={12} stroke={3} />
            </span>
          </button>
        );
      })}
      {folded ? (
        <button
          type="button"
          className="import-image"
          aria-label={t('settings.importSources.showRest', {
            count: String(files.length - shown.length),
          })}
          data-tooltip={t('settings.importSources.showRest', {
            count: String(files.length - shown.length),
          })}
          onClick={() => {
            setShowAll(true);
            setCurrent(shown.length);
            // The focus goes on to the first picture that was folded.
            requestAnimationFrame(() =>
              gridRef.current?.querySelectorAll<HTMLElement>('button')[shown.length]?.focus(),
            );
          }}
        >
          <Thumbnail src={getExternalOutputSourceThumbnailUrl(sourceId, files[shown.length]!)} />
          <span aria-hidden="true" className="import-image-rest">
            +{files.length - shown.length}
          </span>
        </button>
      ) : null}
    </div>
  );
}

/** A square of the picture. A file Studio cannot draw keeps its place with an icon. */
function Thumbnail({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <NoPreview aria-hidden="true" width={18} height={18} />
  ) : (
    <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
  );
}
