// A waiting writer owns the bytes on its stack. Only the job id goes into the
// queue stamp, which lives outside the possibly unavailable Library.
const writers = new Map<string, (since: string) => void>();
// A worker may finish even when SQLite cannot record its outcome.
const unconfirmed = new Set<string>();
const blocked = new Set<string>();
const visible = new Map<string, string>();
type Checkpoint = (ids: string[], settled?: boolean) => void;
let checkpoint: Checkpoint | undefined;

export function setSaveCheckpoint(write: Checkpoint | undefined) {
  unconfirmed.clear();
  checkpoint = write;
  checkpoint?.([]);
}

export function trackImageWriter(id: string, notify: (since: string) => void) {
  writers.set(id, notify);
}

export function protectReturnedImage(id: string) {
  if (!writers.has(id) || unconfirmed.has(id)) return;
  unconfirmed.add(id);
  checkpoint?.([...unconfirmed]);
}

export function holdImageWriter(id: string, show: boolean) {
  const notify = writers.get(id);
  if (!notify) return false;
  blocked.add(id);
  if (show && !visible.has(id)) {
    const since = new Date().toISOString();
    visible.set(id, since);
    notify(since);
  }
  return true;
}

export function releaseImageWriter(id: string, readStatus: () => string | undefined) {
  writers.delete(id);
  visible.delete(id);
  blocked.delete(id);
  if (!unconfirmed.has(id)) return;
  try {
    const status = readStatus();
    if (!status || status === 'queued' || status === 'running') return;
  } catch {
    // If the Library itself is unavailable, recovery must assume the request was paid.
    return;
  }
  unconfirmed.delete(id);
  checkpoint?.([...unconfirmed], true);
}

export const imageWritesBlocked = () => blocked.size > 0;
export const imageWriteBlocked = (id: string) => blocked.has(id);
export const waitingForSpace = () => [...visible.keys()];
export function imageWaitFields(id: string, status: unknown) {
  const updatedAt = status === 'running' && visible.get(id);
  return updatedAt ? { waitingForSpace: true, updatedAt } : {};
}
