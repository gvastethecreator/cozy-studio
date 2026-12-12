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
- `ollama` stays on loopback and never pulls a model.
- The local model manager (`server/localModels/`) downloads only entries of its fixed catalog (pinned revision, size and SHA-256), only after the user clicks Download, into the folder the user chose. It verifies every file before use and never downloads from MCP, analysis or startup.
- `llama-server` runs on demand on `127.0.0.1` with a per-start API key, one model at a time. It sleeps after idle and stops when the module is turned off and when Cozy shuts down. It never loads while the GPU lacks room unless the user picks Analyze without waiting (`withoutWaiting`, experts on the CPU), and it never stops a Cozy job to make room. The wait and the load are `starting` progress (`engine`), not new phases. Its binary comes from the pinned llama.cpp release and is checked against the catalog SHA-256.
- OpenCode and registered ACP clients run only with negotiated image support and tools denied.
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
- Say why generation cannot start (no prompt, provider without session, too many items) before anything is sent, and disable the button with that reason as its tooltip.
- New outputs go to the Cozy workspace `Prompt Wizard`, with tags `prompt-wizard` and `generated` and the collection `Prompt Wizard`.
- If Cozy lacks something, add it to Cozy's API, not here.

## Prompting

Content (what to draw) stays separate from syntax (how to write it).

- `buildAnalysisInstructions` in `services/ai/analysisRequest.ts` is the only owner of the analysis instruction, for every scope (`full`, `element`, `transferable_style`, `comparison`, and the chat scopes `question`, `compose` and `variations`). Do not add a second composer, router or template registry. Format instructions come from `services/promptStrategies.ts`.
- Language: text a person reads follows Cozy's language (`getLanguage()`, English by default). Every prompt, every transferable style field and the tags are English.
- Report contract v3 (`domain/analysis/schema.ts`): `transferableStyle` has eight fields. A v2 report reads without the retired sections (`stripRetiredVisualAnalysisFields`), and its four missing style fields stay empty and pending, never filled with generic text. `contracts.test.ts` fails when a schema goes over 90 % of `MAX_ANALYSIS_SCHEMA_BYTES`.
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
- `BatchGenerateBar.tsx` is the only batch control, for prompts and pieces, and the session's one image-provider control (`useSessionProvider()` in `store/cozyStore.ts`; cards show it). Do not add a second batch button or provider picker.
- One image is a batch of one: every generation goes through `generateBatch`, and the analyzed image reaches Cozy only through `cozyGeneration.importReference(media)`. A batch saves its receipts in one `patchSession` per session before sending and one with the answers.
- `hooks/useCozyBatch.ts` (mounted by the bar) is the only receipt monitor. It reads a batch when Cozy's event channel reports a job or image of it, once on subscribe, reconnect or a new receipt. No timer polling.
- A Cozy Library reference keeps `media.catalogImageId`. Do not encode it in `storageUrl`.
- Viewer, comparison, jobs, toasts and language are Cozy's (`ImageCarousel`, `ImageComparison`, Jobs queue, `ToastContainer`, `lib/i18n`). Do not rebuild them here. The trash of projects and sessions is the Wizard's own `TrashView.tsx` (Cozy's `TrashModal` holds images, not sessions). Texts go through Cozy's `t()`, from `packages/prompt-wizard/i18n/<area>.{en,es}.ts`, which load with the module (`components/prompt-wizard/module.ts`). Add a key to `lib/i18n/{en,es}.ts` only when Cozy's shell shows it without the module. Styles go in `styles.css`, which also loads with the module; `theme.css` keeps only the Tailwind tokens.

## Wizard Chat

- One chat turn is one `/visual/analyze` call with scope `question`, `compose` or `variations`, built by `buildAnalysisInstructions` and checked by the same validator. Only `compose` may run without an image. Only the first image chip goes with a turn. User words, history and source prompts are quoted as data.
- The reply is `{say, cards[]}`: answer and prompt cards. Copy, Save, Use in Create and Variations are UI buttons; the model never returns actions.
- Styles go to the agent by name only (`styleNames`); the prompts leave the look to them. Use in Create applies them by id (`<packId>:<presetId>`) with `requestStudioOpen({ kind: 'style' })`. Never copy a style's text into a prompt.
- Chat model rule: a text-only Claude Code turn uses `claudeChatModel`/`claudeChatEffort` (default Sonnet at the account's effort; Haiku is the faster option); a turn with an image, including reports and bounded analyses, uses `claudeModel`/`claudeEffort` through `claudeAnalysisModel` (default Sonnet at the account's effort). `chatProviderId` falls back to `analysisProviderId`; manual exchange is never a chat agent.
- ChatGPT is a chat-only agent over Studio's HTTP transport (`ChatgptChatAccess`, injected by Cozy). Before a turn the server checks the usage window: `chatgpt_usage_exhausted` (429), `chatgpt_credits_stopped` (409) or `chatgpt_credits_confirmation_required` (409), each with a `usage` detail. Credits are spent only after the user confirms that turn (`confirmCredits`).
- Chats, turns and the saved prompts shelf live in the library (schema 5: `chats`, `chat_turns`, `saved_prompts`, owned by `server/local/chatShelf.ts`), through `POST /library` operations. No new routes. `catalog.source` reads what a Library image was made with, by id, for variations. A variation opens Create with the image's recipe and the new prompt (`requestStudioOpen({ kind: 'variation' })`).
- `PromptArchiveView.tsx` is the shelf: session prompts plus saved prompts from the chat, the Library, workflows and by hand. A session's own copy (`source.kind: 'session'`) is not listed twice.
- Wizard Chat and the running report choose a `WizardMascot` state from their existing signals. Keep `WIZARD_MASCOT_STATES` and the chat hook stable. Each pose stays still with reduced motion. The standalone hat icon never animates.

## Local library and agent tools

- SQLite (`bun:sqlite`, `server/local/`) is the shared library for the browser and the `wizard_*` MCP tools. There is no IndexedDB source, no migration offer and no storage fallback.
- Images are catalog ids. Receipts keep `batchId`, `jobIds`, `catalogImageIds` and `cozyWorkspaceId`; thumbnails are read by id. There are no local copies of Cozy images.
  - The session image is `media.catalogImageId`; the server reads its bytes by id through the catalog Cozy injects (`server/local/cozyCatalog.ts`). An uploaded or pasted image enters the catalog first, through Cozy's reference import (`POST /v1/references`), into the Library workspace `Prompt Wizard`. A Library image never moves.
  - Analysis sends a `VisualAnalysisCall` (an image id, no bytes). The route reads the bytes with `readSessionImage` and Cozy's `analysisCopy` makes the 1568 px copy the agent receives. Manual exchange and `wizard_compose_request` pack the Library image.
  - The session keeps its own analysis agent (`analysisProviderId`) and image provider (`imageProviderId`), saved with `patchSession`. Settings keep only the defaults.
  - Only sessions migrated from v3 without a catalog id keep their bytes, in the `images` table (`media.imageId`). Nothing new is written there.
- `LibraryError(code, reason, params)` carries a `reason` key with an English text (`server/local/errors.ts`). The route sends `reason` and `params`; the UI translates `promptWizard.library.error.<reason>`. A reason without a translation shows the English text. Do not write UI language in server messages.
- The one-time schema step in `LocalLibrary.open()` backs up the file and checks the copy before it changes anything.
- The Cozy Organizer moved to its own code extension (ADR 0016). An older library file may still hold an `organizer_plans` table. Never drop or change it: Studio's host migrator copies those rows to the extension.
- `wizard_*` tools are declared in `packages/shared/src/studioMcp.ts`; Cozy's `apps/local-server/src/mcpRoutes.ts` runs them through `runTool` of `server/index.ts`, only while the module is on. They use the same validated operations as the UI (`server/local/operations.ts`). No arbitrary paths, commands or credentials. Generation uses `studio_generate`. `wizard_save_prompts` only adds prompts; it never replaces a stored one.

## Docs that must stay in sync

If analysis, prompt-format or storage logic changes, update:

1. `docs/prompt-wizard/PRD.md`
2. `types/ai.ts` (or the owning type file)
3. this file, when a rule changes

## Toolchain

Cozy's: Bun, `oxfmt`/`oxlint`, Tabler icons, Vitest. Do not add a second bundler or package manager.
