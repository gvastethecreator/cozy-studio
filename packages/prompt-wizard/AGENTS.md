# AGENTS.md — Prompt Wizard

Hard rules for any agent that changes `packages/prompt-wizard`. The root `AGENTS.md` and Cozy's own rules also apply.

## Analysis

- Image analysis uses the local registry in `domain/analysis/providers.ts`. The explicit default is `claude-code`.
- Claude Code runs only with the user's claude.ai subscription. No API key. Do not set `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST`: with it, the CLI reports the subscription as signed out.
- Claude Code's model (`--model`) and effort (`--effort`) come from the request; the allowed values are `CLAUDE_CODE_MODELS` and `CLAUDE_CODE_EFFORTS` in `domain/analysis/providers.ts`.
- Every analysis byte limit and deadline lives in `domain/analysis/limits.ts`, which has no imports. The process, the route and the browser derive their deadlines from `analysisDeadlines()`. Do not add a separate timeout constant.
- The route answers failures with a code from `ANALYSIS_ROUTE_ERROR_CODES` (`domain/analysis/contracts.ts`) and an English detail. The UI translates the code. Logs carry the code and phase times, never image content.
- The module is optional and starts off (ADR 0011). Cozy reaches the server only through `server/index.ts` (`createPromptWizardServer`), loaded lazily, and the UI only through `components/prompt-wizard/module.ts`.
- Codex uses Cozy's own executable and doctor (`resolveCodexExecutable`, `codexRuntimeDoctor`), injected from `appFactory.ts`. This package imports nothing from `apps/`. There is no Codex pin and no `@openai/codex*` dependency.
- `ollama` stays on loopback and never pulls a model. OpenCode and registered ACP clients run only with negotiated image support and tools denied.
- Manual exchange is its own option in the agent selector.
- A failed agent never switches to another agent. A stored `gemini`, `grok` or `antigravity` selection becomes `claude-code`.
- Detection is not authentication or a successful run.
- Status labels in `domain/analysis/providers.ts` take Cozy's translator (`providerStatusLabel(capability, t)`). The domain holds no UI text.
- `lighting.direction_deg`: 0 = from the camera, 90 = frame right, 180 = behind the subject, 270 = frame left. The agent instruction (`services/ai/analysisRequest.ts`) and `LightDiagram.tsx` MUST agree.
- The analysis output schema goes on Claude Code's argv. It MUST stay under `MAX_ANALYSIS_SCHEMA_BYTES` (20 KiB, in `domain/analysis/limits.ts`; tested on Windows argv); `server/visual/providers.test.ts` checks it. A new field must pay for itself.
- `session.measured` is written only by the browser measure (`lib/measure/`), never by an agent.

## Generation

- Image generation goes through Cozy only: `services/cozyGeneration.ts` over `services/studio-api/{jobs,catalog,workspaces,providers}.ts`. Cozy owns provider credentials and image jobs.
- Do not add a browser model SDK, a second model picker or an API-key control.
- Persist the request and its `requestId` before submitting. Reuse that id after an uncertain response.
- New outputs go to the Cozy workspace `Prompt Wizard`, with tags `prompt-wizard` and `generated` and the collection `Prompt Wizard`.
- If Cozy lacks something, add it to Cozy's API, not here.

## Prompting

Content (what to draw) stays separate from syntax (how to write it).

- `prompting/composer`: `PromptComposer` owns system instructions. Inject `FormatInstruction` from the user's Natural vs Structured selection.
- `services/promptStrategies.ts`:
  - Natural language MUST include "Do NOT use command-line parameters". It MUST forbid Markdown code blocks in the final string unless the request is JSON.
  - Midjourney MUST include `--v` and `--ar` matching the input image aspect ratio.
  - Video: generator families (cinematic prose, shot script, one motion sentence). Four parts: anchor, action, camera, rhythm. No audio, no negative prompt and no seconds in the text; duration is separate data. Only active generators; no Sora.
    - Generators live only in `domain/video/generators.ts`; templates live only in `services/strategies/video.ts`, one per family.
    - Every intensity keeps its text and ordered `shots[{ id, action, camera, energy 0–1 }]`, never seconds. Camera tags are only for MiniMax-H3, when the user turns them on.
- When `enableHighFidelity` is true, the system prompt MUST filter slop tokens such as "masterpiece", "4k" and "trending on artstation". It MUST prefer physical description ("35mm lens", "subsurface scattering") over emotional language.

## Components

- `MediaUploader.tsx` accepts still images only and MUST resize client-side to a 2560 px max dimension.
- `ImageGeneratorCard.tsx` edits the prompt and hands generation to Cozy. Every result uses it, Video results too (they open on the Video tab).
- `BatchGenerateBar.tsx` is the only batch control, for prompts and pieces. It also follows the receipts of pieces. Do not add a second batch button.
- A Cozy Library reference keeps `media.catalogImageId`. Do not encode it in `storageUrl`.
- Viewer, comparison, jobs, toasts, trash and language are Cozy's (`ImageCarousel`, `ImageComparison`, Jobs queue, `ToastContainer`, `TrashModal`, `lib/i18n`). Do not rebuild them here. Texts go through Cozy's `t()`, from `packages/prompt-wizard/i18n/<area>.{en,es}.ts`, which load with the module (`components/prompt-wizard/module.ts`). Add a key to `lib/i18n/{en,es}.ts` only when Cozy's shell shows it without the module. Styles go in `styles.css`, which also loads with the module; `theme.css` keeps only the Tailwind tokens.

## Local library and agent tools

- SQLite (`bun:sqlite`, `server/local/`) is the shared library for the browser and the `wizard_*` MCP tools. There is no IndexedDB source, no migration offer and no storage fallback.
- Images are catalog ids. Receipts keep `batchId`, `jobIds`, `catalogImageIds` and `cozyWorkspaceId`; thumbnails are read by id. There are no local copies of Cozy images.
- The one-time schema step in `LocalLibrary.open()` backs up the file and checks the copy before it changes anything.
- `wizard_*` tools are declared in `packages/shared/src/studioMcp.ts`; Cozy's `apps/local-server/src/mcpRoutes.ts` runs them through `runTool` of `server/index.ts`, only while the module is on. They use the same validated operations as the UI (`server/local/operations.ts`). No arbitrary paths, commands or credentials. Generation uses `studio_generate`.

## Docs that must stay in sync

If analysis, prompt-format or storage logic changes, update:

1. `docs/prompt-wizard/PRD.md`
2. `types/ai.ts` (or the owning type file)
3. this file, when a rule changes

## Toolchain

Cozy's: Bun, `oxfmt`/`oxlint`, iconoir icons, Vitest. Do not add a second bundler or package manager.
