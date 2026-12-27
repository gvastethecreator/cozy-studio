import { liveEditSource } from '../../packages/shared/src/generationContracts';
import type { Attachment } from '../../types';
import { getCatalogImageDetail } from './catalog';
import { toStudioAssetUrl } from './assetUrls';

// This host-only link is never serialized with the attachment.
export const jobGuide = Symbol('reviewed guide');
export type WorkflowSource = Attachment & { [jobGuide]?: string };

// Match the extension image processor. Enforce the byte budget even on chunked responses.
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_PIXELS = 16 * 1024 * 1024;
const MAX_EDGE = 8192;

function checkSize(width: number, height: number) {
  if (width > MAX_EDGE || height > MAX_EDGE || width * height > MAX_PIXELS) throw new RangeError();
}

async function selectedBlob(
  source: WorkflowSource,
  workspaceId: string,
  signal: AbortSignal,
  expectedJobId?: string,
) {
  let url = source.dataUrl || source.sourceUrl || '';
  if (source.catalogImageId) {
    const image = await getCatalogImageDetail(source.catalogImageId);
    signal.throwIfAborted();
    if (
      image.id !== source.catalogImageId ||
      !liveEditSource(image, workspaceId) ||
      (expectedJobId !== undefined && image.jobId !== expectedJobId) ||
      !image.publicUrl.startsWith('/library/') ||
      (image.fileSizeBytes ?? 0) > MAX_BYTES
    )
      throw new Error();
    checkSize(image.width ?? 0, image.height ?? 0);
    url = toStudioAssetUrl(source[jobGuide] ?? image.publicUrl);
  } else if (
    !url.startsWith(`blob:${location.origin}/`) &&
    (!/^data:image\/(png|jpeg|webp);base64,/i.test(url) ||
      url.length > 4 * Math.ceil(MAX_BYTES / 3) + 32)
  ) {
    throw new Error();
  }
  const response = await fetch(url, { signal, redirect: 'error', cache: 'no-store' });
  const type = response.headers.get('content-type')?.split(';')[0] ?? '';
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get('content-length')) > MAX_BYTES ||
    !/^image\/(png|jpeg|webp)$/i.test(type)
  ) {
    await response.body?.cancel();
    throw new Error();
  }
  let size = 0;
  const limited = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > MAX_BYTES) throw new RangeError();
        controller.enqueue(chunk);
      },
    }),
    { signal },
  );
  return new Response(limited, { headers: { 'content-type': type } }).blob();
}

/** The caller supplies a host attachment, never a path, URL or id from the view. */
export async function readWorkflowSource(
  source: Attachment,
  workspaceId: string,
  maxEdge: number,
  signal: AbortSignal,
  expectedJobId?: string,
) {
  signal.throwIfAborted();
  checkSize(source.width ?? 0, source.height ?? 0);
  const blob = await selectedBlob(source, workspaceId, signal, expectedJobId);
  signal.throwIfAborted();
  const image = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  try {
    signal.throwIfAborted();
    checkSize(image.width, image.height);
    const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error();
    context.drawImage(image, 0, 0, width, height);
    return { width, height, rgba: context.getImageData(0, 0, width, height).data };
  } finally {
    image.close();
  }
}
