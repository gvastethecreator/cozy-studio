import React, { useRef, useState } from 'react';
import { IconUpload, IconPhoto, IconLoader } from './Icons';
import { MediaType, UploadedMedia, AspectRatio } from '../types';
import { findClosestAspectRatio } from '../utils/imageUtils';
import { SmartImage } from './ui/SmartImage';
import { useT } from '../../../lib/i18n';

interface MediaUploaderProps {
  onUpload: (media: UploadedMedia) => void;
  currentMedia: UploadedMedia | null;
  variant?: 'standard' | 'compact' | 'mini' | 'fill';
  showPreview?: boolean;
}

export const MediaUploader: React.FC<MediaUploaderProps> = ({
  onUpload,
  currentMedia,
  variant = 'standard',
  showPreview = true,
}) => {
  const { t } = useT();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const processFile = async (file: File) => {
    if (!file) return;
    setError(null);
    setIsProcessing(true);

    try {
      if (file.type.startsWith('video/')) {
        throw new Error(t('promptWizard.analysis.upload.video'));
      }
      const fileName = file.name;

      let resultData: string;
      let previewUrl: string;
      let detectedAspectRatio: AspectRatio = '1:1';

      {
        let bitmap: ImageBitmap | undefined;
        try {
          bitmap = await createImageBitmap(file);
          detectedAspectRatio = findClosestAspectRatio(bitmap.width, bitmap.height);

          const maxDim = 2560;
          let width = bitmap.width;
          let height = bitmap.height;
          if (width > maxDim || height > maxDim) {
            const scale = maxDim / Math.max(width, height);
            width = Math.floor(width * scale);
            height = Math.floor(height * scale);
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');

          if (!ctx) throw new Error(t('promptWizard.analysis.upload.canvas'));

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(bitmap, 0, 0, width, height);

          const fullDataUrl = canvas.toDataURL('image/jpeg', 0.9);
          resultData = fullDataUrl.split(',')[1];
          previewUrl = fullDataUrl;
        } finally {
          if (bitmap) bitmap.close();
        }
      }

      onUpload({
        name: fileName,
        data: resultData,
        mimeType: 'image/jpeg',
        type: MediaType.IMAGE,
        previewUrl,
        aspectRatio: detectedAspectRatio,
      });
    } catch (err: any) {
      setError(
        err.message || (typeof err === 'string' ? err : t('promptWizard.analysis.upload.failed')),
      );
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) void processFile(e.target.files[0]);
  };

  if (variant === 'mini') {
    return (
      <div className="relative">
        <button
          onClick={() => !isProcessing && fileInputRef.current?.click()}
          type="button"
          disabled={isProcessing}
          className="studio-ghost-control"
          aria-label={t('promptWizard.analysis.upload.attach')}
          title={t('promptWizard.analysis.upload.attach')}
        >
          {isProcessing ? (
            <IconLoader className="w-5 h-5 text-app-accent" />
          ) : (
            <IconPhoto className="w-5 h-5" />
          )}
        </button>
        <input
          type="file"
          ref={fileInputRef}
          className="hidden"
          accept="image/*"
          onChange={handleFileChange}
        />
      </div>
    );
  }

  const isFill = variant === 'fill';

  return (
    <div className={`w-full ${isFill ? 'h-full flex flex-col' : ''}`}>
      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        accept="image/*"
        onChange={handleFileChange}
      />
      <button
        type="button"
        disabled={isProcessing}
        aria-label={
          showPreview && currentMedia ? t('promptWizard.analysis.upload.change') : undefined
        }
        className={`studio-list-row wizard-uploader group relative w-full ${isFill ? 'flex-1' : ''}`}
        data-dragging={isDragging || undefined}
        data-variant={variant}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          if (event.dataTransfer.files[0]) void processFile(event.dataTransfer.files[0]);
        }}
        onClick={() => fileInputRef.current?.click()}
      >
        {isProcessing && (
          <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm">
            <IconLoader className="w-10 h-10 text-app-accent mb-3" />
            <span className="text-xs font-black uppercase tracking-[0.2em] text-app-accent animate-pulse">
              {t('promptWizard.analysis.upload.processing')}
            </span>
          </div>
        )}

        {showPreview && currentMedia ? (
          <div className={`relative flex size-full items-center justify-center`}>
            <SmartImage
              src={currentMedia.previewUrl}
              className={`block size-full object-contain`}
              alt={t('promptWizard.analysis.upload.preview')}
            />
          </div>
        ) : (
          <span className="grid justify-items-center gap-2 py-6">
            <span className="wizard-action-icon">
              <IconUpload className="size-4" />
            </span>
            <strong className="font-semibold">
              {isDragging
                ? t('promptWizard.analysis.upload.drop')
                : t('promptWizard.analysis.upload.pick')}
            </strong>
            <span className="text-app-muted">{t('promptWizard.analysis.upload.limit')}</span>
          </span>
        )}
      </button>
      {error && (
        <div className="mt-3 p-3 bg-app-danger/20 border border-app-danger/30 rounded-xl flex items-center gap-3 animate-fade-in-up">
          <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse"></div>
          <p className="text-xs text-app-danger font-mono leading-tight uppercase tracking-tight">
            {error}
          </p>
        </div>
      )}
    </div>
  );
};
