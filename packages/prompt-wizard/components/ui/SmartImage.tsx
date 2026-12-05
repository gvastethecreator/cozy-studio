import React, { forwardRef } from 'react';
import { t } from '../../../../lib/i18n';
import { IconPhoto, IconAlert } from '../Icons';

interface SmartImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  containerClassName?: string;
  preview?: string; // Optional low-res preview
}

/** Image with a placeholder while it loads and a notice when it cannot load. */
export const SmartImage = forwardRef<HTMLImageElement, SmartImageProps>(
  (
    { className = '', containerClassName = '', src, alt, preview, onLoad, onError, ...props },
    ref,
  ) => {
    // Keyed by src, so a new source starts unloaded without an extra effect.
    const [loadedSrc, setLoadedSrc] = React.useState<string>();
    const [failedSrc, setFailedSrc] = React.useState<string>();
    const isLoaded = Boolean(src) && loadedSrc === src;
    const hasError = Boolean(src) && failedSrc === src;

    const handleImageError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
      setFailedSrc(src);
      if (onError) onError(e);
    };

    const handleLoad = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
      setLoadedSrc(src);
      setFailedSrc(undefined);
      if (onLoad) onLoad(e);
    };

    return (
      <div className={`relative w-full h-full overflow-hidden ${containerClassName}`}>
        {!isLoaded && !hasError && (
          <div className="absolute inset-0 bg-zinc-900 z-10 flex flex-col items-center justify-center gap-2 animate-pulse">
            {preview ? (
              <img src={preview} className="w-full h-full object-cover blur-md opacity-30" alt="" />
            ) : (
              <IconPhoto className="w-6 h-6 text-zinc-800 opacity-20" />
            )}
          </div>
        )}

        {hasError && (
          <div className="absolute inset-0 bg-zinc-950 z-10 flex flex-col items-center justify-center border border-white/5 p-4 text-center">
            <IconAlert className="w-6 h-6 text-zinc-800 mb-2" />
            <span className="text-[8px] font-mono text-zinc-700 uppercase">
              {t('promptWizard.analysis.upload.noImage')}
            </span>
          </div>
        )}

        {src && (
          <img
            ref={ref}
            src={src}
            alt={alt}
            className={`${className} transition-opacity duration-500 ${isLoaded && !hasError ? 'opacity-100' : 'opacity-0'}`}
            onLoad={handleLoad}
            onError={handleImageError}
            crossOrigin="anonymous"
            loading="lazy"
            {...props}
          />
        )}
      </div>
    );
  },
);

SmartImage.displayName = 'SmartImage';
