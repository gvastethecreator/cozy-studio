import { t } from '../../../lib/i18n';
import { MediaType, type UploadedMedia } from '../types';
import { findClosestAspectRatio } from './imageUtils';

/** The 2560 px client-side limit (AGENTS.md), for `MediaUploader` and the Library intake. */
const MAX_DIMENSION = 2560;

/**
 * Reads an image file into session media, resized client-side to 2560 px on its longest edge.
 * data and previewUrl live only in memory: the image enters Cozy's catalog once when the session
 * saves, and the session keeps the catalog id.
 */
export async function mediaFromFile(file: Blob, name: string): Promise<UploadedMedia> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.floor(bitmap.width * scale));
    const height = Math.max(1, Math.floor(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(t('promptWizard.analysis.upload.canvas'));
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    const previewUrl = canvas.toDataURL('image/jpeg', 0.9);
    return {
      name,
      data: previewUrl.split(',')[1],
      mimeType: 'image/jpeg',
      type: MediaType.IMAGE,
      previewUrl,
      width,
      height,
      aspectRatio: findClosestAspectRatio(bitmap.width, bitmap.height),
    };
  } finally {
    bitmap.close();
  }
}
