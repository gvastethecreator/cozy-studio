import { useState } from 'react';
import { t } from '../../../lib/i18n';

/**
 * The session image, read by its catalog id. When the image is no longer in the Library the
 * route answers 404 and this shows `imageMissing`; the report and the pieces stay as they are.
 */
export function SessionImage({
  src,
  className,
  alt,
}: {
  src: string | undefined;
  className: string;
  alt: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) {
    return (
      <p role="status" className="px-6 py-10 text-center text-sm text-app-muted">
        {t('promptWizard.generate.imageMissing')}
      </p>
    );
  }
  return <img src={src} className={className} alt={alt} onError={() => setFailedSrc(src)} />;
}
