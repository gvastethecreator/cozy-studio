# Cozy Studio agent rules

This file is for agents that work in this repo. Start with `git status --short` and preserve unrelated work. Before you change a named domain concept or a product boundary, read the relevant `CONTEXT.md` entries and the relevant section of `docs/ARCHITECTURE.md`.

GitHub Issues and Project `#8` are the task tracker; do not introduce a second `tasks.json` tracker.

## Setup

If the user asks for setup, getting started, first run, or onboarding, or if the checkout is not initialized, follow `skills/cozy-studio-setup/SKILL.md` before ad hoc commands.

That skill owns initialization, provider-specific readiness, and runtime checks. A setup request authorizes the ordinary setup steps. Reuse a healthy running instance; preserve existing paths and data. Missing ChatGPT sign-in requires the user's action in Studio Settings, not a switch to the Codex provider.

## Image jobs

Use the ChatGPT provider after Studio Settings Sign in. Do not start `codex app-server` or select the Codex provider for ordinary image jobs. Codex app-server jobs create Codex turns and spend Codex usage. ChatGPT HTTP does not create those turns. It can still hit its own HTTP usage limit. It is not a separate subscription. When its usage window is used up, jobs can spend the account's ChatGPT credits, which cost money; check the usage state before generating. In the Studio UI, if Settings still has the Codex provider selected, switch the next image job to ChatGPT before generating. For MCP generation, follow **Plan before you spend** in `skills/cozy-studio-mcp/SKILL.md`.

## Commands

Use Bun scripts. `package.json` and `scripts/tooling-task.ts` define the commands; `docs/TOOLING.md` explains gate selection. Select affected checks at integration. Do not run an aggregate and its included checks twice.

```bash
bun run test
bun run check
bun run build
bun run validate:fast
bun run validate
bun run validate:release
```

For focused unit tests:

```bash
bun run test -- path/to/test.ts
```

Format only your own files: `bunx vp fmt <paths>`. `bun run fmt` rewrites every file, other threads' lines included, and `npx oxfmt` ignores the repo config. Check the diff afterwards.

For docs and skills, run `bun run docs:check` and validate changed skill packages. `validate:fast` is a fixed unit subset plus server typecheck; it does not select tests from the diff.

If `rg` fails on Windows in this checkout, use PowerShell `Get-ChildItem` and `Select-String`.

## Safety

- Never delete, move, or rewrite Studio Library data unless the user asks for that action.
- Do not operate on arbitrary paths. Register or import External Output Sources first.
- Do not store Provider Secret values in SQLite, catalog metadata, logs, screenshots, or docs.
- Do not commit `.env.local`, generated images, SQLite DBs, transcripts, logs, or local output folders.
- Preserve dirty worktree changes that you did not make.
- Never print secrets.

## Code

- Shared domain contracts belong in `packages/shared/src`.
- Frontend backend calls go through `services/studio-api/` or `services/studioEventSource.ts`.
- Backend provider execution belongs behind provider adapters, not route handlers.
- Job kinds must describe provider-independent tasks.
- Provider-specific options belong in provider settings or input, not generic task names.
- Every user feature has an agent path. When you add or change an API route, an editable setting or a tool, update the agent surface in the same change: the MCP tool in `packages/shared/src/studioMcp.ts` and `apps/local-server/src/mcpRoutes.ts`, its row in `docs/agents/mcp.md`, the `skills/cozy-studio-mcp/` reference that teaches it, and the WebMCP page tools in `lib/webMcp.ts` when the page offers the action. If agents must not use the feature, add the route or setting to `docs/agents/agent-surface.json` with the reason. `bun run check` and `bun run docs:check` fail until one of the two is done.
- Default to no new test. Extend one existing case only for a meaningful uncovered failure. Import test APIs from `vitest`; `vitest.config.ts` owns test configuration.
- Keep the legacy workspace snapshot shape export-only. Durable and UI image truth is Catalog Entry.

## Interface quality

Every interface change, however small, must meet the detail level of the ComfyUI status widget (`components/shell/ComfyStatusPill.tsx`, `components/comfy/comfyParts.tsx`). Read [Design](docs/DESIGN.md) first.

- The surface says what it is: its real icon, a title and its state.
- Values sit in aligned label and value rows. One main action is clear; the others are secondary, or icons with tooltips.
- Design every state: off, loading, running, empty, busy and failed, with the fix beside the reason.
- Show only essential text and put explanations in tooltips. Nothing is cut off, in English or Spanish, at desktop or narrow width.
- It looks right in both themes, moves softly, and has a reduced-motion fallback.
- Reuse the existing parts and match the neighbouring views.
- Before you report, look at a 2x picture of each state you changed and correct what falls short.

## Agent skills

Read [skill ownership and loading](docs/agents/skills.md) when selecting, updating, or installing a project skill. Keep contributor guidance portable; local ecosystem links must not replace the tracked skill sources.

### Runtime tools

To operate a running Studio through the `cozy-studio-mcp` server (settings, Library organization, generation, styles and packs, maintenance, errors), follow the router `skills/cozy-studio-mcp/SKILL.md`.

### Issue tracker

GitHub Issues and Project `#8` hold live state. `.scratch/` holds synchronized local mirrors. See `docs/agents/issue-tracker.md`.

### Triage labels

Use `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, or `wontfix` for triage. See `docs/agents/triage-labels.md`.

### Domain docs

This repository uses one product context. Read the root `CONTEXT.md` and relevant `docs/adr/` entries when they exist. See `docs/agents/domain.md`.

### Style content and catalog agnosticism

Cozy Studio is strictly agnostic of any style-pack catalog (ADR 0011).

- Style packs, presets, cards, curation, editorial collections, category display names, pack icons, themes, ordering, and pack-specific data live in the private `cozy-styles-dev` repository next to this checkout (and released packs in `cozy-styles`). For curation, read `../cozy-styles-dev/curation/agent-kit/START-HERE.md`.
- Never add, reference, or name concrete style packs, catalog pack IDs (`pack_XX`, `cozy.pack-XX`), editorial collections, pack categories, or private projects anywhere in `cozy-studio` — not in production code, not in tests, not in docs, and not in commit messages.
- All pack presentation and collection taxonomy must travel declaratively inside each installed Cozy Extension (`extension.json`, `preview.json`, `index.json`). Studio owns only the generic extension/collection engine and the user's own personal scopes (`my_styles`, `favorites`, `recent`, `workspace_styles`).
- Tests in `cozy-studio` must use synthetic fixture IDs (such as `example.pack-a` or `fixture_pack_a`) and generic fixture names, never real catalog packs or private project names.

## Commits

Every commit message is public: the full history ships to the public repository with each release.

- Use Conventional Commits, always with a scope: `type(scope): summary`, for example `feat(comfy): …`, `fix(providers): …` or `docs(release): add release process`. Types: `feat`, `fix`, `perf`, `refactor`, `style`, `test`, `docs`, `build`, `ci`, `chore`.
- Write the summary in English, in the imperative and in lowercase, in about 72 characters or fewer.
- When the change is not obvious, add a body that explains what changes for the user and why.
- Make one logical change per commit. Do not commit WIP, "fix stuff" or other placeholder commits on `main`; squash them first.
- Never mention other projects or products as inspiration or comparison ("like X", "copied from Y", "make it work like Z"), in messages, comments or docs.
- Never mention unreleased content from private repositories (in-development style packs and curation from `cozy-styles-dev`), private plans or their ticket IDs (such as `W123`), internal codenames, secrets, keys, local paths or personal data.

Before each release, the [pre-publish audit](docs/RELEASING.md#pre-publish-audit) checks every new commit message and diff against these rules.

## Releases and remotes

`origin` is the private `cozy-studio-dev` repository and receives all daily work; `public` is the public `cozy-studio` repository and receives only releases. Follow [Releasing](docs/RELEASING.md).

- Push day-to-day work only to `origin`. A plain `git push` from `main` goes there.
- Never push, tag, force-push or publish anything to `public` without the owner's explicit approval for that step.
- Do not push `v*` tags to `origin`; they start the release workflow.
- Use `git fetch public --no-tags` until the one-time history replacement in [Releasing](docs/RELEASING.md#first-release-one-time-history-replacement).

## Closeout

Do not claim completion without fresh command output. For broad product changes, run the main gate once:

```bash
bun run validate
```

It includes tests, check, and build. For bounded changes, use the affected checks above. Report changed files, evidence, skipped checks and reasons, and remaining limits. If a gate cannot run, report the exact command, the failure or blocker, and the risk. Commits require consent after diff review; push, branch changes, worktrees, and publication require explicit authority.
