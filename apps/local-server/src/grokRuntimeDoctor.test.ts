import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createGrokRuntimeDoctor,
  grokOnboardingFactsFromDoctor,
  inspectGrokRuntime,
  parseAvailableGrokModels,
} from './grokRuntimeDoctor';

function readySpawn(command: string, args: string[]) {
  const invocation = [command, ...args].join(' ');
  if (args.includes('version')) {
    return { status: 0, stdout: 'grok 1.0.0 (build) [stable]\n', stderr: '' };
  }
  if (args.includes('--help')) {
    return {
      status: 0,
      stdout: '--prompt-file --output-format --tools --session-id\n',
      stderr: '',
    };
  }
  if (args.includes('models')) {
    return {
      status: 0,
      stdout:
        'You are logged in with grok.com.\n\nDefault model: grok-4.6\n\nAvailable models:\n  * grok-4.6 (default)\n  - grok-4.5\n',
      stderr: '',
    };
  }
  if (args.includes('inspect')) {
    return {
      status: 0,
      stdout: JSON.stringify({ skills: [{ name: 'imagine' }] }),
      stderr: '',
    };
  }
  throw new Error(`Unexpected probe: ${invocation}`);
}

describe('grokRuntimeDoctor', () => {
  it('reports a locally authenticated Imagine runtime without exposing auth data', async () => {
    const unified = path.resolve('fixtures', 'cursor-agent');
    const legacy = path.resolve('fixtures', 'grok-legacy');
    const grokHome = path.resolve('fixtures', 'grok-home');
    const report = await inspectGrokRuntime({
      now: () => new Date('2026-08-08T00:00:00.000Z'),
      env: { GROK_HOME: grokHome },
      exists: () => true,
      listCandidates: () => [
        { path: unified, source: 'STUDIO_GROK_CLI_PATH' },
        { path: legacy, source: 'PATH executable' },
      ],
      run: async (command, args, options) => {
        expect(options.env?.GROK_HOME).toBe(grokHome);
        if (command === unified) {
          expect(args).toEqual(['version']);
          return { status: 0, stdout: 'cursor-agent 2.0.9\n', stderr: '' };
        }
        expect(command).toBe(legacy);
        return readySpawn(command, args);
      },
    });

    expect(report).toMatchObject({
      status: 'ready',
      canRunJobs: true,
      selectedExecutable: legacy,
      selectedVersionNumber: '1.0.0',
      defaultModel: 'grok-4.6',
      availableModels: ['grok-4.6', 'grok-4.5'],
      headlessSupported: true,
      imagineAvailable: true,
      issues: [],
      candidates: [
        { path: unified, source: 'STUDIO_GROK_CLI_PATH', exists: true, selected: false },
        { path: legacy, source: 'PATH executable', exists: true, selected: true },
      ],
    });
    expect(JSON.stringify(report)).not.toContain('grok.com');
  });

  it('refreshes a verified PATH executable replaced by a CLI without a verified Imagine contract', async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'studio-grok-doctor-'));
    const bin = 'fixture bin';
    const executable = path.join(
      cwd,
      bin,
      process.platform === 'win32' ? 'cursor-agent.exe' : 'cursor-agent',
    );
    try {
      mkdirSync(path.join(cwd, bin));
      writeFileSync(executable, 'legacy fixture');
      let versionChecks = 0;
      const runtime = createGrokRuntimeDoctor({
        cwd,
        env: {
          HOME: cwd,
          USERPROFILE: cwd,
          STUDIO_GROK_CLI_PATH: 'cursor-agent',
          [process.platform === 'win32' ? 'Path' : 'PATH']: bin,
        },
        run: async (command, args) => {
          expect(command).toBe(executable);
          if (args.includes('version')) versionChecks += 1;
          if (readFileSync(executable, 'utf8') === 'legacy fixture')
            return readySpawn(command, args);
          expect(args).toEqual(['version']);
          return { status: 0, stdout: 'Grok Build 2.0.9\n', stderr: '' };
        },
      });

      expect((await runtime.loadSelection()).report.canRunJobs).toBe(true);
      expect((await runtime.loadSelection()).report.canRunJobs).toBe(true);
      expect(versionChecks).toBe(1);

      writeFileSync(executable, 'unverified unified CLI fixture');
      const { report } = await runtime.loadSelection();
      expect(versionChecks).toBe(2);

      expect(report).toMatchObject({
        canRunJobs: false,
        selectedExecutable: executable,
        selectedVersionNumber: '2.0.9',
        issues: [{ code: 'grok_imagine_unavailable', message: expect.stringContaining('2.0.9') }],
      });
      expect(report.recommendedAction).toContain('Sign in with xAI');
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('blocks execution when local login is missing', async () => {
    const report = await inspectGrokRuntime({
      env: { USERPROFILE: 'C:\\Users\\studio' },
      exists: () => true,
      listCandidates: () => [{ path: path.resolve('fixtures', 'grok'), source: 'test' }],
      run: async (command, args) => {
        if (args.includes('models')) {
          return { status: 1, stdout: '', stderr: 'Not logged in. Run grok login.' };
        }
        return readySpawn(command, args);
      },
    });

    expect(report).toMatchObject({ status: 'blocked', canRunJobs: false });
    expect(report.issues[0]).toMatchObject({ code: 'grok_login_required' });
    expect(report.recommendedAction).toContain('grok login');
  });

  it('parses current model output and its default', () => {
    expect(
      parseAvailableGrokModels('Available models:\n  * grok-4.5 (default)\n    grok-next\n'),
    ).toEqual({ models: ['grok-4.5', 'grok-next'], defaultModel: 'grok-4.5' });
  });

  it('parses Grok Build 1.0.4 dash lists and the Default model header', () => {
    expect(
      parseAvailableGrokModels(
        'You are logged in with grok.com.\n\nDefault model: grok-4.6\n\nAvailable models:\n  * grok-4.6 (default)\n  - grok-4.5\n',
      ),
    ).toEqual({ models: ['grok-4.6', 'grok-4.5'], defaultModel: 'grok-4.6' });
  });
});

describe('grokOnboardingFactsFromDoctor', () => {
  it('does not treat a missing Grok CLI as a Studio blocker', () => {
    expect(
      grokOnboardingFactsFromDoctor({
        canRunJobs: false,
        selectedVersion: null,
        issues: [
          {
            code: 'grok_cli_unavailable',
            message: 'missing',
            action: 'install',
          },
        ],
      }),
    ).toEqual({ grokCliAvailable: false, grokLoggedIn: false });
  });
});
