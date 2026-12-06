import { logger } from '../lib/logger';
import { t } from '../../../lib/i18n';

import { AspectRatio, UploadedMedia } from '../types';

const ASPECT_RATIO_LIST: { label: AspectRatio; value: number }[] = [
  { label: '1:1', value: 1 / 1 },
  { label: '4:3', value: 4 / 3 },
  { label: '3:4', value: 3 / 4 },
  { label: '16:9', value: 16 / 9 },
  { label: '9:16', value: 9 / 16 },
  { label: '21:9', value: 21 / 9 },
  { label: '3:2', value: 3 / 2 },
  { label: '2:3', value: 2 / 3 },
  { label: '5:4', value: 5 / 4 },
  { label: '4:5', value: 4 / 5 },
];

/**
 * Encuentra el AspectRatio estándar más cercano basado en ancho y alto.
 */
export const findClosestAspectRatio = (width: number, height: number): AspectRatio => {
  const ratio = width / height;
  let closest = ASPECT_RATIO_LIST[0];
  let minDiff = Math.abs(ratio - closest.value);

  for (let i = 1; i < ASPECT_RATIO_LIST.length; i++) {
    const diff = Math.abs(ratio - ASPECT_RATIO_LIST[i].value);
    if (diff < minDiff) {
      minDiff = diff;
      closest = ASPECT_RATIO_LIST[i];
    }
  }

  return closest.label;
};

export async function ensureBase64Data(media: UploadedMedia): Promise<string> {
  if (media.data && media.data.length > 0) return media.data;
  if (media.previewUrl && media.previewUrl.startsWith('data:')) {
    return media.previewUrl.split(',')[1];
  }
  if (!media.previewUrl) throw new Error(t('promptWizard.shell.media.noData'));
  try {
    const response = await fetch(media.previewUrl);
    if (!response.ok)
      throw new Error(t('promptWizard.shell.media.fetchFailed', { status: response.status }));
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        resolve(result.split(',')[1]);
      };
      reader.onerror = () => reject(new Error(t('promptWizard.shell.media.readFailed')));
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    logger.error('[Utils] Error capturando base64 de recurso remoto:', error);
    throw new Error(t('promptWizard.shell.media.remoteFailed'));
  }
}
