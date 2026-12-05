import type { MeasuredImage } from '../../types/session';

// Pure pixel math lives in ./pixels (the worker imports it; this file only starts the worker).
export {
  HISTOGRAM_BANDS,
  HISTOGRAM_BINS,
  MAX_MEASURED_COLORS,
  MEASURE_MAX_SIDE,
  histogramBands,
  measurePixels,
} from './pixels';

interface WorkerReply {
  id: number;
  measured?: MeasuredImage;
  error?: string;
}

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<
  number,
  { resolve: (value: MeasuredImage) => void; reject: (error: Error) => void }
>();

function failAll(message: string) {
  for (const request of pending.values()) request.reject(new Error(message));
  pending.clear();
}

function measureWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./measure.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if (data.measured) request.resolve(data.measured);
    else request.reject(new Error(data.error ?? 'No se pudo medir la imagen.'));
  };
  worker.onerror = () => {
    failAll('No se pudo medir la imagen.');
    worker?.terminate();
    worker = null;
  };
  return worker;
}

/**
 * Measures a same-origin image (an upload or a Cozy catalog image) off the main thread: the
 * worker downscales it to 256 px with a canvas and runs `measurePixels` once.
 */
export function measureImage(image: Blob): Promise<MeasuredImage> {
  const id = (nextId += 1);
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    measureWorker().postMessage({ id, image });
  });
}
