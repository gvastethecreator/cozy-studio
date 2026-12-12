import { createHmac, randomBytes } from 'node:crypto';
import { Semaphore } from 'effect';

// Executors are created per job. Share only opaque keys and verified remote references in this
// process. Rotating credentials or restarting Studio makes previous entries unreachable.
const processKey = randomBytes(32);
const MAX_UPLOADS = 256;
interface InputUpload {
  id: string;
  lock: Semaphore.Semaphore;
  cached?: { ref: string; expiresAt: number };
}
const uploads = new Map<string, InputUpload>();

export function providerInputUpload({
  providerId,
  endpoint,
  credentials,
  mimeType,
  bytes,
}: {
  providerId: string;
  endpoint: string;
  credentials: readonly (string | null | undefined)[];
  mimeType: string;
  bytes: Uint8Array;
}): InputUpload {
  const id = createHmac('sha256', processKey)
    .update(JSON.stringify([providerId, endpoint, credentials, mimeType]))
    .update(bytes)
    .digest('hex');
  const slot = uploads.get(id) ?? { id, lock: Semaphore.makeUnsafe(1) };
  uploads.delete(id);
  uploads.set(id, slot);
  if (uploads.size > MAX_UPLOADS) uploads.delete(uploads.keys().next().value!);
  return slot;
}
