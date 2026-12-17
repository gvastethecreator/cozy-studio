/// <reference lib="webworker" />
// Runs the local depth model off the main thread: WebGPU when the browser has it, WASM otherwise.
// The model file comes from Studio's own server after the user downloaded it on purpose.
import * as ort from 'onnxruntime-web/webgpu';
// A relative path, because the package does not export its WASM files.
import wasmUrl from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url';
import { DEPTH_MODEL } from '../../../packages/shared/src/depthModel';

export type DepthWorkerRequest = {
  id: number;
  modelUrl: string;
  width: number;
  height: number;
  /** RGBA pixels already resized to the model's square input. */
  rgba: Uint8ClampedArray;
};

export type DepthWorkerResponse =
  | {
      id: number;
      ok: true;
      values: Float32Array;
      size: number;
      backend: 'webgpu' | 'wasm';
      ms: number;
    }
  /** `status` marks the failure a person can fix: the main thread words it. */
  | { id: number; ok: false; error: string; status?: number };

class ModelUnavailable extends Error {
  constructor(readonly status: number) {
    super(`The depth model is not available (${status}).`);
  }
}

let session: Promise<{ session: ort.InferenceSession; backend: 'webgpu' | 'wasm' }> | null = null;

async function createSession(modelUrl: string) {
  ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };
  ort.env.wasm.numThreads = self.crossOriginIsolated
    ? Math.min(4, navigator.hardwareConcurrency || 1)
    : 1;
  const response = await fetch(modelUrl, { cache: 'no-store' });
  if (!response.ok) throw new ModelUnavailable(response.status);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (gpu && (await gpu.requestAdapter().catch(() => null))) {
    try {
      return {
        session: await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'] }),
        backend: 'webgpu' as const,
      };
    } catch {
      // Some adapters fail on this graph; WASM is slower but always works.
    }
  }
  return {
    session: await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] }),
    backend: 'wasm' as const,
  };
}

function toInputTensor(rgba: Uint8ClampedArray, size: number) {
  const { mean, std } = DEPTH_MODEL;
  const plane = size * size;
  const data = new Float32Array(3 * plane);
  for (let pixel = 0; pixel < plane; pixel += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      data[channel * plane + pixel] =
        (rgba[pixel * 4 + channel] / 255 - mean[channel]) / std[channel];
    }
  }
  return new ort.Tensor('float32', data, [1, 3, size, size]);
}

async function estimate({ id, modelUrl, rgba, width, height }: DepthWorkerRequest) {
  try {
    const size = DEPTH_MODEL.inputSize;
    if (width !== size || height !== size) throw new Error('Depth input has the wrong size.');
    session ??= createSession(modelUrl);
    const ready = await session;
    const started = performance.now();
    const outputs = await ready.session.run({
      [DEPTH_MODEL.inputName]: toInputTensor(rgba, size),
    });
    const output = outputs[DEPTH_MODEL.outputName];
    const values = new Float32Array((await output.getData()) as Float32Array);
    const response: DepthWorkerResponse = {
      id,
      ok: true,
      values,
      size,
      backend: ready.backend,
      ms: Math.round(performance.now() - started),
    };
    (self as unknown as Worker).postMessage(response, [values.buffer]);
  } catch (error) {
    // A failed load or run can leave the session unusable: release it, the next picture builds a new one.
    const failed = session;
    session = null;
    void failed?.then((value) => value.session.release()).catch(() => undefined);
    const response: DepthWorkerResponse = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      status: error instanceof ModelUnavailable ? error.status : undefined,
    };
    (self as unknown as Worker).postMessage(response);
  }
}

// One session runs one picture at a time: a second run that overlaps the first never ends.
let queue = Promise.resolve();
self.onmessage = (event: MessageEvent<DepthWorkerRequest>) => {
  queue = queue.then(() => estimate(event.data));
};
