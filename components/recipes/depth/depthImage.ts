// Canvas helpers for the depth workflows (Parallax, Relight). Browser only.
import { DEPTH_MODEL } from '../../../packages/shared/src/depthModel';
import { depthModelFileUrl } from '../../../services/studio-api/depthModel';
import type { DepthWorkerRequest, DepthWorkerResponse } from './depthWorker';
import { normalizeDepth, resampleDepth, type DepthField } from './depthField';
import { t } from '../../../lib/i18n';

/** Longest side the workflow cuts and fills at. Larger sources are scaled down once. */
export const DEPTH_WORKING_MAX_SIDE = 2048;

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error(t('depth.error.canvas'));
  return { canvas, context };
}

export function loadHtmlImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(t('depth.error.load')));
    image.src = src;
  });
}

/** Draws `src` at the given size, or at its own size capped to the working size. */
export async function loadRgba(
  src: string,
  size?: { width: number; height: number },
): Promise<RgbaImage> {
  const image = await loadHtmlImage(src);
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  let width = size?.width ?? naturalWidth;
  let height = size?.height ?? naturalHeight;
  if (!size) {
    const scale = Math.min(1, DEPTH_WORKING_MAX_SIDE / Math.max(width, height));
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }
  const { context } = createCanvas(width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);
  return { width, height, data: context.getImageData(0, 0, width, height).data };
}

export function rgbaToCanvas(image: RgbaImage) {
  const { canvas, context } = createCanvas(image.width, image.height);
  context.putImageData(
    new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
    0,
    0,
  );
  return canvas;
}

export function rgbaToPngDataUrl(image: RgbaImage) {
  return rgbaToCanvas(image).toDataURL('image/png');
}

export function rgbaToPngBlob(image: RgbaImage) {
  return new Promise<Blob>((resolve, reject) =>
    rgbaToCanvas(image).toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error(t('depth.error.png')))),
      'image/png',
    ),
  );
}

function resizeRgba(image: RgbaImage, width: number, height: number): Uint8ClampedArray {
  const source = rgbaToCanvas(image);
  const { context } = createCanvas(width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

/** Grayscale preview of a depth field (white = near). */
export function depthToRgba(field: DepthField): RgbaImage {
  const data = new Uint8ClampedArray(field.values.length * 4);
  for (let pixel = 0; pixel < field.values.length; pixel += 1) {
    const value = Math.round(Math.min(1, Math.max(0, field.values[pixel])) * 255);
    data[pixel * 4] = value;
    data[pixel * 4 + 1] = value;
    data[pixel * 4 + 2] = value;
    data[pixel * 4 + 3] = 255;
  }
  return { width: field.width, height: field.height, data };
}

let worker: Worker | null = null;
let nextRequestId = 1;

function depthWorker() {
  worker ??= new Worker(new URL('./depthWorker.ts', import.meta.url), { type: 'module' });
  return worker;
}

/** Local depth for `image` at the image's size. Spends no provider usage. */
export async function estimateLocalDepth(image: RgbaImage) {
  const size = DEPTH_MODEL.inputSize;
  const rgba = resizeRgba(image, size, size);
  const id = nextRequestId++;
  const target = depthWorker();
  const response = await new Promise<DepthWorkerResponse>((resolve) => {
    const finish = (value: DepthWorkerResponse) => {
      target.removeEventListener('message', onMessage);
      target.removeEventListener('error', onError);
      resolve(value);
    };
    const onMessage = (event: MessageEvent<DepthWorkerResponse>) => {
      if (event.data.id === id) finish(event.data);
    };
    // A crash of the worker (the WASM runtime ran out of memory) would never answer: end it
    // and let the next picture start a new one.
    const onError = (event: ErrorEvent) => {
      target.terminate();
      if (worker === target) worker = null;
      finish({ id, ok: false, error: event.message || 'The depth worker stopped.' });
    };
    target.addEventListener('message', onMessage);
    target.addEventListener('error', onError);
    const message: DepthWorkerRequest = {
      id,
      modelUrl: depthModelFileUrl(),
      width: size,
      height: size,
      rgba,
    };
    target.postMessage(message, [rgba.buffer]);
  });
  if (!response.ok) {
    throw new Error(
      response.status
        ? t('depth.error.model', { status: String(response.status) })
        : response.error,
    );
  }
  const field: DepthField = {
    width: response.size,
    height: response.size,
    values: normalizeDepth(response.values),
  };
  return {
    field: {
      width: image.width,
      height: image.height,
      values: resampleDepth(field, image.width, image.height),
    },
    backend: response.backend,
    ms: response.ms,
  };
}
