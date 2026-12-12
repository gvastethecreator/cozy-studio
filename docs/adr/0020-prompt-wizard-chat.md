# ADR 0020: Prompt Wizard chat, saved prompts and prompt service

## Status

Accepted (2026-12-11). Extends the Prompt Wizard module (`packages/prompt-wizard/AGENTS.md`) and touches [ADR 0016](0016-code-extensions.md) (the Wizard moves to a code extension later) and [ADR 0019](0019-workflow-extensions.md) (workflows ask for prompts through a Studio service).

Phase 1 (chat, saved prompts, variations, styles) is being built. The prompt service is phase 3; the move to a code extension is phase 4.

## Context

The Wizard turns one image into a long report. Users also want to ask a short question about an image, get prompts from an idea or from styles, make variations of a Library image, and keep good prompts. Workflows such as a storyboard want prompts per scene without building their own agent runner.

The module already has one instruction owner (`buildAnalysisInstructions`), one validator, a schema rebuilt by the route from the request, one analysis slot and an agent registry. A chat must not add a second composer, a second router or agent sessions that only some agents support.

## Decision

### One chat, the same analysis path

- A **Wizard Chat** is a list of turns kept in the Wizard library, inside a project. Each turn is one bounded run on `/api/prompt-wizard/v1/visual/analyze`, with one of three new scopes: `question` (ask about an image), `compose` (prompts from words, styles or a Create prompt) and `variations` (variants of a Library image, each naming the axis it changes).
- `compose` is the only scope that may run without an image.
- The three scopes share one reply schema: `{ say, cards[] }`, at most 8 cards. A card is `prompt` (text and format: natural, Midjourney or video) or `answer` (a titled observation). A natural or Midjourney prompt describes one single still image, with no camera moves or cuts; only a video prompt describes motion. Actions (Copy, Save, Use in Create, Generate, Make it a style, Full breakdown) are buttons the chat adds; the model never returns an action, so a reply cannot start one.
- `buildAnalysisInstructions` builds every turn. The user's words, the history and source prompts enter as quoted data. Studio sends the last turns trimmed to a budget in `limits.ts`; no agent keeps a session, so every agent works the same way.
- The chat shares the one analysis slot. A turn waits behind a running analysis and never cancels it.

### Chat model rule

A turn without an image uses the agent's fast text model; a turn with an image uses the analysis model and effort. On Claude Code the chat default is Sonnet at the account's effort, changeable in Settings (`claudeChatModel`, `claudeChatEffort`). Settings offers Haiku as the faster option. In a blind eval Sonnet wrote the most faithful prompts and Haiku answered in about half the time. A local model is a free fallback, not the default. The analysis model, used by every turn with an image, defaults to Sonnet as well (`claudeModel`); a saved empty choice keeps the account default.

### ChatGPT as a chat agent

- ChatGPT is a chat-only agent (`chatgpt`, transport `studio-http`). It is never offered for the full report.
- Studio injects the access: its sign-in, its usage read and its HTTP call (`createChatgptTextAuthoring`). The Wizard package holds no credential and imports nothing from `apps/`.
- Before every turn the Wizard reads a fresh usage state and applies the user's setting "When the ChatGPT window is used up": an exhausted account stops the turn (`chatgpt_usage_exhausted`); credits with `stop` stop it (`chatgpt_credits_stopped`); credits with `ask`, and an unknown state, wait for a per-turn confirmation (`chatgpt_credits_confirmation_required`); credits with `use` run. An unknown state asks here, unlike image jobs, because a chat turn is cheap to retry and nothing in the chat may spend credits unseen.
- A blocked or failed turn never switches agent.

### Saved prompts

A **Saved Prompt** is a row in the Wizard library (`saved_prompts`): text, format, style ids, tags, source and use dates. Library schema 5 copies the existing per-session `promptArchive` entries into it after the usual checked backup; nothing is deleted. The Prompts view becomes this one list.

### Prompt service (phase 3)

Studio will expose the **Prompt Service** through `ctx.prompts.write` and `host.prompts.write` with the `prompts.request` permission. It runs only inside a user action, uses the Wizard's chat agent, saves its prompts with source `workflow:<recipeId>`, and answers `prompt_service_unavailable` when the Wizard is off.

Extension API 1.6.0 shipped the ComfyUI launcher. Assign the Prompt Service its own minor version when it ships and record it in the [Extension API changelog](../../packages/shared/src/extensionApi/CHANGELOG.md). Extensions that request prompts must require that version or later.

## Consequences

- No new analysis routes: chat turns reuse `/visual/analyze`; chats, turns and saved prompts are library operations on the existing `/library` route, so the `wizard_*` MCP tools use the same operations.
- Each new scope's schema stays under 90% of the Claude Code argv limit, like the existing scopes.
- ChatGPT strict JSON schemas cannot carry length keywords; the Wizard strips them for ChatGPT and its validator bounds the reply.
- The mascot (an animated cup with the folded-tip hat) is a separate item; the chat exposes a `WizardMascot` component with one still frame per state for it to fill.
