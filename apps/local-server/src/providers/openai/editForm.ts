import { extname } from 'node:path';
import type { ProviderAssetInputRef } from '../externalProviderInputs';
import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';

export function localImage(
  asset: ProviderAssetInputRef,
  readFile: (path: string) => Uint8Array,
  allowGif = false,
) {
  const path = asset.localPath;
  const ext = path && extname(path).toLowerCase().slice(1);
  if (
    !path ||
    !ext ||
    (!['png', 'jpeg', 'jpg', 'webp'].includes(ext) && !(allowGif && ext === 'gif'))
  )
    throw withServerText(
      new Error('Use a local PNG, JPEG or WebP image.'),
      serverText('job.editFile'),
    );
  return { bytes: readFile(path), type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext), ext };
}

export async function editForm(
  assets: ProviderAssetInputRef[],
  fields: Record<string, string | number | boolean>,
  max: number,
  readFile: (path: string) => Uint8Array,
  allowGif = false,
) {
  const images = assets
    .filter((a) => a.role !== 'mask')
    .sort(
      (a, b) =>
        Number(['input', 'external_output'].includes(b.role)) -
        Number(['input', 'external_output'].includes(a.role)),
    );
  const masks = assets.filter((a) => a.role === 'mask');
  if (!images.length || images.length > max || masks.length > 1)
    throw withServerText(
      new Error(`Use 1 to ${max} images and at most one mask.`),
      serverText('job.editCount', { max }),
    );
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
  for (const [index, asset] of images.entries()) {
    const { bytes, type, ext } = localImage(asset, readFile, allowGif);
    form.append('image[]', new File([new Uint8Array(bytes)], `image-${index}.${ext}`, { type }));
    if (!index && masks[0]) {
      const { authoringSharp } = await import('../../sharpAuthoringAdapter');
      const base = await authoringSharp(Buffer.from(bytes)).metadata();
      const mask = authoringSharp(Buffer.from(localImage(masks[0], readFile).bytes));
      const meta = await mask.metadata();
      const { width, height } = base.autoOrient;
      // Studio paints editable areas white. The Images API edits transparent pixels.
      if (meta.format !== 'png' || meta.width !== width || meta.height !== height)
        throw withServerText(
          new Error('Use a PNG mask matching the first image.'),
          serverText('job.editMask'),
        );
      const alpha = await mask.removeAlpha().greyscale().negate().raw().toBuffer();
      if (!alpha.includes(0))
        throw withServerText(
          new Error('Paint the editable area white.'),
          serverText('job.editMask'),
        );
      const png = await authoringSharp({
        create: { width, height, channels: 3, background: 'black' },
      })
        .joinChannel(alpha, { raw: { width, height, channels: 1 } })
        .png()
        .toBuffer();
      form.append('mask', new File([new Uint8Array(png)], 'mask.png', { type: 'image/png' }));
    }
  }
  return form;
}
