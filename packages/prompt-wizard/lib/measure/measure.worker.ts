import { MEASURE_MAX_SIDE, measurePixels } from './pixels';

interface MeasureRequest {
  id: number;
  image: Blob;
}

// The web tsconfig has the DOM lib, not WebWorker: name the two worker calls this file uses.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<MeasureRequest>) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = async ({ data: { id, image } }) => {
  try {
    const bitmap = await createImageBitmap(image);
    const scale = Math.min(1, MEASURE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('No 2D canvas in this browser.');
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const { data } = context.getImageData(0, 0, width, height);
    scope.postMessage({ id, measured: measurePixels({ data, width, height }) });
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
