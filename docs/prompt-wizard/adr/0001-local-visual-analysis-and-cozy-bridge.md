# ADR 0001: Provider-neutral visual analysis

Date: 2026-10-09. Rewritten 2026-12-04 for the Cozy monorepo.

Status: accepted. ADRs 0002 to 0005 extend it.

## Context

Visual analysis was tied to one browser model. The user wants to analyze with the clients installed on the machine (Claude Code, Codex, OpenCode, Ollama) and to generate through Cozy, which already owns provider credentials, durable image jobs and the catalog.

## Decision

1. One versioned `VisualAnalysisRequest`, one JSON schema and one runtime validator. One builder owns the instruction (`PromptComposer` at first; `buildAnalysisInstructions` now). Output is data until it validates.
2. The browser calls `/api/prompt-wizard/v1/visual/*` on Cozy's server with the same-origin session. It names the session image by catalog id, never by path, and sends no commands; the server reads the bytes from Cozy's catalog. There is no second service and no pairing code.
3. Automatic analysis exists only where an implemented image route exists. Other clients use manual exchange, bound to the image digest and request id. Subscription logins are not mapped to API keys.
4. Generation goes through Cozy's studio API. The request is saved with its id before submit, so a retry keeps its identity.
5. Async results are bound to their original session and cancel cleanly.

## Consequences

The report and UI do not depend on one model's response shape. Each client owns its login. The local adapter is not an OS sandbox. Digest and schema checks prove correspondence and structure, not model identity or visual accuracy.
