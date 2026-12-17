import { unlinkSync, writeFileSync } from 'node:fs';

declare const self: Worker;

// Only touch disk after missed heartbeats. A slow asynchronous request alone is not a stall.
let marker = '';
let active: string[] = [];
let heartbeat = performance.now();
let recorded = false;
self.onmessage = ({ data }: MessageEvent<string | string[] | null>) => {
  if (typeof data === 'string') marker = data;
  else if (data) active = data;
  else heartbeat = performance.now();
};
setInterval(() => {
  const stalled = active.length > 0 && performance.now() - heartbeat >= 5000;
  if (!marker || recorded === stalled) return;
  try {
    if (stalled) writeFileSync(marker, active.join('\n'), { flag: 'wx' });
    else unlinkSync(marker);
    recorded = stalled;
  } catch {
    // Diagnostics must not interfere with serving requests.
  }
}, 1000);
