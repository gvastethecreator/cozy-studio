// A waiting writer owns the bytes on its stack. Only the job id goes into the
// queue stamp, which lives outside the possibly unavailable Library.
const writers = new Map<string, (since: string) => void>();
const blocked = new Set<string>();
const visible = new Map<string, string>();
let checkpoint: ((ids: string[]) => void) | undefined;

export function setSaveCheckpoint(write: (ids: string[]) => void) {
  checkpoint = write;
}

export function trackImageWriter(id: string, notify: (since: string) => void) {
  writers.set(id, notify);
}

export function holdImageWriter(id: string, show: boolean) {
  const notify = writers.get(id);
  if (!notify) return false;
  if (!blocked.has(id)) {
    blocked.add(id);
    checkpoint?.([...blocked]);
  }
  if (show && !visible.has(id)) {
    const since = new Date().toISOString();
    visible.set(id, since);
    notify(since);
  }
  return true;
}

export function releaseImageWriter(id: string) {
  writers.delete(id);
  visible.delete(id);
  if (blocked.delete(id)) checkpoint?.([...blocked]);
}

export const imageWritesBlocked = () => blocked.size > 0;
export const imageWriteBlocked = (id: string) => blocked.has(id);
export const waitingForSpace = () => [...visible.keys()];
export function imageWaitFields(id: string, status: unknown) {
  const updatedAt = status === 'running' && visible.get(id);
  return updatedAt ? { waitingForSpace: true, updatedAt } : {};
}
