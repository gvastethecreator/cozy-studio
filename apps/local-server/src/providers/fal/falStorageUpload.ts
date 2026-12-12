import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { createFalClient } from '@fal-ai/client';
import { Effect } from 'effect';
import { providerOperation, providerPromise } from '../providerEffect';
import type { ExternalProviderFetch } from '../externalProviderResults';
import { providerInputUpload } from '../providerInputUploads';
import type { FalAssetUploadLocalFile } from './falAssetInputs';

type ReadLocalFile = (path: string) => Uint8Array;
type UploadBlob = (file: Blob) => Promise<string>;

export interface FalLocalAssetUploaderDependencies {
  apiKey: string;
  apiBase: string;
  fetch?: ExternalProviderFetch;
  readFile?: ReadLocalFile;
  upload?: UploadBlob;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function inferMimeType(filePath: string) {
  return MIME_BY_EXTENSION[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function asArrayBuffer(bytes: Uint8Array) {
  const arrayBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(arrayBuffer).set(bytes);
  return arrayBuffer;
}

function reusableFalUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'fal.media' || url.hostname.endsWith('.fal.media')) &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      value.length <= 2048
    );
  } catch {
    return false;
  }
}

export function createFalLocalAssetUploader({
  apiKey,
  apiBase,
  fetch: fetchFn = globalThis.fetch,
  readFile = readFileSync,
  upload,
}: FalLocalAssetUploaderDependencies): FalAssetUploadLocalFile {
  return function uploadLocalFalAsset(asset) {
    return providerOperation(
      Effect.gen(function* () {
        if (!asset.localPath) {
          throw new Error(`fal.ai asset "${asset.name}" does not have a local path to upload.`);
        }
        const bytes = readFile(asset.localPath);
        const mimeType = inferMimeType(asset.localPath);
        const slot = providerInputUpload({
          providerId: 'fal',
          endpoint: apiBase,
          credentials: [apiKey],
          mimeType,
          bytes,
        });
        const name = asset.name || basename(asset.localPath);
        return yield* slot.lock.withPermits(1)(
          providerPromise(async (signal) => {
            // The SDK returns a URL without an expiry. Check the public file without credentials,
            // even within the one-hour local reuse window. Never follow redirects from storage.
            const cached = slot.cached;
            if (cached && cached.expiresAt > Date.now()) {
              const response = await fetchFn(cached.ref, {
                method: 'HEAD',
                redirect: 'error',
                signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
              }).catch(() => null);
              signal.throwIfAborted();
              if (response?.status === 200) return cached.ref;
            }
            delete slot.cached;
            const file = new File([asArrayBuffer(bytes)], name, { type: mimeType });
            const ref = await (
              upload ? upload(file) : createFalClient({ credentials: apiKey }).storage.upload(file)
            ).catch(() => {
              // SDK errors can include a signed upload session URL.
              throw new Error('fal.ai storage upload failed.');
            });
            if (reusableFalUrl(ref)) slot.cached = { ref, expiresAt: Date.now() + 60 * 60 * 1000 };
            return ref;
          }),
        );
      }),
    );
  };
}
