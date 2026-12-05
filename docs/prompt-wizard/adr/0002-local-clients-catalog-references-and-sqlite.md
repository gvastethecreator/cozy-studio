# ADR 0002: Local clients, catalog references and SQLite

Date: 2026-10-09. Rewritten 2026-12-04.

Status: accepted. Replaces the Codex pin, the local copies of Cozy images and IndexedDB storage from the original decision.

## Decision

1. Claude Code, Codex and Ollama are automatic once the doctor confirms version, image input and tool limits. Codex uses the executable and doctor that Cozy already has. There is no pinned version and no `@openai/codex*` package here.
2. Claude Code runs only with the claude.ai subscription. Ollama stays on loopback and never pulls a model. OpenCode and registered ACP clients run with negotiated image support and tools denied.
3. Grok and Antigravity are dropped. A stored selection of either (or `gemini`) becomes `claude-code`. A failed client never switches to another.
4. Cozy images are referenced by catalog id. Prompt Wizard does not copy their bytes. Receipts keep `batchId`, `jobIds`, `catalogImageIds` and `cozyWorkspaceId`, and thumbnails are read by id.
5. SQLite (`bun:sqlite`) is the only store. IndexedDB is not a source, and there is no import offer.

## Consequences

Cozy must be running to show thumbnails, which is true wherever Prompt Wizard runs. A catalog image deleted in Cozy shows as missing. One Codex runtime serves the whole app.
