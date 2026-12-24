---
name: cozy-studio-setup
description: 'Cozy Studio setup and onboarding. Use for first run or a welcome-screen setup handoff.'
---

# Cozy Studio Setup

Use when a user asks to make this repo ready for first run, or when the welcome
screen provides a setup handoff prompt.

This procedure initializes a source checkout. If the application folder contains
`portable.json`, use the root launcher and `PORTABLE.txt` instead; the portable
bundle includes Bun and can start without `.env.local`. For MCP startup or update
repair, read `skills/cozy-studio-mcp/references/setup-and-repair.md`.

To move an existing 0.3.0 install to 1.0.0, follow the agent checklist in `docs/UPGRADING.md`. Do not
run this setup over it.

## Objective

Bring a Cozy Studio checkout to a runnable local state:

- dependencies installed and repo scripts runnable
- `.env.local` bootstrap present and sane
- Studio data folder initialized outside the repo
- SQLite migrations applied and the Default workspace created
- requested image route ready; ordinary image jobs use ChatGPT after Studio Settings Sign in
- UI and backend start cleanly
- Codex CLI and `codex app-server` only when the user explicitly wants the Codex provider
- closeout checks run once

Reuse explicit route instructions or confirmed user choices already in the task.
A stored Codex setting alone does not request the Codex app-server route.

## Onboarding loop

The first screen of the setup guide copies this skill as the Setup Prompt
(`COZY_STUDIO_SETUP_SKILL_PATH` in `lib/onboardingSetupPrompt.ts`). Keep that
ownership. Do not move the prompt body into the renderer.

The setup guide has five steps: Library, Make images, Styles, Workflows and Agents. Only the
Library is required. `studio_onboarding` and `settings.onboardingProgress` show which steps the
user did or skipped. The steps are the user's own actions; do not write the progress for them.

The loop is detect, consent, mutate, re-validate:

1. Missing Bun: open <https://bun.sh/docs/installation>. Never silent-install Bun.
2. Studio data folder or Bootstrap Configuration missing: **Create my Library** in the setup
   guide, or `bun run studio:onboard --setup`. A setup request authorizes these ordinary setup
   steps; reuse that consent.
3. ChatGPT login missing: the user signs in from the Make images step or Studio Settings, and
   keeps the ChatGPT provider. Login is not bundled. Codex CLI is not required for this path.
4. Codex route explicitly requested and Codex CLI missing: open <https://github.com/openai/codex>.
   Never silent-install Codex. Run `codex login` only when the user explicitly wants the
   Codex app-server route.
5. Codex route explicitly requested, and Codex Product Runtime is not ready: start app-server
   through the local backend. ChatGPT HTTP setup does not start app-server; preserve
   any existing session unless its shutdown is authorized.
6. Ready: Open Studio.

The Setup Prompt works with any coding agent; it does not need Codex CLI.
`bun run studio:onboard --ask-codex` still opens Codex with it.

The default Studio data folder is `Library` inside the private Cozy Studio app-data
folder (`%LOCALAPPDATA%\Cozy Studio` on Windows). `docs/PLATFORMS.md` lists the macOS
and Linux paths. Existing `STUDIO_LIBRARY_DIR` is kept. Do not auto-migrate an older
data folder. Each workspace's Library is its images, tags and collections, not a
separate disk folder. A folder in Settings → Library → Bring in images is an import source, not the generation destination.
New generations go to Pictures/Cozy Studio, or the images folder chosen in onboarding.
The current naming template and an example are in `docs/USER_GUIDE.md` and Settings → Folders & names; preserve the configured template.

## Safety

- Preserve dirty worktree changes you did not make.
- Never commit or print Provider Secret values.
- Do not store Provider Secrets in SQLite, catalog metadata, logs,
  screenshots, docs, or committed files.
- Do not delete, move, compact, or rewrite Studio data or Library images unless the user
  explicitly confirms that destructive operation.
- Keep generated images, SQLite files, transcripts, logs, local outputs, and
  `.env.local` uncommitted.

## Required Context

Before changing repo files, read:

1. `AGENTS.md`
2. `README.md`

Read `docs/TROUBLESHOOTING.md` for a setup failure. For product UI/runtime changes,
follow `AGENTS.md` and `docs/ARCHITECTURE.md` to identify the affected onboarding
flow; load only its needed components and hooks.

## Setup Workflow

1. Inspect current state.
   - Confirm the selected Cozy Studio checkout before running commands. Repo paths
     below are relative to that checkout, not the installed skill folder.
   - `git status --short`
   - Bun can run repo scripts. Collect tool metadata only when it helps diagnosis.
   - Check existing processes and configured ports before starting services. Reuse a healthy instance.
   - For an explicitly requested Codex provider: Codex Runtime Doctor, selected executable, and app-server support. These do not block ChatGPT HTTP setup.
   - Check whether `.env.local` exists without printing secret values.
   - inspect `package.json` scripts

2. Initialize local bootstrap.
   - Run `bun install` only when dependencies are missing or stale enough to
     block scripts. Never silent-install Bun or Codex CLI.
   - In a non-interactive shell with setup already authorized, use `bun run studio:onboard --setup --yes`. Without consent stop before setup.
   - In a terminal prefer `bun run studio:onboard --setup` (or in-app Setup) when the probe says
     the Studio data folder or Bootstrap Configuration is missing and setup is authorized.
   - Run `bun run studio:init` when `.env.local`, Studio data folders,
     SQLite state or the Default workspace are missing after that.
   - Keep existing `.env.local` values unless they are invalid. If editing is
     needed, preserve user-specific paths and never add secrets.

3. Verify local runtime.
   - Start with `bun run dev` for full local stack when possible.
   - Use `bun run dev:server` and `bun run dev:ui` separately only when that
     makes diagnosis clearer. The server then needs the address of the UI in
     `STUDIO_UI_ORIGIN`; `bun run dev` sets it.
   - Check `GET /api/health` and `/api/onboarding/probe`, and open the UI. Default ports are UI `17222` and API `17223`; read configured overrides without printing secrets.
   - MCP access defaults to Read only. The checkout registers the server as `cozy-studio-mcp` in `.mcp.json`, `.cursor/mcp.json`, and `.grok/config.toml`. When connected, read the mode from `studio_status` and leave it unchanged for setup. `studio_onboarding` reports readiness, sign-in state and the setup guide steps, and `studio_available_extensions` shows whether a default starter pack installed. Report the mode and Settings → Agents → Agent access (MCP). For generation or cancellation, follow `skills/cozy-studio-mcp/SKILL.md`; missing write access is a user action in Settings.
   - Check `/api/codex/session` only for an explicitly requested Codex provider.
   - Use `/api/app-server/start` to start `codex app-server`
     only for an explicitly requested Codex provider when backend health says app-server is down. ChatGPT HTTP setup does not start app-server or shut down an existing session without authority.
   - If ChatGPT auth is missing, ask the user to Sign in from Studio Settings and
     keep provider readiness pending. Continue independent initialization and
     read-only checks. Do not run `codex login` or start app-server unless the user
     explicitly wants the Codex route. Do not fake readiness.

4. Diagnose failures.
   - For missing Codex CLI on the requested Codex route, report the PATH/install issue and exact failed command.
   - Do not block on an exact Bun or Codex release when app readiness
     and supported scripts are healthy. App-server support and Local Codex Session apply only to the Codex route.
   - For occupied ports, identify conflicting ports from `.env.local` and
     suggest safe alternative values.
   - For Studio data folder failures, fix missing folders via `bun run studio:init`
     or report permissions/path blockers.
   - For provider-secret checks, report only configured/missing/invalid state
     and source names, never values.

5. Close out once.
   - For setup without source edits, report fresh health, onboarding, sign-in state, and UI evidence. Generating an image spends provider usage and is not a setup probe.
   - For source edits, select the affected checks from `AGENTS.md`; broad product changes use `bun run validate` once.
   - For frontend onboarding changes, run visual verification in browser before
     claiming done.

## Report Format

End with:

- changed files
- setup actions performed
- commands run and pass or fail result
- current readiness summary from `/api/health` and `/api/onboarding/probe`; include `/api/codex/session` only for the requested Codex route. Include the MCP access mode and Settings → Agents → Agent access (MCP)
- any remaining user-only actions, such as Studio Settings Sign in. Mention interactive `codex login` only when the Codex app-server route was requested.
