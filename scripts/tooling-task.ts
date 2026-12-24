import { execFileSync, spawn } from 'node:child_process';
import {
  copyFileSync,
  createWriteStream,
  lstatSync,
  mkdirSync,
  readdirSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';

type TaskStep = {
  label: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  appendExtraArgs?: boolean;
  consoleMode?: 'full' | 'tail';
};

type TaskDefinition = {
  description: string;
  steps: TaskStep[];
};

const ROOT_DIR = process.cwd();
const LOG_DIR = path.resolve(ROOT_DIR, 'logs', 'tooling');
const DEFAULT_MAX_OXC_THREADS = 8;
const DEFAULT_MAX_LINT_THREADS = 8;
const DEFAULT_MAX_TEST_WORKERS = 8;
const DEFAULT_TAIL_LINE_COUNT = 12;
const DEFAULT_TOOLING_LOG_RETENTION = 20;

const SERVER_TYPECHECK_ARGS = [
  'tsc',
  '--noEmit',
  '--pretty',
  'false',
  '--incremental',
  '--tsBuildInfoFile',
  '.cache/tsconfig.server.check.tsbuildinfo',
  '-p',
  'apps/local-server/tsconfig.json',
];

// Every API route and editable setting has an agent decision (AGENTS.md > Code).
const AGENT_SURFACE_STEP = {
  label: 'Agent Surface Verify',
  command: 'bun',
  args: ['run', 'scripts/check-agent-surface.ts'],
};

// Fixed interface text goes through t(), and the English and Spanish dictionaries match (docs/TOOLING.md).
const I18N_STEP = {
  label: 'I18n Verify',
  command: 'bun',
  args: ['run', 'scripts/check-i18n.ts'],
};

const UNIT_TEST_FILES = [
  'hooks/useHashRouter.test.ts',
  'lib/workspaceIdbMigration.test.ts',
  'packages/shared/src/workspaceContracts.test.ts',
  'services/studio-api/api.test.ts',
];

// Native Bun cases (bun:sqlite, Bun.Image) that Vitest excludes.
const BUN_TEST_FILES = [
  'apps/local-server/src/dbMigration.bun.test.ts',
  'apps/local-server/src/extensions/host/extensionHost.bun.test.ts',
  'apps/local-server/src/imagePipeline.bun.test.ts',
  'apps/local-server/src/libraryLocation.bun.test.ts',
  'apps/local-server/src/mcpRoutes.bun.test.ts',
  'apps/local-server/src/store/store.bun.test.ts',
];

const FMT_THREADS = resolveToolThreads('OXFMT_THREADS', DEFAULT_MAX_OXC_THREADS);
const LINT_THREADS = resolveToolThreads('OXLINT_THREADS', DEFAULT_MAX_LINT_THREADS);
const TEST_WORKERS = resolveToolThreads('VITEST_MAX_WORKERS', DEFAULT_MAX_TEST_WORKERS);

const UI_BUILD_STEPS: TaskStep[] = [
  { label: 'UI Build', command: 'vp', args: ['build'], consoleMode: 'tail' },
  {
    label: 'UI Chunk Verify',
    command: 'bun',
    args: ['run', 'scripts/report-ui-chunks.ts', '--verify'],
  },
];

const TASKS: Record<string, TaskDefinition> = {
  'tooling:logs:prune': {
    description: 'Prune timestamped tooling logs while preserving rolling latest logs.',
    steps: [],
  },
  fmt: {
    description: 'Format all supported files with Oxfmt.',
    steps: [
      {
        label: 'Format',
        command: 'vp',
        args: ['fmt', '--threads', String(FMT_THREADS)],
        appendExtraArgs: true,
      },
    ],
  },
  'fmt:check': {
    description: 'Check formatting without writing files.',
    steps: [
      {
        label: 'Format Check',
        command: 'vp',
        args: ['fmt', '--threads', String(FMT_THREADS), '--check'],
        appendExtraArgs: true,
      },
    ],
  },
  lint: {
    description: 'Run Oxlint through Vite+.',
    steps: [{ label: 'Lint', command: 'vp', args: ['lint', '--threads', String(LINT_THREADS)] }],
  },
  'lint:fix': {
    description: 'Run Oxlint autofixes through Vite+.',
    steps: [
      {
        label: 'Lint Fix',
        command: 'vp',
        args: ['lint', '--threads', String(LINT_THREADS), '--fix'],
      },
    ],
  },
  check: {
    description: 'Run unified format, lint, type, architecture source and agent surface checks.',
    steps: [
      {
        label: 'Architecture Source Verify',
        command: 'bun',
        args: ['run', 'architecture:source:verify'],
      },
      AGENT_SURFACE_STEP,
      I18N_STEP,
      { label: 'Check', command: 'vp', args: ['check'], appendExtraArgs: true },
    ],
  },
  'check:fix': {
    description: 'Apply unified formatting and lint fixes.',
    steps: [{ label: 'Check Fix', command: 'vp', args: ['check', '--fix'], appendExtraArgs: true }],
  },
  test: {
    description: 'Run the full unit test suite with Vitest 5.',
    steps: [
      {
        label: 'Test',
        command: 'bunx',
        args: ['vitest', 'run', '--maxWorkers', String(TEST_WORKERS)],
        appendExtraArgs: true,
      },
    ],
  },
  'test:bun': {
    description: 'Run the native Bun test files that Vitest excludes.',
    steps: [{ label: 'Bun Test', command: 'bun', args: ['test', ...BUN_TEST_FILES] }],
  },
  'test:coverage': {
    description: 'Run tests with coverage output.',
    steps: [
      {
        label: 'Coverage',
        command: 'bunx',
        args: ['vitest', 'run', '--coverage'],
        appendExtraArgs: true,
      },
    ],
  },
  'build:ui': {
    description: 'Build the Vite application through Vite+.',
    steps: UI_BUILD_STEPS,
  },
  'build:server': {
    description: 'Type-check the Bun/Hono local server build target.',
    steps: [{ label: 'Server Build', command: 'bunx', args: SERVER_TYPECHECK_ARGS }],
  },
  build: {
    description: 'Build both the UI and the local server target.',
    steps: [
      ...UI_BUILD_STEPS,
      { label: 'Server Build', command: 'bunx', args: SERVER_TYPECHECK_ARGS },
    ],
  },
  'validate:fast': {
    description: 'Fast validation loop used during refactors.',
    steps: [
      { label: 'Focused Unit Test', command: 'bunx', args: ['vitest', 'run', ...UNIT_TEST_FILES] },
      { label: 'Server Build', command: 'bunx', args: SERVER_TYPECHECK_ARGS },
    ],
  },
  validate: {
    description: 'Main PR quality gate: installed deps, architecture, check, test, build.',
    steps: [
      {
        label: 'Installed Deps Verify',
        command: 'bun',
        args: ['run', 'scripts/verify-installed-deps.ts'],
      },
      {
        label: 'Architecture Source Verify',
        command: 'bun',
        args: ['run', 'architecture:source:verify'],
      },
      AGENT_SURFACE_STEP,
      I18N_STEP,
      { label: 'Check', command: 'vp', args: ['check'] },
      {
        label: 'Environment Typecheck',
        command: 'bun',
        args: ['run', 'typecheck:environments'],
      },
      {
        label: 'Test',
        command: 'bunx',
        args: ['vitest', 'run', '--maxWorkers', String(TEST_WORKERS)],
      },
      { label: 'Bun Test', command: 'bun', args: ['test', ...BUN_TEST_FILES] },
      ...UI_BUILD_STEPS,
    ],
  },
  'validate:release': {
    description: 'Release gate: validate plus domain, docs, and hygiene checks.',
    steps: [
      {
        label: 'Validate',
        command: 'bun',
        args: ['run', 'scripts/tooling-task.ts', 'validate'],
        env: { VITE_STUDIO_API_BASE: '' },
      },
      {
        label: 'Providers Verify',
        command: 'bun',
        args: ['run', 'providers:verify'],
      },
      {
        label: 'Recipes Verify',
        command: 'bun',
        args: ['run', 'recipes:verify'],
      },
      {
        label: 'Styles Render Verify',
        command: 'bun',
        args: ['run', 'styles:render:verify'],
      },
      {
        label: 'Docs Check',
        command: 'bun',
        args: ['run', 'scripts/check-docs.ts'],
      },
      {
        label: 'Release Showcase Check',
        command: 'bun',
        args: ['run', 'release:showcase:check'],
      },
      {
        label: 'Repo Hygiene Verify',
        command: 'bun',
        args: ['run', 'scripts/audit-repo-hygiene.ts', '--verify'],
      },
      {
        label: 'Repo Assets Verify',
        command: 'bun',
        args: ['run', 'scripts/audit-repo-assets.ts', '--verify'],
      },
      {
        label: 'Core Assets Smoke',
        command: 'bun',
        args: ['run', 'scripts/core-assets-smoke.ts'],
      },
    ],
  },
};

export function getToolingTaskDefinition(taskName: string) {
  return TASKS[taskName];
}

function safeFileName(value: string) {
  return value
    .replace(/[^a-z0-9-]+/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

function appendTailLine(lines: string[], line: string, limit: number) {
  lines.push(line);

  if (lines.length > limit) {
    lines.splice(0, lines.length - limit);
  }
}

function createTailCapture(limit: number) {
  const lines: string[] = [];
  let remainder = '';

  return {
    push(chunk: string) {
      remainder += chunk;
      const parts = remainder.split(/\r?\n/);
      remainder = parts.pop() ?? '';

      for (const part of parts) {
        appendTailLine(lines, part, limit);
      }
    },
    flush() {
      if (remainder.length > 0) {
        appendTailLine(lines, remainder, limit);
        remainder = '';
      }

      return [...lines];
    },
  };
}

function printCapturedTail(step: TaskStep, lines: string[], reason: 'success' | 'failure') {
  if (lines.length === 0) {
    return;
  }

  const suffix = reason === 'success' ? 'summary' : 'last details';
  writeConsoleBanner(`${step.label} ${suffix} (full output in log)`);

  if (reason === 'success') {
    console.log(lines.join('\n'));
    return;
  }

  console.error(lines.join('\n'));
}

function resolveToolThreads(envName: string, defaultCap: number) {
  const rawValue = process.env[envName]?.trim();
  const configured = rawValue ? Number.parseInt(rawValue, 10) : Number.NaN;

  if (Number.isInteger(configured) && configured > 0) {
    return configured;
  }

  return Math.max(1, Math.min(availableParallelism() - 1, defaultCap));
}

function formatDuration(durationMs: number) {
  if (durationMs < 1000) {
    return `${durationMs.toFixed(0)}ms`;
  }

  return `${(durationMs / 1000).toFixed(2)}s`;
}

/**
 * Resolve the timestamped and rolling log targets for a tooling task.
 */
function getLogPaths(taskName: string) {
  mkdirSync(LOG_DIR, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeTaskName = safeFileName(taskName);

  return {
    runLogPath: path.join(LOG_DIR, `${safeTaskName}-${stamp}.log`),
    latestLogPath: path.join(LOG_DIR, `${safeTaskName}.latest.log`),
  };
}

function parseTimestampedToolingLogName(name: string) {
  const match = name.match(/^(.+)-(\d{4}-\d{2}-\d{2}T.*Z)\.log$/);
  if (!match) return null;
  return { group: match[1], stamp: match[2] };
}

export function pruneToolingLogs(retainPerTask = DEFAULT_TOOLING_LOG_RETENTION, logDir = LOG_DIR) {
  mkdirSync(logDir, { recursive: true });
  const keep = Math.max(1, Math.floor(retainPerTask));
  const groups = new Map<string, Array<{ path: string; mtimeMs: number; stamp: string }>>();

  for (const entry of readdirSync(logDir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.endsWith('.latest.log')) continue;
    const parsed = parseTimestampedToolingLogName(entry.name);
    if (!parsed) continue;
    const filePath = path.join(logDir, entry.name);
    const files = groups.get(parsed.group) ?? [];
    files.push({ path: filePath, mtimeMs: statSync(filePath).mtimeMs, stamp: parsed.stamp });
    groups.set(parsed.group, files);
  }

  let pruned = 0;
  for (const files of groups.values()) {
    files
      .sort((left, right) => right.mtimeMs - left.mtimeMs || right.stamp.localeCompare(left.stamp))
      .slice(keep)
      .forEach((file) => {
        unlinkSync(file.path);
        pruned += 1;
      });
  }

  return pruned;
}

function writeBanner(log: NodeJS.WritableStream, title: string) {
  log.write(`\n=== ${title} @ ${new Date().toISOString()} ===\n`);
}

function writeConsoleBanner(title: string) {
  console.log(`\n[tooling] ${title}`);
}

/**
 * Run one tooling step, mirroring stdout/stderr to both the terminal and the
 * persistent log file used for debugging CI-like local runs.
 */
function getStepArgs(step: TaskStep, extraArgs: string[]) {
  return step.appendExtraArgs ? [...step.args, ...extraArgs] : step.args;
}

async function runStep(step: TaskStep, log: NodeJS.WritableStream, extraArgs: string[]) {
  const startedAt = performance.now();
  const stepArgs = getStepArgs(step, extraArgs);
  const printableCommand = `${step.command} ${stepArgs.join(' ')}`;
  const mirrorOutputToConsole = step.consoleMode !== 'tail';
  const tailCapture = createTailCapture(DEFAULT_TAIL_LINE_COUNT);

  writeBanner(log, `${step.label}: ${step.command} ${stepArgs.join(' ')}`);
  writeConsoleBanner(`${step.label}: ${printableCommand}`);

  if (!mirrorOutputToConsole) {
    writeConsoleBanner(
      `${step.label}: detailed output suppressed in terminal to avoid saturation; check the log if you need the full detail.`,
    );
  }

  const child = spawn(step.command, stepArgs, {
    cwd: ROOT_DIR,
    env: { ...process.env, ...step.env },
    shell: false,
  });

  child.stdout.on('data', (chunk) => {
    const text = String(chunk);

    tailCapture.push(text);

    if (mirrorOutputToConsole) {
      process.stdout.write(chunk);
    }

    log.write(chunk);
  });

  child.stderr.on('data', (chunk) => {
    const text = String(chunk);

    tailCapture.push(text);

    if (mirrorOutputToConsole) {
      process.stderr.write(chunk);
    }

    log.write(chunk);
  });

  return new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      const tailLines = tailCapture.flush();

      if (code === 0) {
        if (!mirrorOutputToConsole) {
          printCapturedTail(step, tailLines, 'success');
        }

        writeConsoleBanner(
          `${step.label} completed in ${formatDuration(performance.now() - startedAt)}`,
        );
        resolve();
        return;
      }

      if (!mirrorOutputToConsole) {
        printCapturedTail(step, tailLines, 'failure');
      }

      writeConsoleBanner(
        `${step.label} failed after ${formatDuration(performance.now() - startedAt)}`,
      );
      reject(
        new Error(`${step.command} ${stepArgs.join(' ')} exited with code ${code ?? 'unknown'}`),
      );
    });
  });
}

const gitEnv = { ...process.env, GIT_NO_LAZY_FETCH: '1' };
const binarySampleSize = 8000;

// Read a prefix even when the staged blob no longer matches the working file.
async function stagedHasNul(oid: string) {
  const child = spawn(
    'git',
    ['-c', `core.bigFileThreshold=${binarySampleSize}`, 'cat-file', 'blob', oid],
    {
      env: gitEnv,
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  );
  let remaining = binarySampleSize;
  try {
    for await (const chunk of child.stdout) {
      if (chunk.subarray(0, remaining).includes(0)) return true;
      remaining -= chunk.length;
      if (remaining <= 0) return false;
    }
    throw new Error('Incomplete staged blob');
  } finally {
    child.kill();
  }
}

async function warnLargeBinaries(log: NodeJS.WritableStream) {
  const git = (args: string[], input?: string) =>
    execFileSync('git', args, {
      env: gitEnv,
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
  const limit = 1_000_000;
  // Exact renames reuse an existing blob. Raw records then have one path apiece.
  const diff = git([
    'diff',
    '--cached',
    '--raw',
    '--no-abbrev',
    '--find-renames=100%',
    '--diff-filter=ACMT',
    '-z',
  ]).split('\0');
  const blobs: { name: string; oid: string }[] = [];
  for (let i = 0; i + 1 < diff.length; i += 2) {
    const [oldMode, mode, oldOid, oid] = diff[i].split(' ');
    if (mode.startsWith('100') && (oid !== oldOid || !oldMode.startsWith(':100')))
      blobs.push({ name: diff[i + 1], oid });
  }
  const sizes = blobs.length
    ? git(
        ['cat-file', '--batch-check=%(objectsize)'],
        blobs.map((b) => b.oid).join('\n') + '\n',
      ).split('\n')
    : [];
  const staged = blobs
    .map((blob, i) => ({ ...blob, size: Number(sizes[i]) }))
    .filter((file) => file.size > limit);
  const work: { name: string; size: number; oid?: string }[] = [];
  for (const name of git(['ls-files', '--modified', '--others', '--exclude-standard', '-z']).split(
    '\0',
  )) {
    if (!name) continue;
    const file = lstatSync(name, { throwIfNoEntry: false });
    if (file?.isFile() && file.size > limit) work.push({ name, size: file.size });
  }
  for (const files of [staged, work]) {
    if (!files.length) continue;
    const attrs = git(
      ['check-attr', ...(files === staged ? ['--cached'] : []), '-z', '--stdin', 'binary'],
      files.map((file) => file.name).join('\0') + '\0',
    ).split('\0');
    for (const [i, { name, size, oid }] of files.entries()) {
      if (attrs[i * 3 + 2] !== 'set') {
        const hasNul = oid
          ? await stagedHasNul(oid)
          : (await Bun.file(name).slice(0, binarySampleSize).bytes()).includes(0);
        if (!hasNul) continue;
      }
      const warning = `[tooling] Large binary (${oid ? 'staged' : 'working tree'}, ${size} bytes) ${JSON.stringify(name)}`;
      console.warn(warning);
      log.write(warning + '\n');
    }
  }
}

export async function main() {
  const taskName = process.argv[2];
  const extraArgs = process.argv.slice(3);
  if (!taskName || !getToolingTaskDefinition(taskName)) {
    const available = Object.keys(TASKS).sort().join(', ');
    throw new Error(`Unknown tooling task "${taskName ?? ''}". Available tasks: ${available}`);
  }

  const task = getToolingTaskDefinition(taskName)!;
  const acceptsExtraArgs = task.steps.some((step) => step.appendExtraArgs);
  if (extraArgs.length > 0 && !acceptsExtraArgs) {
    throw new Error(`Task "${taskName}" does not accept extra arguments: ${extraArgs.join(' ')}`);
  }

  const { runLogPath, latestLogPath } = getLogPaths(taskName);
  const log = createWriteStream(runLogPath, { flags: 'a' });

  try {
    writeConsoleBanner(`Running task "${taskName}"`);
    writeConsoleBanner(`Log: ${runLogPath}`);

    writeBanner(log, `Task ${taskName}`);
    log.write(`${task.description}\n`);
    if (extraArgs.length > 0) {
      log.write(`Extra args: ${extraArgs.join(' ')}\n`);
    }

    if (taskName === 'check' || taskName === 'validate') {
      await warnLargeBinaries(log).catch(() =>
        console.warn('[tooling] Could not check large binaries.'),
      );
    }
    for (const step of task.steps) {
      await runStep(step, log, extraArgs);
    }

    writeBanner(log, `Task ${taskName} completed successfully`);
    writeConsoleBanner(`Task "${taskName}" completed`);
  } catch (error) {
    writeBanner(log, `Task ${taskName} failed`);
    log.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
    writeConsoleBanner(`Task "${taskName}" failed`);
    throw error;
  } finally {
    await new Promise<void>((resolve) => {
      log.end(() => resolve());
    });
    copyFileSync(runLogPath, latestLogPath);
    const pruned = pruneToolingLogs(
      Number(process.env.STUDIO_TOOLING_LOG_RETENTION || DEFAULT_TOOLING_LOG_RETENTION),
    );
    if (pruned > 0) {
      console.log(`[tooling] Pruned ${pruned} old tooling log(s)`);
    }
    console.log(`\n[tooling] Log written to ${runLogPath}`);
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\n[tooling] ${message}`);
    process.exitCode = 1;
  }
}
