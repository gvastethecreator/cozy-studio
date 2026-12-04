import React, { forwardRef } from 'react';
import { IconPhoto, IconLoader, IconAlert } from '../Icons';
import { assetRefreshQueue } from '../../services/assetRefreshQueue';

interface SmartImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  containerClassName?: string;
  preview?: string; // Optional low-res preview
}

// Helper to check if a signed URL is expired or about to expire
const isUrlExpired = (url: string): boolean => {
  if (!url) return false;
  try {
    const u = new URL(url);
    // Signed URL params on stored asset hosts, including older cloud storage URLs.
    const expires = u.searchParams.get('Expires') || u.searchParams.get('expires');
    if (expires) {
      const expTime = parseInt(expires, 10) * 1000; // usually seconds
      // Buffer: Consider expired if it expires in the next 10 minutes (600s)
      // or has already passed. This prevents race conditions during render.
      return Date.now() > expTime - 600000;
    }
    return false;
  } catch {
    return false;
  }
};

export const SmartImage = forwardRef<HTMLImageElement, SmartImageProps>(
  (
    { className = '', containerClassName = '', src, alt, preview, onLoad, onError, ...props },
    ref,
  ) => {
    // 1. LAZY STATE INITIALIZATION
    const [internalSrc, setInternalSrc] = React.useState<string | undefined>(() => {
      if (src && isUrlExpired(src)) return undefined; // Don't render stale URL
      return src;
    });

    const [isRetrying, setIsRetrying] = React.useState(() => (src ? isUrlExpired(src) : false));
    const [isLoaded, setIsLoaded] = React.useState(false);
    const [hasError, setHasError] = React.useState(false);

    const prevSrcRef = React.useRef(src);
    // CIRCUIT BREAKER: Track failed URLs to prevent infinite loops
    const failedUrlsRef = React.useRef<Set<string>>(new Set());

    // Helper: Parse cloud URLs to extract filename for the queue
    const parseCloudUrl = React.useCallback(
      (url: string): { folder: string; filename: string } | null => {
        if (!url) return null;
        try {
          const urlObj = new URL(url);
          const path = decodeURIComponent(urlObj.pathname);
          const knownFolders = [
            'media/originals',
            'media/generated',
            'media/history',
            'media/extracted',
            'trash',
          ];

          for (const folder of knownFolders) {
            const folderIndex = path.indexOf(folder + '/');
            if (folderIndex !== -1) {
              const filename = path.substring(folderIndex + folder.length + 1);
              if (filename && !filename.includes('..')) {
                return { folder, filename };
              }
            }
          }
          return null;
        } catch {
          return null;
        }
      },
      [],
    );

    // Function to trigger the refresh queue
    const triggerRefresh = React.useCallback(
      (urlToRefresh: string) => {
        if (failedUrlsRef.current.has(urlToRefresh)) {
          setHasError(true);
          setIsRetrying(false);
          return;
        }

        const assetInfo = parseCloudUrl(urlToRefresh);
        const isCloudAsset =
          urlToRefresh.includes('monster-cloud') || urlToRefresh.includes('storage.googleapis.com');

        if (assetInfo && isCloudAsset) {
          if (assetRefreshQueue.isPermanentlyFailed(assetInfo.filename)) {
            setHasError(true);
            setIsRetrying(false);
            return;
          }

          assetRefreshQueue
            .enqueue(urlToRefresh, assetInfo.filename, assetInfo.folder)
            .catch(() => {
              failedUrlsRef.current.add(urlToRefresh);
              setHasError(true);
              setIsRetrying(false);
            });
        } else {
          // Can't refresh non-cloud assets
          setHasError(true);
          setIsRetrying(false);
        }
      },
      [parseCloudUrl],
    );

    // Effect: Mount & Prop Change Logic
    React.useEffect(() => {
      // Case A: Initial mount with expired URL
      if (src && isUrlExpired(src) && !failedUrlsRef.current.has(src)) {
        triggerRefresh(src);
      }

      // Case B: Prop update
      if (src !== prevSrcRef.current) {
        prevSrcRef.current = src;
        const expired = src ? isUrlExpired(src) : false;

        if (expired && src) {
          setInternalSrc(undefined);
          setIsRetrying(true);
          setHasError(false);
          triggerRefresh(src);
        } else {
          setInternalSrc(src);
          setIsRetrying(false);
          setHasError(false);
          setIsLoaded(false);
        }
      }
    }, [src, triggerRefresh]);

    // Listener: Handle Batch Updates from the Queue
    React.useEffect(() => {
      const handleBatchUpdate = (e: any) => {
        const updates = e.detail?.updates;
        // Check against our PROP src (the one that failed)
        if (updates && prevSrcRef.current && updates[prevSrcRef.current]) {
          const newUrl = updates[prevSrcRef.current];

          if (newUrl === internalSrc) return;

          setInternalSrc(newUrl);
          setIsRetrying(false);
          setHasError(false);
          // Clear from failed set if it recovered
          if (prevSrcRef.current) failedUrlsRef.current.delete(prevSrcRef.current);
        }
      };

      window.addEventListener('vpa-assets-batch-updated', handleBatchUpdate);
      return () => window.removeEventListener('vpa-assets-batch-updated', handleBatchUpdate);
    }, [internalSrc]);

    // Fallback: Standard onerror if pre-check missed something
    const handleImageError = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
      if (onError) onError(e);

      if (!prevSrcRef.current || failedUrlsRef.current.has(prevSrcRef.current) || hasError) {
        return;
      }

      setIsRetrying(true);
      triggerRefresh(prevSrcRef.current);
    };

    const handleLoad = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
      setIsLoaded(true);
      setIsRetrying(false);
      setHasError(false);
      if (onLoad) onLoad(e);
    };

    return (
      <div className={`relative w-full h-full overflow-hidden ${containerClassName}`}>
        {!isLoaded && !hasError && (
          <div className="absolute inset-0 bg-zinc-900 z-10 flex flex-col items-center justify-center gap-2 animate-pulse">
            {isRetrying ? (
              <>
                <IconLoader className="w-5 h-5 text-brand-500 animate-spin" />
                <span className="text-[8px] font-mono uppercase text-zinc-500 tracking-widest">
                  Restaurando...
                </span>
              </>
            ) : preview ? (
              <img src={preview} className="w-full h-full object-cover blur-md opacity-30" alt="" />
            ) : (
              <IconPhoto className="w-6 h-6 text-zinc-800 opacity-20" />
            )}
          </div>
        )}

        {hasError && (
          <div className="absolute inset-0 bg-zinc-950 z-10 flex flex-col items-center justify-center border border-white/5 p-4 text-center">
            <IconAlert className="w-6 h-6 text-zinc-800 mb-2" />
            <span className="text-[8px] font-mono text-zinc-700 uppercase">Enlace Caducado</span>
          </div>
        )}

        {internalSrc && (
          <img
            ref={ref}
            src={internalSrc}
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
