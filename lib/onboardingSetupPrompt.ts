import type {
  HealthResponse,
  LocalCodexSessionResponse,
  StudioReadinessSnapshot,
} from '../packages/shared/src';

export const COZY_STUDIO_SETUP_SKILL_PATH = 'skills/cozy-studio-setup/SKILL.md';

interface BuildCozyStudioSetupPromptArgs {
  apiBase: string;
  health: HealthResponse | null;
  isDesktopRuntime: boolean;
  localCodexSession: LocalCodexSessionResponse | null;
  readiness: StudioReadinessSnapshot;
}

function renderBool(value: boolean | null | undefined) {
  if (value === true) return 'yes';
  if (value === false) return 'no';
  return 'unknown';
}

function renderValue(value: string | number | null | undefined, fallback = 'unknown') {
  if (typeof value === 'number') return String(value);
  return value && value.trim().length > 0 ? value : fallback;
}

function renderReadinessChecks(readiness: StudioReadinessSnapshot) {
  if (readiness.checks.length === 0) return '- No readiness checks were available yet.';

  return readiness.checks
    .map((check) => {
      const state = check.ok ? 'ready' : check.blocking ? 'blocking' : 'attention';
      return `- ${check.label}: ${state}. ${check.detail}`;
    })
    .join('\n');
}

export function buildCozyStudioSetupPrompt({
  apiBase,
  health,
  isDesktopRuntime,
  localCodexSession,
  readiness,
}: BuildCozyStudioSetupPromptArgs) {
  if (health?.runtime.portable) {
    const { folder, launcher } = health.runtime.portable;
    const backend = readiness.checks.find((check) => check.key === 'backend');
    return [
      'Help me finish setting up this portable install of Cozy Studio.',
      `- Installation folder: ${folder}`,
      `- Launcher: ${launcher} in that folder. Open it only if Studio is stopped.`,
      `- Local API: ${apiBase}`,
      `- Studio data folder: ${health.libraryDir}`,
      `- Readiness checks: backend reachable: ${renderBool(backend?.ok)}, Library ready: ${renderBool(health.checks.libraryReady)}, onboarding ready: ${renderBool(health.checks.onboardingReady)}.`,
      '',
      'Use the cozy-studio-mcp server. If it is missing, ask me to connect it from Settings > Agents.',
      'Call studio_status first. Before making changes, verify that server.origin and server.dataFolder match the local API and data folder above.',
      'Read studio_guide topic setup-and-repair. Use studio_onboarding to check that the data folder is writable and the selected provider is ready.',
      'Ask me to sign in through Studio Settings > Sign in and select the ChatGPT provider. Leave Codex app-server stopped. Do not install software or generate images without my permission.',
      'Never ask for passwords or keys. Keep Provider Secrets out of SQLite, catalog metadata, logs, screenshots, docs, and committed files.',
      'Do not delete, move, compact, or rewrite data in the Studio data folder unless I explicitly confirm it.',
      'Check readiness again and tell me what still needs my attention.',
    ].join('\n');
  }

  const projectRoot = renderValue(health?.runtime.cwd, 'Cozy Studio repository root');
  const envLocalPath = renderValue(health?.runtime.envLocalPath, '.env.local');
  const libraryDir = renderValue(health?.libraryDir, 'Studio data folder not detected yet');
  const codexCliState = health?.codexCli.available ? 'available' : 'missing';
  const codexMetadata = renderValue(health?.codexCli.version, 'not reported');
  const codexRuntimeAction = renderValue(
    health?.codexRuntime.recommendedAction,
    'Codex runtime capability not checked yet',
  );
  const codexRuntimeState = renderValue(health?.codexRuntime.status, 'unknown');
  const codexAppServerSupport = renderBool(health?.codexRuntime.appServerSupported);
  const bunMetadata = renderValue(health?.runtime.bunVersion, 'not reported');
  const appServerState = health?.appServer.running ? 'running' : 'not running';
  const localSessionState = localCodexSession?.canRunLocalJobs
    ? 'ready'
    : localCodexSession?.reason || localCodexSession?.state || 'unknown';

  return [
    `Use the repo-local skill at \`${COZY_STUDIO_SETUP_SKILL_PATH}\` to complete Cozy Studio setup.`,
    '',
    'Goal: make this checkout ready for local image generation through Studio Settings Sign in and the ChatGPT provider. Do not spend Codex app-server usage on ordinary image jobs.',
    '',
    'Current snapshot:',
    `- Project root: ${projectRoot}`,
    `- Runtime: ${isDesktopRuntime ? 'Desktop runtime' : 'Web runtime'}`,
    `- Local API: ${apiBase}`,
    `- Studio data folder: ${libraryDir}`,
    `- .env.local: ${envLocalPath} (present: ${renderBool(health?.runtime.envLocalPresent)})`,
    `- Bun runtime metadata: ${bunMetadata}`,
    `- Codex CLI: ${codexCliState}; metadata: ${codexMetadata}`,
    `- Codex Runtime Capability: ${codexRuntimeState}; app-server support: ${codexAppServerSupport}`,
    `- Codex Runtime Action: ${codexRuntimeAction}`,
    `- codex app-server: ${appServerState}`,
    `- Local Codex Session: ${localSessionState}`,
    `- Readiness stage: ${readiness.stage}`,
    `- Next action: ${readiness.nextAction ?? 'none'}`,
    '',
    'Readiness checks:',
    renderReadinessChecks(readiness),
    '',
    'Work rules:',
    '- Read AGENTS.md and README.md before editing.',
    '- Preserve dirty worktree changes you did not make.',
    '- Keep Provider Secrets out of SQLite, catalog metadata, logs, screenshots, docs, and committed files.',
    '- Do not delete, move, compact, or rewrite data in the Studio data folder unless the user explicitly confirms it.',
    '- Never silent-install Bun or Codex CLI. Recommended image login is Studio Settings Sign in, then the ChatGPT provider. `codex login` is only for an explicit Codex app-server job.',
    '- The default Studio data folder is `Library` inside the private Cozy Studio app-data folder unless STUDIO_LIBRARY_DIR is already set. Generated images go to Pictures/Cozy Studio. Do not treat Preferred Output Path as the generate destination.',
    '- Use Bun scripts from package.json and run broad checks only at closeout.',
    '- Treat Bun and Codex command output as diagnostic metadata only. Do not block setup on an exact tool release when app readiness, supported scripts, app-server support, and Local Codex Session are healthy.',
    '',
    'Setup tasks:',
    '1. Audit app readiness: git status, supported Bun scripts, Codex Runtime Doctor capability, ports, .env.local, Studio data folder, and `/api/health` when reachable.',
    '2. If the Studio data folder or Bootstrap Configuration is missing, run in-app Setup or `bun run studio:onboard` after consent. Then run or repair `bun run studio:init` if local bootstrap files or data folders are still missing; keep existing .env.local values unless they are clearly invalid.',
    '3. Verify the local backend and Codex Product Runtime with `bun run dev` or separate backend/UI commands as needed.',
    '4. Verify ChatGPT auth through Studio Settings Sign in. If login requires interactive auth, stop and give Settings Sign in. Do not run `codex login` unless the user explicitly wants the Codex app-server route.',
    '5. Leave `codex app-server` stopped for ChatGPT HTTP image jobs. Start it through the local backend only when the user selects the Codex provider, and avoid orphaned processes.',
    '6. Run closeout once: `bun run test`, `bun run check`, and `bun run build`, or report exact blockers and risk.',
    '7. Finish with changed files, commands run, current health/readiness, and remaining user-only actions.',
  ].join('\n');
}
