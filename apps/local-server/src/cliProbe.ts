import { spawn, type SpawnOptions } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { terminateOwnedProcessTree } from './ownedProcessTree';

export interface CliProbeResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error | null;
  timedOut?: boolean;
}

export interface CliProbeOptions extends SpawnOptions {
  timeoutMs: number;
  maxOutputBytes?: number;
}

export type CliProbeRunner = (
  command: string,
  args: string[],
  options: CliProbeOptions,
) => Promise<CliProbeResult>;

const DEFAULT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

/**
 * Runs one Runtime Doctor CLI probe without blocking the event loop. A probe that runs past
 * `timeoutMs` or writes more than `maxOutputBytes` is stopped and reported as failed.
 */
export const runCliProbe: CliProbeRunner = (command, args, options) => {
  // On Windows even asynchronous spawn (including taskkill on timeout) can block
  // for seconds before it returns the handle. Keep that work off the HTTP loop.
  if (process.platform !== 'win32') return runProbeProcess(command, args, options);
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./cliProbeWorker.ts', import.meta.url), {
      workerData: { command, args, options },
    });
    worker.once('message', resolve);
    worker.once('error', (cause) => {
      const error = cause instanceof Error ? cause : new Error(String(cause));
      resolve({ status: null, stdout: '', stderr: '', error });
    });
  });
};

export function runProbeProcess(
  command: string,
  args: string[],
  { timeoutMs, maxOutputBytes = DEFAULT_MAX_OUTPUT_BYTES, ...options }: CliProbeOptions,
): Promise<CliProbeResult> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command, args, { windowsHide: true, ...options });
    } catch (error) {
      resolve({
        status: null,
        stdout: '',
        stderr: '',
        error: error instanceof Error ? error : new Error(String(error)),
      });
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result: CliProbeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(result);
    };
    const stop = (message: string, timedOut = false) => {
      if (settled) return;
      void terminateOwnedProcessTree(child);
      finish({ status: null, stdout, stderr, error: new Error(message), timedOut });
    };
    const timeout = setTimeout(
      () => stop(`CLI probe timed out after ${timeoutMs} ms`, true),
      timeoutMs,
    );
    const collect = (append: (text: string) => void) => (chunk: string) => {
      append(chunk);
      if (stdout.length + stderr.length > maxOutputBytes) stop('CLI probe output is too large');
    };

    child.stdout?.setEncoding('utf8').on(
      'data',
      collect((text) => (stdout += text)),
    );
    child.stderr?.setEncoding('utf8').on(
      'data',
      collect((text) => (stderr += text)),
    );
    child.once('error', (error) => finish({ status: null, stdout, stderr, error }));
    child.once('close', (code) => finish({ status: code, stdout, stderr }));
  });
}
