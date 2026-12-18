import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../ownedProcessTree', () => ({
  terminateOwnedProcessTree: vi.fn(async () => 'process'),
}));

vi.mock('../config', () => ({
  getCodexWsUrl: () => 'ws://127.0.0.1:4317',
}));

vi.mock('../providers/codex/codexExecutable', () => ({
  resolveCodexInvocation: () => ['codex', 'app-server'],
  resolveCodexInvocationForExecutable: () => ['codex', 'app-server'],
}));

vi.mock('../providers/codex/codexRuntimeDoctor', () => ({
  readCodexRuntimeDoctor: () => ({ canRunJobs: true, selectedExecutable: 'codex' }),
}));

vi.mock('../library', () => ({
  resolveLibraryPath: () => 'D:/studio/logs/app-server.log',
}));

vi.mock('../logger', () => ({
  log: () => {},
}));

let AppServerStartError: typeof import('./processSupervisor').AppServerStartError;

beforeAll(async () => {
  ({ AppServerStartError } = await import('./processSupervisor'));
});

describe('processSupervisor', () => {
  it('preserves cause on AppServerStartError', () => {
    const cause = new Error('spawn failed');
    const error = new AppServerStartError('Failed to start codex app-server', cause);

    expect(error.name).toBe('AppServerStartError');
    expect(error.message).toContain('Failed to start codex app-server');
    expect(error.causeValue).toBe(cause);
  });
});

interface FakeChild {
  pid: number;
  exitCode: number | null;
  exited: Promise<number>;
  stdout: null;
  stderr: null;
  kill: () => void;
  resolveExit: (code: number) => void;
}

function createFakeSpawn() {
  const children: FakeChild[] = [];
  let nextPid = 4100;
  const spawn = vi.fn(() => {
    let settle!: (code: number) => void;
    const exited = new Promise<number>((resolve) => {
      settle = resolve;
    });
    const child: FakeChild = {
      pid: nextPid++,
      exitCode: null,
      exited,
      stdout: null,
      stderr: null,
      kill: () => {},
      resolveExit: (code) => {
        child.exitCode = code;
        settle(code);
      },
    };
    children.push(child);
    return child;
  });
  return { children, spawn };
}

describe('processSupervisor exit ownership', () => {
  it('keeps the live server pid when an older process exits late', async () => {
    const fake = createFakeSpawn();
    vi.stubGlobal('Bun', { spawn: fake.spawn });
    const { ensureAppServer, stopAppServer, getAppServerDiagnostics } =
      await import('./processSupervisor');
    try {
      await ensureAppServer('session');
      expect(getAppServerDiagnostics().pid).toBe(fake.children[0]!.pid);
      const stop = stopAppServer();
      const restart = ensureAppServer('session');
      const concurrent = ensureAppServer('session');
      expect(fake.spawn).toHaveBeenCalledTimes(1);
      fake.children[0]!.resolveExit(137);
      await Promise.all([stop, restart, concurrent]);
      expect(fake.spawn).toHaveBeenCalledTimes(2);
      expect(getAppServerDiagnostics().pid).toBe(fake.children[1]!.pid);

      // exitCode can be visible before the exit callback has run.
      fake.children[1]!.resolveExit(0);
      await ensureAppServer('session');
      expect(fake.spawn).toHaveBeenCalledTimes(3);
      expect(getAppServerDiagnostics().pid).toBe(fake.children[2]!.pid);
      fake.children[2]!.resolveExit(0);
      await fake.children[2]!.exited;
      expect(getAppServerDiagnostics().pid).toBeNull();
    } finally {
      for (const child of fake.children) {
        if (child.exitCode === null) child.resolveExit(0);
      }
      await stopAppServer();
      vi.unstubAllGlobals();
    }
  });
});
