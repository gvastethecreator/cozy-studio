import { Button } from '@/components/ui/button';
import Tooltip from '@/components/StudioTooltip';
import {
  IconMinus as Minus,
  IconPhotoOff as PhotoOff,
  IconPlus as Plus,
  IconRefresh as RefreshCw,
} from '@tabler/icons-react';
import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { useSettledImage } from '../hooks/useViewerPresentation';
import { formatPercent, t } from '../lib/i18n';
import { useImagePanZoomEngine } from '../lib/imagePanZoom';
import { resolveStudioCarouselDisplaySrc } from '../lib/studioCarouselImage';
import { flyFromCard, flyToCard, VIEWER_FIT_INSET } from '../lib/viewerFlight';
import {
  cancelPictureLoad,
  findCardPicture,
  isPictureDecoded,
  resolveViewerThumbnail,
} from '../lib/viewerPictures';
import type { GeneratedImageWithConfig } from '../types';

type OriginalState = 'loading' | 'shown' | 'failed';

/** An image that stops loading when it leaves the page before it is complete. */
function CancellableImage({
  onReady,
  ...props
}: React.ComponentProps<'img'> & { onReady: (image: HTMLImageElement) => void }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = ref.current;
    return () => {
      if (image) window.setTimeout(() => !image.isConnected && cancelPictureLoad(image));
    };
  }, []);
  return (
    <img
      {...props}
      ref={ref}
      alt=""
      draggable={false}
      decoding="sync"
      onLoad={({ currentTarget: image }) => {
        const ready = () => onReady(image);
        // It decodes off the main thread while it is still hidden, so no frame waits for it.
        if (image.decode) image.decode().then(ready, ready);
        else ready();
      }}
    />
  );
}

function ZoomLevel({
  engine,
  disabled,
}: {
  engine: Pick<
    ReturnType<typeof useImagePanZoomEngine>,
    'subscribeScale' | 'getScale' | 'actualSize'
  >;
  disabled: boolean;
}) {
  const scale = useSyncExternalStore(engine.subscribeScale, engine.getScale, engine.getScale);
  return (
    <Button
      variant="ghost"
      type="button"
      aria-label={t('viewer.zoomReset')}
      data-tooltip={t('viewer.zoomLevelHint')}
      disabled={disabled}
      onClick={engine.actualSize}
      className="viewer-zoom-level"
    >
      {disabled ? '—' : formatPercent(scale * 100)}
    </Button>
  );
}

const stopPointer = {
  onPointerDown: (event: React.PointerEvent) => event.stopPropagation(),
  onDoubleClick: (event: React.MouseEvent) => event.stopPropagation(),
};

/**
 * The image on the stage. The box has the size of the original from the first frame; a small
 * version fills it until the original is decoded, so nothing moves when the sharp picture arrives.
 */
export const ViewerPicture = React.memo(function ViewerPicture({
  image,
  comparing,
  closing,
  controlsTarget,
  onOriginalSize,
  onSettled,
}: {
  image: GeneratedImageWithConfig;
  /** The reference image to show in place of the image while the user compares. */
  comparing: string | null;
  closing: boolean;
  controlsTarget: HTMLElement | null;
  onOriginalSize: (src: string, width: number, height: number) => void;
  /** The sharp picture is on screen, or it cannot be. */
  onSettled: (imageId: string) => void;
}) {
  const [background, setBackground] = useState<'dark' | 'light' | 'checkered'>('dark');
  const originalSrc = resolveStudioCarouselDisplaySrc({ image, isComparing: false });
  const [opening] = useState(() => ({ id: image.id, card: findCardPicture(image.id)?.currentSrc }));
  const thumbnail =
    (opening.id === image.id && opening.card) || resolveViewerThumbnail(image) || undefined;
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    src: string;
    state: OriginalState;
    size?: { width: number; height: number };
  } | null>(null);
  const original = loaded?.src === originalSrc ? loaded : null;
  // Read once per image: a picture decoded ahead is sharp in the first frame.
  const readyAhead = useMemo(() => isPictureDecoded(originalSrc), [originalSrc]);
  const state: OriginalState = original?.state ?? (readyAhead ? 'shown' : 'loading');
  const settled = useSettledImage(image.id);
  const failed = state === 'failed';

  const [reference, setReference] = useState<{ src: string; state: OriginalState } | null>(null);
  const referenceState = reference?.src === comparing ? reference?.state : undefined;
  const showsReference = Boolean(comparing) && referenceState === 'shown';

  const size =
    original?.size ??
    (image.width && image.height ? { width: image.width, height: image.height } : null);
  const panZoom = useImagePanZoomEngine<HTMLDivElement>(!failed, image.id, {
    size,
    inset: VIEWER_FIT_INSET,
  });
  const { contentRef } = panZoom;
  const flightRef = useRef<HTMLDivElement>(null);
  const imageIdRef = useRef(image.id);
  useLayoutEffect(() => {
    imageIdRef.current = image.id;
  }, [image.id]);

  useLayoutEffect(() => {
    // The dialog gets its place on the page after this effect and before the first paint.
    queueMicrotask(() => {
      if (flightRef.current && contentRef.current)
        flyFromCard(flightRef.current, contentRef.current, imageIdRef.current);
    });
  }, [contentRef]);
  useLayoutEffect(() => {
    if (closing && flightRef.current && contentRef.current)
      flyToCard(flightRef.current, contentRef.current, imageIdRef.current);
  }, [closing, contentRef]);

  useEffect(() => {
    if (state !== 'loading') onSettled(image.id);
  }, [state, image.id, onSettled]);

  // A fitted image gives the arrows back to navigation and Escape back to closing the viewer.
  const { onKeyDown: panZoomKeyDown, ...viewportProps } = panZoom.viewportProps;
  const noZoom = failed || !size;

  return (
    <div
      ref={panZoom.viewportRef}
      className="viewer-canvas"
      data-viewer-background={background}
      data-viewer-canvas
      role="group"
      tabIndex={0}
      aria-label={t('viewer.panZoom')}
      {...viewportProps}
      onKeyDown={(event) => {
        if (
          panZoom.isFitted &&
          (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Escape')
        )
          return;
        panZoomKeyDown(event);
      }}
      onDoubleClick={noZoom ? undefined : panZoom.toggleActualSize}
    >
      {controlsTarget &&
        createPortal(
          <>
            <div
              role="group"
              aria-label={t('viewer.background')}
              className="viewer-background-controls"
              {...stopPointer}
            >
              {(['dark', 'light', 'checkered'] as const).map((value) => (
                <Tooltip key={value} content={t(`viewer.background.${value}`)} position="top">
                  <Button
                    variant="ghost"
                    size="icon"
                    type="button"
                    aria-label={t(`viewer.background.${value}`)}
                    aria-pressed={background === value}
                    data-state-layer="none"
                    data-viewer-swatch={value}
                    onClick={() => setBackground(value)}
                  />
                </Tooltip>
              ))}
            </div>
            <div
              role="group"
              aria-label={t('viewer.zoomControls')}
              className="viewer-zoom-controls"
              {...stopPointer}
            >
              <Tooltip content={t('viewer.zoomOut')} position="top">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('viewer.zoomOut')}
                  disabled={noZoom}
                  onClick={panZoom.zoomOut}
                >
                  <Minus width={16} height={16} />
                </Button>
              </Tooltip>
              <ZoomLevel engine={panZoom} disabled={noZoom} />
              <Tooltip content={t('viewer.zoomIn')} position="top">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('viewer.zoomIn')}
                  disabled={noZoom}
                  onClick={panZoom.zoomIn}
                >
                  <Plus width={16} height={16} />
                </Button>
              </Tooltip>
              <Button
                variant="ghost"
                type="button"
                aria-label={t('viewer.fitImage')}
                data-tooltip={t('viewer.fitImage')}
                disabled={noZoom}
                onClick={panZoom.fit}
                className="viewer-zoom-level"
              >
                {t('viewer.fit')}
              </Button>
            </div>
          </>,
          controlsTarget,
        )}
      <div ref={flightRef} className="viewer-flight">
        <div
          ref={contentRef}
          className="viewer-picture"
          data-viewer-picture={state}
          data-comparing={showsReference || undefined}
          hidden={failed && !showsReference}
        >
          {thumbnail && state === 'loading' && (
            <img
              key={thumbnail}
              src={thumbnail}
              alt=""
              draggable={false}
              decoding="sync"
              data-viewer-thumbnail
              onLoad={({ currentTarget: small }) => {
                if (size || !small.naturalWidth) return;
                // Only for an image without saved dimensions: the shape until the original loads.
                setLoaded((current) =>
                  current?.src === originalSrc
                    ? current
                    : {
                        src: originalSrc,
                        state: 'loading',
                        size: { width: small.naturalWidth, height: small.naturalHeight },
                      },
                );
              }}
            />
          )}
          {(settled || readyAhead) && (
            <CancellableImage
              key={`${originalSrc}:${attempt}`}
              src={originalSrc}
              fetchPriority="high"
              data-viewer-original={state}
              onReady={(element) => {
                const natural = { width: element.naturalWidth, height: element.naturalHeight };
                setLoaded({
                  src: originalSrc,
                  state: 'shown',
                  // A vector image can have no size of its own.
                  size: natural.width && natural.height ? natural : (size ?? undefined),
                });
                if (natural.width) onOriginalSize(originalSrc, natural.width, natural.height);
              }}
              onError={() => setLoaded({ src: originalSrc, state: 'failed' })}
            />
          )}
          {comparing && (
            <CancellableImage
              key={comparing}
              src={comparing}
              className="viewer-reference"
              data-viewer-reference={referenceState ?? 'loading'}
              onReady={() => setReference({ src: comparing, state: 'shown' })}
              onError={() => setReference({ src: comparing, state: 'failed' })}
            />
          )}
        </div>
      </div>
      {state === 'loading' && (
        <span className="viewer-loading" role="status" aria-label={t('viewer.loadingOriginal')} />
      )}
      {comparing && referenceState === 'failed' ? (
        <div role="alert" className="viewer-error-card" {...stopPointer}>
          <PhotoOff width={22} height={22} aria-hidden="true" />
          <strong>{t('viewer.referenceUnavailable')}</strong>
        </div>
      ) : failed && !showsReference ? (
        <div role="alert" className="viewer-error-card" {...stopPointer}>
          <PhotoOff width={22} height={22} aria-hidden="true" />
          <strong>{t('viewer.originalUnavailable')}</strong>
          <span>{t('viewer.originalUnavailableHint')}</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              setLoaded(null);
              setAttempt((value) => value + 1);
            }}
          >
            <RefreshCw width={15} height={15} aria-hidden="true" />
            {t('viewer.retry')}
          </Button>
        </div>
      ) : null}
    </div>
  );
});
