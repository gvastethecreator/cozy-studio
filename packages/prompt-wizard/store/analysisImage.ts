import type { UploadedMedia } from '../types';
import { logger } from '../lib/logger';

/** The longest edge of the copy an agent receives. The stored image keeps its own size. */
export const ANALYSIS_IMAGE_MAX_EDGE = 1568;
const ANALYSIS_IMAGE_QUALITY = 0.85;

export interface AnalysisImageCopy {
  media: UploadedMedia;
  /** Bytes of the original and of what is sent, for the progress log. */
  originalBytes: number;
  sentBytes: number;
  width: number;
  height: number;
  resized: boolean;
}

const base64Bytes = (base64: string) =>
  Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

/**
 * The image an automatic analysis sends: at most 1568 px on the long edge, WebP q85. Only the
 * copy is smaller; the session keeps the stored image. The source is decoded from its data URL
 * with `fetch`, which avoids a manual base64 loop. Manual exchange never calls this: its package
 * carries the stored image. Any failure returns the original, so analysis is never blocked.
 */
export async function createAnalysisImageCopy(media: UploadedMedia): Promise<AnalysisImageCopy> {
  const original = media.data || media.previewUrl.split(',')[1] || '';
  const originalBytes = base64Bytes(original);
  const unchanged = (width = 0, height = 0): AnalysisImageCopy => ({
    media,
    originalBytes,
    sentBytes: originalBytes,
    width,
    height,
    resized: false,
  });
  // An animated GIF would lose its frames, and a missing image has nothing to shrink.
  if (!original || media.mimeType === 'image/gif') return unchanged();
  try {
    const response = await fetch(`data:${media.mimeType};base64,${original}`);
    const bitmap = await createImageBitmap(await response.blob());
    const scale = Math.min(1, ANALYSIS_IMAGE_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const { width: sourceWidth, height: sourceHeight } = bitmap;
    if (scale === 1) {
      bitmap.close();
      return unchanged(sourceWidth, sourceHeight);
    }
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
      bitmap.close();
      return unchanged(sourceWidth, sourceHeight);
    }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', ANALYSIS_IMAGE_QUALITY),
    );
    // A browser without WebP encoding answers PNG: that would be larger, so keep the original.
    if (!blob || blob.type !== 'image/webp' || blob.size >= originalBytes)
      return unchanged(width, height);
    const data = await blobToBase64(blob);
    return {
      media: { ...media, data, mimeType: 'image/webp', previewUrl: media.previewUrl },
      originalBytes,
      sentBytes: blob.size,
      width,
      height,
      resized: true,
    };
  } catch (error) {
    logger.warn('[PromptWizard] Analysis image copy failed; sending the stored image.', error);
    return unchanged();
  }
}
