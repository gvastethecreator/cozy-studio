# ADR 0005: Unification in Cozy

Date: 2026-12-05.

Status: accepted. Closes the unification of Prompt Wizard into this repository. ADRs 0001 to 0004 hold the technical contracts; this one records the product decisions and where they landed.

## Context

Prompt Wizard started as its own repository with its own server, its own copies of Cozy's images and its own browser storage. The user wanted one codebase, one set of images, and an app that costs nothing for people who never use it.

## Decision

1. **One home.** The code lives in `packages/prompt-wizard`. The standalone repository is archived with a README that points here. There is no second server: `prompt-wizard.html` and `bun run prompt-wizard` run on Cozy's server.
2. **Optional module.** Prompt Wizard is a workflow module (ADR 0011). It starts off on a new install and on if its library already exists. Off, it loads no code, texts or styles; its routes answer 404 and its MCP tools are unlisted. Turning it off keeps the library; a separate action erases it after a checked backup.
3. **Library and images.** The Wizard keeps its own SQLite library (schema 4, one row per session). Images are Cozy catalog ids, never copies. An upload enters Cozy's Library once, in the workspace `Prompt Wizard`. IndexedDB and its migration are gone; there was nothing to carry over.
4. **Direct calls.** The package calls Cozy's studio services and the injected catalog. The HTTP and MCP gateway is for external agents. The `wizard_*` tools live in Cozy's MCP over the same validated operations as the UI.
5. **Agents.** Analysis goes through a local registry. Claude Code uses the claude.ai subscription only, with no API key. Codex is Cozy's own executable and doctor, with no pin. Ollama stays on loopback and never pulls a model; local model work (Qwen) is postponed (lifted by ADR 0006). Manual exchange is its own option. A failed agent never switches to another. Grok, Antigravity and repository review with Codex are dropped.
6. **Dropped.** Video analysis, director and laboratory modes, the extractor, the gallery and the Monster cloud are removed, with their data.
7. **Report contract v3.** The report carries a technical sheet, pieces (`elements[]` with `box_2d`), eight transferable style fields and video takes. Browser measures (palette area, luma histogram) are kept apart from the agent's estimates. One builder, `buildAnalysisInstructions`, owns the instruction for every scope.
8. **Video prompts.** Generated from an image, in three families (cinematic prose, shot script, one motion sentence), four parts (anchor, action, camera, rhythm) and three intensities. No audio, no negative prompt and no seconds in the text. Only active generators; no Sora. Research: `../video-families.md`.
9. **Style from an analysis.** An analysis opens Cozy's style editor with a draft; the user saves it there. The analyzed image is the style's reference.
10. **Generation.** Only through Cozy's jobs, with the request saved before it is sent. Results go to the workspace `Prompt Wizard` with tags `prompt-wizard` and `generated`.
11. **Commits and history.** Work landed in Cozy as local commits grouped by topic, on `main`, without push or branches. The old repository's useful notes moved to Cozy's ignored `.scratch/`; its evidence went to a ZIP outside the repository.

## Consequences

Users who never turn the module on pay nothing for it. A Library image deleted in Cozy shows as missing in a session, which keeps its report. The old repository stays readable as history and receives no changes.
