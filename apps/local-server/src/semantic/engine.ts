import type { Subprocess } from 'bun';
import { fileURLToPath } from 'node:url';
import { RuntimeError } from '../extensions/host/runtime/errors';

export type Input = { file: string } | { text: string };
type Response = { ready: true } | { failed: true } | { vector: Float32Array | null };
const worker = fileURLToPath(new URL('./worker.ts', import.meta.url));
const IDLE = 30000;
const REQUEST_TIMEOUT = 60000;

// Keep only one inference in flight. A query can take the next slot between two index reads.
export function createEngine(root: string) {
  let child: Subprocess | undefined;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let current: ((message?: Response) => void) | undefined;
  let tail = Promise.resolve();

  function stop() {
    clearTimeout(idle);
    const active = child;
    child = undefined;
    current?.();
    if (active) {
      active.kill('SIGKILL');
      return active.exited;
    }
  }

  function start() {
    const env: Record<string, string> = {
      OMP_NUM_THREADS: '1',
      OPENBLAS_NUM_THREADS: '1',
      MKL_NUM_THREADS: '1',
      VIPS_CONCURRENCY: '1',
      UV_THREADPOOL_SIZE: '1',
    };
    for (const key of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR']) {
      const value = process.env[key];
      if (value) env[key] = value;
    }
    const proc = Bun.spawn([process.execPath, '--no-env-file', '--no-install', worker, root], {
      env,
      windowsHide: true,
      stdin: 'ignore',
      stdout: 'ignore',
      stderr: 'ignore',
      serialization: 'advanced',
      ipc(raw) {
        if (child === proc) current?.(raw as Response);
      },
    });
    child = proc;
    void proc.exited.then((code) => {
      if (child !== proc) return;
      child = undefined;
      current?.(code === 2 ? { failed: true } : undefined);
    });
  }

  async function infer(input: Input, signal: AbortSignal) {
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      signal.throwIfAborted();
      clearTimeout(idle);
      return await new Promise<Float32Array | null>((resolve, reject) => {
        const abort = () => {
          void stop();
        };
        const timer = setTimeout(abort, REQUEST_TIMEOUT);
        signal.addEventListener('abort', abort, { once: true });
        current = (message) => {
          if (message && 'ready' in message) {
            try {
              child?.send(input);
            } catch {
              abort();
            }
            return;
          }
          current = undefined;
          clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          if (message && 'failed' in message) reject(new RuntimeError('mismatch'));
          else if (
            !message ||
            (message.vector !== null &&
              (!(message.vector instanceof Float32Array) || message.vector.length !== 768))
          )
            reject(new RuntimeError('crashed'));
          else resolve(message.vector);
        };
        try {
          if (child) child.send(input);
          else start();
        } catch {
          abort();
        }
      });
    } finally {
      if (child) {
        idle = setTimeout(() => {
          void stop();
        }, IDLE);
        idle.unref();
      }
      release();
    }
  }

  return { infer, stop };
}
