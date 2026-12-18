import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { MAX_AGENT_TIMEOUT_MS } from '../../domain/analysis/limits';

export const VISUAL_PROCESS_OUTPUT_LIMIT = 4 * 1024 * 1024;
export const VISUAL_PROCESS_INPUT_LIMIT = 12 * 1024 * 1024;
/** Default for short commands (probes). Analyses pass their deadline from `limits.ts`. */
const DEFAULT_PROCESS_TIMEOUT_MS = 30_000;
const ARGUMENT_LIMIT = 24 * 1024;
const TERMINATION_GRACE_MS = 1_000;
const TERMINATION_CONFIRMATION_MS = 8_000;

// English fallbacks for logs; the route sends the code and the UI translates it.
const processMessages = {
  EXECUTABLE_NOT_FOUND: 'The client executable was not found on this computer.',
  EXECUTABLE_UNSUPPORTED: 'Choose a native client executable; command scripts are not supported.',
  PROCESS_START_FAILED: 'The local client could not start.',
  PROCESS_FAILED: 'The local client exited with an error.',
  INPUT_TOO_LARGE: 'The request exceeds the local transport limit.',
  OUTPUT_TOO_LARGE: 'The client output exceeded the limit.',
  OUTPUT_REJECTED: 'The client sent a response that does not fit a visual analysis.',
  PROCESS_TIMEOUT: 'The analysis reached its deadline and the client was stopped.',
  PROCESS_CANCELLED: 'The visual analysis was cancelled.',
  PROCESS_TERMINATION_UNCONFIRMED: 'The local client exit could not be confirmed.',
  PROCESS_CLEANUP_FAILED: 'The temporary analysis files could not be removed.',
} as const;

export type VisualProcessErrorCode = keyof typeof processMessages;

/** Fixed messages only: provider output, paths and credentials never enter errors. */
export class VisualProcessError extends Error {
  constructor(readonly code: VisualProcessErrorCode) {
    super(processMessages[code]);
    this.name = 'VisualProcessError';
  }
}

export interface VisualProcessInvocation {
  args: readonly string[];
  stdin?: string;
  /** Leave stdin open so a protocol can write the next frame after a response. */
  keepStdinOpen?: boolean;
  /** Task-scoped additions. Credential-like names are rejected. */
  env?: Readonly<Record<string, string>>;
  /** Drop inherited API keys and tokens. The child still uses its own login files. */
  stripInheritedCredentials?: boolean;
  /** Remove inherited provider overrides without reading or copying their values. */
  omitInheritedEnv?: (name: string) => boolean;
}

export interface VisualProcessStdin {
  write: (chunk: string) => void;
  end: () => void;
}

export interface VisualProcessPaths {
  /** Private job directory, removed after confirmed process exit. */
  directory: string;
  /** Empty working directory: never the user's project or a repository grant. */
  workingDirectory: string;
}

export interface VisualProcessOptions {
  executable: string;
  invocation:
    | VisualProcessInvocation
    | ((paths: VisualProcessPaths) => Promise<VisualProcessInvocation>);
  signal?: AbortSignal;
  timeoutMs?: number;
  maxOutputBytes?: number;
  /** Additional documented exit status codes for an individual command. */
  acceptedExitCodes?: readonly number[];
  onStdoutLine?: (line: string, stdin: VisualProcessStdin) => void;
  /** One bounded stdin frame written before cancellation or deadline kill. */
  onTerminate?: (reason: 'PROCESS_CANCELLED' | 'PROCESS_TIMEOUT') => string | undefined;
}

export const assertVisualExecutable = (
  executable: string,
  platform: NodeJS.Platform = process.platform,
) => {
  if (!executable || ['\0', '\r', '\n'].some((character) => executable.includes(character))) {
    throw new VisualProcessError('EXECUTABLE_UNSUPPORTED');
  }
  if (platform === 'win32') {
    // CreateProcess may invoke cmd.exe for .cmd/.bat despite shell:false.
    // Refuse those names in every component, including NTFS stream spellings.
    const components = executable.replaceAll('\\', '/').split('/');
    const batchComponent = components.some((part) =>
      part.split(':').some((segment) => /\.(?:cmd|bat)$/i.test(segment.replace(/[. ]+$/, ''))),
    );
    if (batchComponent || !/\.exe$/i.test(components.at(-1) ?? '')) {
      throw new VisualProcessError('EXECUTABLE_UNSUPPORTED');
    }
  }
};

const GEMINI_ENV_KEYS = ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'];
const CREDENTIAL_ENV = /(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTHORIZATION|AUTH_CONTENT)/i;

const visualChildEnv = (): NodeJS.ProcessEnv => {
  const env = { ...process.env };
  for (const key of GEMINI_ENV_KEYS) delete env[key];
  return env;
};

const childEnv = (invocation: VisualProcessInvocation): NodeJS.ProcessEnv => {
  const env = visualChildEnv();
  for (const key of Object.keys(env)) {
    if (
      (invocation.stripInheritedCredentials && CREDENTIAL_ENV.test(key)) ||
      invocation.omitInheritedEnv?.(key)
    )
      delete env[key];
  }
  const entries = Object.entries(invocation.env ?? {});
  if (entries.length > 12) throw new VisualProcessError('INPUT_TOO_LARGE');
  for (const [key, value] of entries) {
    if (
      !/^[A-Z_][A-Z0-9_]*$/.test(key) ||
      CREDENTIAL_ENV.test(key) ||
      typeof value !== 'string' ||
      value.length > 4096 ||
      value.includes('\0') ||
      /[\r\n]/.test(value)
    )
      throw new VisualProcessError('PROCESS_START_FAILED');
    env[key] = value;
  }
  return env;
};

const boundedInteger = (value: number, maximum: number) => {
  if (!Number.isSafeInteger(value) || value <= 0 || value > maximum) {
    throw new VisualProcessError('INPUT_TOO_LARGE');
  }
  return value;
};

/**
 * Owns cwd, output bounds, cancellation and cleanup. No shell interpolation,
 * credential inspection, repository permissions or persisted raw CLI logs.
 */
export const runIsolatedVisualProcess = async (
  options: VisualProcessOptions,
): Promise<{ stdout: string; exitCode: number }> => {
  assertVisualExecutable(options.executable);
  if (options.signal?.aborted) throw new VisualProcessError('PROCESS_CANCELLED');
  const timeoutMs = boundedInteger(
    options.timeoutMs ?? DEFAULT_PROCESS_TIMEOUT_MS,
    MAX_AGENT_TIMEOUT_MS,
  );
  const outputLimit = boundedInteger(
    options.maxOutputBytes ?? VISUAL_PROCESS_OUTPUT_LIMIT,
    VISUAL_PROCESS_OUTPUT_LIMIT,
  );
  let directory: string | undefined;
  let exitConfirmed = true;
  let completed: { stdout: string; exitCode: number } | undefined;
  let outcomeError: VisualProcessError | undefined;
  try {
    directory = await mkdtemp(path.join(tmpdir(), 'prompt-wizard-visual-'));
    await chmod(directory, 0o700);
    const workingDirectory = path.join(directory, 'workspace');
    await mkdir(workingDirectory, { mode: 0o700 });
    const invocation =
      typeof options.invocation === 'function'
        ? await options.invocation({ directory, workingDirectory })
        : options.invocation;
    if (options.signal?.aborted) throw new VisualProcessError('PROCESS_CANCELLED');
    if (
      invocation.args.some((argument) => typeof argument !== 'string' || argument.includes('\0')) ||
      Buffer.byteLength(invocation.args.join('\0'), 'utf8') > ARGUMENT_LIMIT ||
      Buffer.byteLength(invocation.stdin ?? '', 'utf8') > VISUAL_PROCESS_INPUT_LIMIT
    ) {
      throw new VisualProcessError('INPUT_TOO_LARGE');
    }

    completed = await new Promise((resolve, reject) => {
      const child = spawn(options.executable, [...invocation.args], {
        cwd: workingDirectory,
        shell: false,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
        // The client uses its own login. Do not forward provider credentials,
        // read tokens, create a substitute HOME, or copy secrets into the job.
        env: childEnv(invocation),
      });
      exitConfirmed = false;
      const chunks: Buffer[] = [];
      const decoder = new StringDecoder('utf8');
      let pendingLine = '';
      let bytes = 0;
      let finished = false;
      let failure: VisualProcessError | undefined;
      let forceTimer: ReturnType<typeof setTimeout> | undefined;
      let confirmationTimer: ReturnType<typeof setTimeout> | undefined;
      let terminateTimer: ReturnType<typeof setTimeout> | undefined;
      let treeTermination: Promise<void> = Promise.resolve();

      const stopPosixGroup = (signal: NodeJS.Signals) => {
        if (!child.pid) return;
        try {
          process.kill(-child.pid, signal);
        } catch {
          try {
            child.kill(signal);
          } catch {
            /* confirmed on exit/close */
          }
        }
      };

      const stopWindowsTree = async () => {
        if (!child.pid) return;
        // taskkill /T is best-effort tree termination, not a Windows Job Object.
        // Wait for it and the original process; never equate kill() with exit.
        await new Promise<void>((done) => {
          const taskkill = path.join(
            process.env.SystemRoot ?? 'C:\\Windows',
            'System32',
            'taskkill.exe',
          );
          const killer = spawn(taskkill, ['/PID', String(child.pid), '/T', '/F'], {
            shell: false,
            windowsHide: true,
            stdio: 'ignore',
          });
          const killTimer = setTimeout(() => {
            try {
              killer.kill();
            } catch {
              /* wait for close */
            }
            try {
              child.kill();
            } catch {
              /* wait for close */
            }
          }, TERMINATION_GRACE_MS * 2);
          killer.once('error', () => {
            try {
              child.kill();
            } catch {
              /* wait for close */
            }
          });
          killer.once('close', () => {
            clearTimeout(killTimer);
            done();
          });
        });
      };

      const clearListeners = () => {
        clearTimeout(timeout);
        if (forceTimer) clearTimeout(forceTimer);
        if (confirmationTimer) clearTimeout(confirmationTimer);
        if (terminateTimer && process.platform === 'win32') clearTimeout(terminateTimer);
        options.signal?.removeEventListener('abort', onAbort);
      };

      const stop = (code: VisualProcessErrorCode) => {
        if (finished || failure) return;
        failure = new VisualProcessError(code);
        let frame: string | undefined;
        if (code === 'PROCESS_CANCELLED' || code === 'PROCESS_TIMEOUT') {
          try {
            const candidate = options.onTerminate?.(code);
            if (
              typeof candidate === 'string' &&
              candidate.length > 0 &&
              candidate.length <= 4096 &&
              !candidate.includes('\0')
            ) {
              frame = candidate;
            }
          } catch {
            /* termination continues */
          }
        }
        const terminateProcess = () => {
          // On Windows the child may already have exited on the released stdin: taskkill
          // fired now would reach a dead pid, which the system is free to hand to an
          // unrelated process. POSIX still signals the group so its helpers cannot survive.
          if (process.platform === 'win32' && (finished || exitConfirmed)) return;
          if (process.platform === 'win32') {
            treeTermination = stopWindowsTree().catch(() => {
              try {
                child.kill();
              } catch {
                /* exit still requires confirmation */
              }
            });
          } else {
            stopPosixGroup('SIGTERM');
            forceTimer = setTimeout(() => stopPosixGroup('SIGKILL'), TERMINATION_GRACE_MS);
          }
        };
        const releaseStdin = () => {
          try {
            child.stdin.end();
          } catch {
            try {
              child.stdin.destroy();
            } catch {
              /* exit still requires confirmation */
            }
          }
        };
        // Let a cancel or refusal frame leave the pipe before the process is killed.
        const armTermination = () => {
          if (terminateTimer) clearTimeout(terminateTimer);
          terminateTimer = setTimeout(terminateProcess, 200);
        };
        if (frame) {
          let released = false;
          const release = () => {
            if (released) return;
            released = true;
            releaseStdin();
            armTermination();
          };
          try {
            child.stdin.write(frame, () => setTimeout(release, 30));
          } catch {
            release();
          }
          setTimeout(release, 250);
        } else {
          releaseStdin();
          armTermination();
        }
        confirmationTimer = setTimeout(() => {
          if (finished) return;
          finished = true;
          clearListeners();
          child.stdout.destroy();
          child.stderr.destroy();
          exitConfirmed = false;
          // Keep temporary state when exit was not observed; do not race a
          // possibly live process by deleting its cwd underneath it.
          reject(new VisualProcessError('PROCESS_TERMINATION_UNCONFIRMED'));
        }, TERMINATION_CONFIRMATION_MS);
      };
      const onAbort = () => stop('PROCESS_CANCELLED');
      const timeout = setTimeout(() => stop('PROCESS_TIMEOUT'), timeoutMs);
      options.signal?.addEventListener('abort', onAbort, { once: true });
      if (options.signal?.aborted) onAbort();

      const stdin: VisualProcessStdin = {
        write: (chunk) => {
          if (!finished) child.stdin.write(chunk);
        },
        end: () => {
          if (!finished) child.stdin.end();
        },
      };
      const deliver = (text: string, flush = false) => {
        if (!options.onStdoutLine || failure) return;
        pendingLine += text;
        let newline: number;
        while ((newline = pendingLine.indexOf('\n')) !== -1) {
          const line = pendingLine.slice(0, newline).replace(/\r$/, '');
          pendingLine = pendingLine.slice(newline + 1);
          if (line.trim()) options.onStdoutLine(line, stdin);
        }
        if (flush && pendingLine.trim()) options.onStdoutLine(pendingLine, stdin);
      };
      child.stdout.on('data', (data: Buffer) => {
        if (finished || failure) return;
        bytes += data.length;
        if (bytes > outputLimit) {
          stop('OUTPUT_TOO_LARGE');
          return;
        }
        chunks.push(data);
        try {
          deliver(decoder.write(data));
        } catch {
          stop('OUTPUT_REJECTED');
        }
      });
      child.stderr.on('data', (data: Buffer) => {
        // Count stderr toward the same cap but never retain or return it.
        if (finished || failure) return;
        bytes += data.length;
        if (bytes > outputLimit) stop('OUTPUT_TOO_LARGE');
      });
      child.stdin.on('error', () => {
        /* exit/close decides; never expose EPIPE details */
      });
      child.once('error', (error: NodeJS.ErrnoException) => {
        exitConfirmed = true; // spawn failed; there is no child to await.
        failure ??= new VisualProcessError(
          error.code === 'ENOENT' ? 'EXECUTABLE_NOT_FOUND' : 'PROCESS_START_FAILED',
        );
      });
      child.once('exit', () => {
        exitConfirmed = true;
      });
      child.once('close', async (code) => {
        if (finished) return;
        exitConfirmed = true;
        try {
          deliver(decoder.end(), true);
        } catch {
          failure ??= new VisualProcessError('OUTPUT_REJECTED');
        }
        await treeTermination;
        if (finished) return;
        finished = true;
        clearListeners();
        if (failure) reject(failure);
        else if (code !== 0 && (code === null || !options.acceptedExitCodes?.includes(code)))
          reject(new VisualProcessError('PROCESS_FAILED'));
        else resolve({ stdout: Buffer.concat(chunks).toString('utf8'), exitCode: code });
      });
      if (invocation.keepStdinOpen) {
        if (invocation.stdin) child.stdin.write(invocation.stdin);
      } else {
        child.stdin.end(invocation.stdin ?? '');
      }
    });
  } catch (error) {
    outcomeError =
      error instanceof VisualProcessError ? error : new VisualProcessError('PROCESS_START_FAILED');
  }
  if (directory && exitConfirmed) {
    try {
      await rm(directory, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
    } catch {
      outcomeError = new VisualProcessError('PROCESS_CLEANUP_FAILED');
    }
  }
  if (outcomeError) throw outcomeError;
  return completed!;
};
