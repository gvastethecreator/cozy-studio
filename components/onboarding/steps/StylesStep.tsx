import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import type { StudioOnboardingController } from '../../../hooks/useStudioOnboarding';
import { useT } from '../../../lib/i18n';
import { getInstalledStylePackExtension } from '../../../lib/installedStylePackRegistry';
import { getInstalledPackPreview, previewImageUrl } from '../../../services/studio-api/extensions';
import { Note, StepFrame } from '../ui';

const TILE_COUNT = 8;
const TILE_KEYS = Array.from({ length: TILE_COUNT }, (_, index) => `tile-${index}`);

/** Card thumbnails of the first installed pack; empty tiles stay until they arrive. */
function usePreviewImages(packId: string | undefined) {
  const [images, setImages] = useState<string[]>([]);
  useEffect(() => {
    const extension = packId ? getInstalledStylePackExtension(packId) : undefined;
    if (!extension) return;
    let cancelled = false;
    getInstalledPackPreview(extension.id)
      .then(({ preview, imageBase }) => {
        if (cancelled) return;
        setImages(
          preview.samples
            .slice(0, TILE_COUNT)
            .map((sample) => previewImageUrl(imageBase, sample.image)),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [packId]);
  return images;
}

function Tiles({ images }: { images: string[] }) {
  return (
    <div className="ob-tiles" aria-hidden="true">
      {TILE_KEYS.map((key, index) => (
        <span key={key} style={{ animationDelay: `${index * 45}ms` }}>
          {images[index] ? <img src={images[index]} alt="" decoding="async" /> : null}
        </span>
      ))}
    </div>
  );
}

export function StylesStep({
  controller,
  onOpenSettings,
}: {
  controller: StudioOnboardingController;
  onOpenSettings: () => void;
}) {
  const { t } = useT();
  const { listing, install, installing, retry } = controller.styles;
  const isDone = controller.model.steps.styles.state === 'done';
  const failed = install?.state === 'failed' || install?.state === 'unavailable';
  const images = usePreviewImages(listing?.ids[0]);

  return (
    <StepFrame
      controller={controller}
      title={t('onboarding.styles.title')}
      lede={t('onboarding.styles.lede')}
      canSkip={!isDone}
      primary={{
        label: t('onboarding.continue'),
        onClick: () => controller.advance('done'),
        disabled: !isDone,
      }}
    >
      {isDone ? (
        <>
          <Note tone="ok" role="status">
            {t('onboarding.styles.ready', { count: listing?.styles ?? 0 })}
          </Note>
          <Tiles images={images} />
          <Button type="button" variant="outline" onClick={onOpenSettings}>
            {t('onboarding.styles.browse')}
          </Button>
        </>
      ) : installing ? (
        <>
          <p role="status">{t('onboarding.styles.installing')}</p>
          <div className="ob-meter ob-meter-busy" aria-hidden="true">
            <i />
          </div>
          <Tiles images={[]} />
        </>
      ) : failed ? (
        <>
          <Note tone="warn" role="alert">
            <p>{t('onboarding.styles.failed')}</p>
            <p>{t('onboarding.styles.failedNote')}</p>
          </Note>
          <div className="ob-actions">
            <Button type="button" onClick={() => void retry()}>
              {t('onboarding.styles.retry')}
            </Button>
            <Button type="button" variant="outline" onClick={onOpenSettings}>
              {t('onboarding.styles.get')}
            </Button>
          </div>
        </>
      ) : (
        <>
          <Note>{t('onboarding.styles.none')}</Note>
          <div className="ob-actions">
            <Button type="button" onClick={onOpenSettings}>
              {t('onboarding.styles.get')}
            </Button>
          </div>
        </>
      )}
    </StepFrame>
  );
}
