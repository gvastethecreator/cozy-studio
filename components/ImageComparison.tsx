import { ProviderBadge } from './ProviderBadge';
import { imageProvider } from '../lib/providerBrand';
import { Button } from '@/components/ui/button';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  IconHeart as Heart,
  IconHeartFilled as HeartSolid,
  IconMinus as Minus,
  IconPlus as Plus,
  IconX as X,
} from '@tabler/icons-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import { cn } from '@/lib/utils';
import { useImagePanZoom } from '../lib/imagePanZoom';
import { resolveViewerThumbnail } from '../lib/viewerPictures';
import { formatPercent, useT } from '../lib/i18n';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import {
  buildGenerationConfigFromCatalogImage,
  readAppliedStyles,
} from '../utils/catalogImageGenerationConfig';
import { COMFY_WORKFLOW_MODEL } from '../packages/shared/src/customProviders';
import type { CatalogImage } from '../packages/shared/src/types';
import type { GeneratedImageWithConfig } from '../types';
import { ImageOrganizationPicker } from './ImageOrganizationPicker';
import { SettingsInfo } from './settings/SettingsLayout';

export const COMPARE_MAX_IMAGES = 9;

const MISSING = '—';
const FIELD_LABEL_KEYS = {
  Prompt: 'compare.field.prompt',
  Style: 'compare.field.style',
  Model: 'compare.field.model',
  Size: 'compare.field.size',
} as const;
type Field = keyof typeof FIELD_LABEL_KEYS;
type Caption = [Field, string][];

/** Summaries can identify the model before the full style details arrive. */
function describeImage(image: GeneratedImageWithConfig, detail?: CatalogImage): Caption {
  const config = detail ? buildGenerationConfigFromCatalogImage(detail) : image.config;
  // The stored model only; the config builder would fill in the Codex default.
  const stored = image.providerModel ?? detail?.generationConfig?.executionModel;
  // Local workflows store one shared id here; their provider name is the model.
  const model = stored === COMFY_WORKFLOW_MODEL ? undefined : stored;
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
  const thumbnail = resolveViewerThumbnail(image);
  return (
    <figure
      hidden={hidden}
      aria-label={t('compare.image', { number })}
      className="flex min-w-0 flex-col gap-2"
    >
      <div
        data-pan-zoom-cell
        className={`relative min-h-32 flex-1 touch-none overflow-hidden rounded ${picked ? 'bg-accent-tint' : 'bg-[color:var(--wb-well)]'}`}
      >
        <div
          className="absolute top-1/2 left-1/2 size-full"
          style={{ transform: 'var(--pan-zoom-transform, translate(-50%, -50%))' }}
        >
          {thumbnail && status === 'loading' && (
            <img
              src={thumbnail}
              alt=""
              draggable={false}
              className="absolute inset-0 size-full object-contain"
            />
          )}
          <img
            src={image.sourceUrl ?? image.src}
            alt={t('compare.imageAlt', {
              number,
              prompt: image.config.prompt || t('compare.selectedResult'),
            })}
            draggable={false}
            className={`size-full object-contain ${status === 'ready' ? '' : 'invisible'}`}
            decoding="sync"
            onLoad={({ currentTarget: original }) => {
              // It decodes while it is still hidden, so nine originals never hold up a frame.
              const ready = () => setStatus('ready');
              if (original.decode) original.decode().then(ready, ready);
              else ready();
            }}
            onError={() => setStatus('error')}
          />
        </div>
        <span
          aria-hidden="true"
          className="absolute top-2 left-2 rounded bg-black/70 px-1.5 text-xs text-white tabular-nums"
        >
          {number}
        </span>
        {(status === 'error' || (status === 'loading' && !thumbnail)) && (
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
        className="flex min-w-0 flex-wrap items-start gap-2"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <dl className="grid min-w-0 grow basis-48 grid-cols-[auto_minmax(0,1fr)] gap-x-2 text-xs">
          {image.providerId && (
            <>
              <dt className="text-[color:var(--wb-muted)]">{t('compare.field.provider')}</dt>
              <dd>
                <ProviderBadge {...imageProvider(image)} />
              </dd>
            </>
          )}
          {caption.map(([field, value]) => (
            <React.Fragment key={field}>
              <dt className="text-[color:var(--wb-muted)]">{t(FIELD_LABEL_KEYS[field])}</dt>
              <dd className="line-clamp-2 break-words" data-tooltip={value}>
                {value}
              </dd>
            </React.Fragment>
          ))}
        </dl>
        <Button
          variant="secondary"
          size="sm"
          type="button"
          aria-pressed={picked}
          aria-label={t('compare.pickImage', { number })}
          data-tooltip={t('compare.pickHelp')}
          onClick={() => onPick(image)}
          className={cn('shrink-0 text-xs', picked && 'bg-accent-tint')}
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
  const width = images[reference]?.width ?? 0;
  const height = images[reference]?.height ?? 0;
  const zoom = useImagePanZoom(true, `${idsKey}:${single}`, {
    actualScale: (viewport) => {
      const cell = viewport.querySelectorAll<HTMLElement>('[data-pan-zoom-cell]')[reference];
      const original = cell?.querySelector<HTMLImageElement>('img:last-of-type');
      if (!cell?.clientWidth || !cell.clientHeight) return 1;
      return Math.max(
        (original?.naturalWidth || width) / cell.clientWidth,
        (original?.naturalHeight || height) / cell.clientHeight,
      );
    },
  });
  const { repaint } = zoom;
  useEffect(() => repaint(), [repaint, reference]);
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
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex min-w-0 items-center gap-1">
              <h2 className="text-sm font-semibold">{title}</h2>
              <SettingsInfo
                label={title}
                text={`${t(single ? 'compare.singleHint' : 'compare.gridHint')} ${t('compare.gestureHint')}`}
              />
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={t('compare.close')}
              data-tooltip={t('compare.close')}
              onClick={onClose}
              className="ml-auto sm:order-last"
            >
              <X aria-hidden="true" />
            </Button>
            {/* On a phone the two switches take their own line, below the title and the close button. */}
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <ToggleGroup
                aria-label={t('compare.layout')}
                size="sm"
                required
                value={[single ? 'single' : 'grid']}
                onValueChange={(next: string[]) => setSingle(next[0] === 'single')}
              >
                <Toggle value="grid" className="h-7 min-w-0 px-2.5 text-xs">
                  {t('compare.sideBySide')}
                </Toggle>
                <Toggle value="single" className="h-7 min-w-0 px-2.5 text-xs">
                  {t('compare.oneAtATime')}
                </Toggle>
              </ToggleGroup>
              {single && (
                <ToggleGroup
                  aria-label={t('compare.shownImage')}
                  size="sm"
                  required
                  value={[String(shown)]}
                  onValueChange={(next: string[]) => setShown(Number(next[0]))}
                >
                  {images.map((image, index) => (
                    <Toggle
                      key={image.id}
                      value={String(index)}
                      aria-label={t('compare.showImage', { number: index + 1 })}
                      className="h-7 min-w-7 px-2 text-xs tabular-nums"
                    >
                      {index + 1}
                    </Toggle>
                  ))}
                </ToggleGroup>
              )}
            </div>
          </div>
          {same.length > 0 && (
            <p
              className="line-clamp-2 text-xs text-[color:var(--wb-muted)]"
              data-tooltip={sameText}
            >
              <span className="font-medium text-[color:var(--wb-ink)]">
                {t('compare.sameInAll')}
              </span>{' '}
              {sameText}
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
                  key={`${image.id}:${image.sourceUrl ?? image.src}`}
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
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                onClick={zoom.zoomOut}
                aria-label={t('compare.zoomOut')}
                data-tooltip={t('compare.zoomOut')}
              >
                <Minus aria-hidden="true" />
              </Button>
              <span
                className="min-w-12 text-center text-xs tabular-nums"
                data-tooltip={t('compare.zoomHint')}
              >
                {formatPercent(zoom.scale * 100)}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                onClick={zoom.zoomIn}
                aria-label={t('compare.zoomIn')}
                data-tooltip={t('compare.zoomIn')}
              >
                <Plus aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                className="text-xs"
                onClick={zoom.fit}
              >
                {t('compare.fit')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                className="text-xs"
                onClick={zoom.actualSize}
              >
                {t('compare.actualSize')}
              </Button>
            </div>
            <p role="status" className="ml-auto text-xs text-[color:var(--wb-muted)]">
              {pickIndex >= 0 ? t('compare.picked', { number: pickIndex + 1 }) : ''}
            </p>
            {pickIndex >= 0 && (
              <details
                className="relative"
                onToggle={(event) => setPickerOpen(event.currentTarget.open)}
              >
                <summary className="studio-ghost-control cursor-pointer rounded-[var(--wb-radius)] px-3 py-1.5 text-xs">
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
