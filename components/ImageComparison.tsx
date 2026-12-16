import { Button } from '@/components/ui/button';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { IconHeart as Heart, IconHeartFilled as HeartSolid } from '@tabler/icons-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useImagePanZoom } from '../lib/imagePanZoom';
import { providerBrandChipLabel } from '../lib/providerBrand';
import { formatPercent, useT } from '../lib/i18n';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import {
  buildGenerationConfigFromCatalogImage,
  readAppliedStyles,
} from '../utils/catalogImageGenerationConfig';
import type { CatalogImage } from '../packages/shared/src/types';
import type { GeneratedImageWithConfig } from '../types';
import { ImageOrganizationPicker } from './ImageOrganizationPicker';

export const COMPARE_MAX_IMAGES = 9;

const MISSING = '—';
const FIELD_LABEL_KEYS = {
  Prompt: 'compare.field.prompt',
  Style: 'compare.field.style',
  Model: 'compare.field.model',
  Provider: 'compare.field.provider',
  Size: 'compare.field.size',
} as const;
type Field = keyof typeof FIELD_LABEL_KEYS;
type Caption = [Field, string][];

/** Grid summaries carry no generation config, so Style and Model wait for the detail. */
function describeImage(image: GeneratedImageWithConfig, detail?: CatalogImage): Caption {
  const config = detail ? buildGenerationConfigFromCatalogImage(detail) : image.config;
  // The stored model only; the config builder would fill in the Codex default.
  const model = detail?.generationConfig?.executionModel;
  const format = image.mimeType?.split('/')[1]?.toUpperCase();
  return [
    ['Prompt', config.prompt || MISSING],
    [
      'Style',
      readAppliedStyles(config)
        .map((style) => style.presetName)
        .join(', ') || MISSING,
    ],
    ['Model', typeof model === 'string' && model ? model : MISSING],
    ['Provider', image.providerId ? providerBrandChipLabel(image.providerId) : MISSING],
    [
      'Size',
      image.width && image.height
        ? [`${image.width} × ${image.height}`, format].filter(Boolean).join(', ')
        : MISSING,
    ],
  ];
}

const CompareCell = React.memo(function CompareCell({
  image,
  number,
  caption,
  picked,
  hidden,
  onPick,
}: {
  image: GeneratedImageWithConfig;
  number: number;
  caption: Caption;
  picked: boolean;
  hidden: boolean;
  onPick: (image: GeneratedImageWithConfig) => void;
}) {
  const { t } = useT();
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  return (
    <figure
      hidden={hidden}
      aria-label={t('compare.image', { number })}
      className="flex min-w-0 flex-col gap-2"
    >
      <div
        data-pan-zoom-cell
        className={`relative min-h-32 flex-1 touch-none overflow-hidden rounded bg-black/40 ${picked ? 'ring-2 ring-[color:var(--control-edge)] bg-accent-tint' : ''}`}
      >
        {/* ponytail: originals in every cell; load thumbnails at fit if 9 large originals stall. */}
        <div
          className="absolute top-1/2 left-1/2 size-full"
          style={{ transform: 'var(--pan-zoom-transform, translate(-50%, -50%))' }}
        >
          <img
            src={image.sourceUrl ?? image.src}
            alt={t('compare.imageAlt', {
              number,
              prompt: image.config.prompt || t('compare.selectedResult'),
            })}
            draggable={false}
            className={`size-full object-contain ${status === 'ready' ? '' : 'invisible'}`}
            onLoad={() => setStatus('ready')}
            onError={() => setStatus('error')}
          />
        </div>
        <span
          aria-hidden="true"
          className="absolute top-2 left-2 rounded bg-black/70 px-1.5 text-xs text-white tabular-nums"
        >
          {number}
        </span>
        {status !== 'ready' && (
          <p
            role={status === 'error' ? 'alert' : 'status'}
            className="absolute inset-0 flex items-center justify-center p-3 text-center text-sm"
          >
            {status === 'error' ? t('compare.imageError') : t('compare.imageLoading')}
          </p>
        )}
      </div>
      {/* Stop the viewport drag here so the caption text and Pick get normal pointer input. */}
      <figcaption
        className="flex min-w-0 items-start gap-2"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <dl className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-xs">
          {caption.map(([field, value]) => (
            <React.Fragment key={field}>
              <dt className="text-[color:var(--wb-muted)]">{t(FIELD_LABEL_KEYS[field])}</dt>
              <dd className="line-clamp-2 break-words" title={value}>
                {value}
              </dd>
            </React.Fragment>
          ))}
        </dl>
        <Button
          variant="secondary"
          size="icon"
          type="button"
          aria-pressed={picked}
          aria-label={t('compare.pickImage', { number })}
          onClick={() => onPick(image)}
          className=" shrink-0 rounded"
        >
          {image.isFavorite ? (
            <HeartSolid aria-hidden="true" width={14} height={14} />
          ) : (
            <Heart aria-hidden="true" width={14} height={14} />
          )}
          {t('compare.pick')}
        </Button>
      </figcaption>
    </figure>
  );
});

export function ImageComparison({
  images,
  workspaceId,
  onToggleFavorite,
  onClose: onClosed,
}: {
  images: GeneratedImageWithConfig[];
  workspaceId: string;
  onToggleFavorite: (imageId: string) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const onClose = () => setDialogOpen(false);
  const [single, setSingle] = useState(false);
  const [shownIndex, setShown] = useState(0);
  // Images can leave while the dialog is open; keep the shown index inside the list.
  const shown = Math.min(shownIndex, images.length - 1);
  const [pickId, setPickId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [details, setDetails] = useState<Record<string, CatalogImage>>({});
  const idsKey = images.map((image) => image.id).join(':');
  const reference = single ? shown : 0;
  // Actual size is 1:1 for the reference original (the first, or the shown one) in its fitted cell.
  const zoom = useImagePanZoom(true, `${idsKey}:${single}`, (viewport) => {
    const cell = viewport.querySelectorAll<HTMLElement>('[data-pan-zoom-cell]')[reference];
    const image = cell?.querySelector('img');
    return cell?.clientWidth && cell.clientHeight && image?.naturalWidth
      ? Math.max(image.naturalWidth / cell.clientWidth, image.naturalHeight / cell.clientHeight)
      : 1;
  });
  const title = t('compare.title', { count: images.length });

  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled(idsKey.split(':').map((id) => getCatalogImageDetail(id))).then(
      (results) => {
        if (cancelled) return;
        setDetails(
          Object.fromEntries(
            results.flatMap((result) =>
              result.status === 'fulfilled' ? [[result.value.id, result.value]] : [],
            ),
          ),
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [idsKey]);

  // Fields equal in every image go to one line; each caption lists only what differs.
  const { same, captions } = useMemo(() => {
    const described = images.map((image) => describeImage(image, details[image.id]));
    const differs = described[0].map(([, value], row) =>
      described.some((rows) => rows[row][1] !== value),
    );
    return {
      same: described[0].filter(([, value], row) => !differs[row] && value !== MISSING),
      captions: described.map((rows) => rows.filter((_, row) => differs[row])),
    };
  }, [images, details]);

  const pick = useCallback(
    (image: GeneratedImageWithConfig) => {
      setPickId(image.id);
      // Pick only ever adds a favorite; it never removes one.
      if (!image.isFavorite) onToggleFavorite(image.id);
    },
    [onToggleFavorite],
  );

  const pickIndex = images.findIndex((image) => image.id === pickId);
  const columns = single
    ? 'grid-cols-1'
    : images.length === 2 || images.length === 4
      ? 'grid-cols-2'
      : 'grid-cols-2 sm:grid-cols-3';
  const sameText = same
    .map(([field, value]) => `${t(FIELD_LABEL_KEYS[field])}: ${value}`)
    .join(' · ');

  return (
    <Dialog
      open={dialogOpen}
      closeOnOutsidePress={false}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-label={title}
        className="h-[90vh] w-[94vw] max-w-none sm:max-w-none gap-0 p-0"
      >
        <div className="flex h-full flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-semibold">{title}</h2>
            <div role="group" aria-label={t('compare.layout')} className="flex">
              {(['compare.sideBySide', 'compare.oneAtATime'] as const).map((labelKey) => {
                const pressed = (labelKey === 'compare.oneAtATime') === single;
                return (
                  <Button
                    variant="ghost"
                    key={labelKey}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => setSingle(labelKey === 'compare.oneAtATime')}
                    className={`studio-tab ${pressed ? 'is-active' : ''}`}
                  >
                    {t(labelKey)}
                  </Button>
                );
              })}
            </div>
            {single && (
              <div role="group" aria-label={t('compare.shownImage')} className="flex flex-wrap">
                {images.map((image, index) => (
                  <Button
                    variant="ghost"
                    key={image.id}
                    type="button"
                    aria-pressed={shown === index}
                    aria-label={t('compare.showImage', { number: index + 1 })}
                    onClick={() => setShown(index)}
                    className={`studio-tab tabular-nums ${shown === index ? 'is-active' : ''}`}
                  >
                    {index + 1}
                  </Button>
                ))}
              </div>
            )}
            <Button
              variant="secondary"
              type="button"
              onClick={onClose}
              className=" ml-auto rounded px-3 py-2"
            >
              {t('compare.close')}
            </Button>
          </div>
          <p className="text-sm">
            {single ? t('compare.singleHint') : t('compare.gridHint')} {t('compare.gestureHint')}
          </p>
          {same.length > 0 && (
            <p className="line-clamp-2 text-xs" title={sameText}>
              <span className="font-semibold">{t('compare.sameInAll')}</span> {sameText}
            </p>
          )}
          {/* Rows never shrink below a usable cell and its caption; this wrapper scrolls instead. */}
          <div data-pan-zoom-scroll className="min-h-0 flex-1 overflow-y-auto">
            <div
              ref={zoom.viewportRef}
              {...zoom.viewportProps}
              role="group"
              tabIndex={0}
              aria-label={t('compare.viewport')}
              className={`grid min-h-full auto-rows-[minmax(min-content,1fr)] gap-3 rounded -outline-offset-2 ${columns}`}
            >
              {images.map((image, index) => (
                <CompareCell
                  key={image.id}
                  image={image}
                  number={index + 1}
                  caption={captions[index]}
                  picked={image.id === pickId}
                  hidden={single && index !== shown}
                  onPick={pick}
                />
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              type="button"
              onClick={zoom.zoomOut}
              aria-label={t('compare.zoomOut')}
              className=" rounded px-3 py-2"
            >
              −
            </Button>
            <span className="text-sm tabular-nums" title={t('compare.zoomHint')}>
              {formatPercent(zoom.scale * 100)}
            </span>
            <Button
              variant="secondary"
              type="button"
              onClick={zoom.zoomIn}
              aria-label={t('compare.zoomIn')}
              className=" rounded px-3 py-2"
            >
              +
            </Button>
            <Button
              variant="secondary"
              type="button"
              onClick={zoom.fit}
              className=" rounded px-3 py-2"
            >
              {t('compare.fit')}
            </Button>
            <Button
              variant="secondary"
              type="button"
              onClick={zoom.actualSize}
              className=" rounded px-3 py-2"
            >
              {t('compare.actualSize')}
            </Button>
            <p role="status" className="ml-auto text-sm">
              {pickIndex >= 0 ? t('compare.picked', { number: pickIndex + 1 }) : ''}
            </p>
            {pickIndex >= 0 && (
              <details
                className="relative"
                onToggle={(event) => setPickerOpen(event.currentTarget.open)}
              >
                <summary className="studio-ghost-control cursor-pointer rounded px-3 py-2">
                  {t('compare.addPickToCollection')}
                </summary>
                {pickerOpen && (
                  <div
                    role="menu"
                    aria-label={t('compare.pickCollections')}
                    className="absolute right-0 bottom-full z-10 mb-2 w-72 rounded border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-2"
                  >
                    <ImageOrganizationPicker
                      key={images[pickIndex].id}
                      kind="collection"
                      workspaceId={workspaceId}
                      images={[images[pickIndex]]}
                    />
                  </div>
                )}
              </details>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
