import { IconArrowBackUp, IconBan, IconEye, IconPhoto, IconPhotoOff } from '@tabler/icons-react';
import type { CSSProperties } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { runProgressText, type RunProgress } from '../../hooks/useRunProgress';
import { requestStudioOpen } from '../../hooks/useStudioOpenRequest';
import { useT } from '../../lib/i18n';
import type { CatalogImage } from '../../packages/shared/src';
import { toStudioAssetUrl } from '../../services/studio-api/assetUrls';

const GAP = 10;

/** The biggest tile that leaves room for all of them: the best of one, two… columns, in CSS. */
function placeWidth(count: number, ratio: number) {
  const sizes = Array.from({ length: count }, (_, index) => {
    const columns = index + 1;
    const rows = Math.ceil(count / columns);
    const byWidth = `(100cqw - ${GAP * (columns - 1)}px) / ${columns}`;
    const byHeight = `(100cqh - ${GAP * (rows - 1)}px) / ${rows} * ${ratio}`;
    return `min(${byWidth}, ${byHeight})`;
  });
  // Half a pixel less, so rounding never pushes the last tile to a new row.
  return `calc(max(${sizes.join(', ')}) - 0.5px)`;
}

/** A place on the canvas for each image of a run: it fills when the image is made. */
export function RunPlaces({
  run,
  images,
  onOpenImage,
}: {
  run: RunProgress;
  images: ReadonlyMap<string, CatalogImage>;
  onOpenImage: (imageId: string, imageIds: string[]) => void;
}) {
  const { t } = useT();
  const [width = 1, height = 1] = run.aspectRatio.split(':').map(Number);
  const ratio = width > 0 && height > 0 ? width / height : 1;
  const imageIds = run.jobIds.flatMap((id) => images.get(id)?.id ?? []);
  return (
    <div className="run-places">
      <div
        className="run-places-grid"
        role="group"
        aria-label={t('create.run.places')}
        style={
          {
            '--place-width': placeWidth(run.statuses.length, ratio),
            '--place-ratio': ratio,
            gap: GAP,
          } as CSSProperties
        }
      >
        {run.statuses.map((status, index) => {
          const key = run.jobIds[index] ?? index;
          const image = images.get(run.jobIds[index] ?? '');
          if (status === 'running' || status === 'queued')
            return (
              <Skeleton
                key={key}
                className="run-place"
                animation={status === 'running' ? 'shimmer' : 'solid'}
              />
            );
          if (image)
            return (
              <button
                key={key}
                type="button"
                className="run-place"
                aria-label={t('activity.openImage')}
                onClick={() => onOpenImage(image.id, imageIds)}
              >
                <img
                  src={toStudioAssetUrl(image.publicUrl, { variant: 'thumb', maxEdge: 1024 })}
                  alt=""
                  decoding="async"
                />
              </button>
            );
          const Icon =
            status === 'failed'
              ? IconPhotoOff
              : status === 'needs_review'
                ? IconEye
                : status === 'cancelled'
                  ? IconBan
                  : IconPhoto;
          const label = t(`activity.tile.${status === 'completed' ? 'gone' : status}`);
          return (
            <button
              key={key}
              type="button"
              className="run-place"
              data-state={status}
              aria-label={label}
              data-tooltip={label}
              onClick={() =>
                run.batchId && requestStudioOpen({ kind: 'batch', batchId: run.batchId })
              }
            >
              <Icon size={28} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Takes the place of the image tools, which have no image to work on until one is made. */
export function RunPlacesHeader({ run, onBack }: { run: RunProgress; onBack?: () => void }) {
  const { t } = useT();
  return (
    <div className="recipe-result-toolbar">
      <div className="recipe-result-toolbar-row run-places-header">
        <span role="status">{runProgressText(run)}</span>
        {onBack ? (
          <Button variant="ghost" size="sm" type="button" onClick={onBack}>
            <IconArrowBackUp size={14} aria-hidden="true" />
            {t('create.run.back')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
