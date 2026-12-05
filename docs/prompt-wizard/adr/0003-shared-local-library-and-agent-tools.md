# ADR 0003: Shared local library and agent tools

Date: 2026-10-10. Rewritten 2026-12-04.

Status: accepted.

## Decision

Cozy's server serves the Prompt Wizard routes and the SQLite library (`%LOCALAPPDATA%\Prompt Wizard\library.sqlite`). SQLite holds projects, sessions, trash and preferences for the browser and for MCP.

The `wizard_*` tools are part of Cozy's MCP. Definitions are in `packages/shared/src/studioMcp.ts` and handlers in `apps/local-server/src/mcpRoutes.ts`, over the same validated operations as the UI. Status and projects are `read`. Create, attach, compose and save are `organize`. There is no second MCP server. Tools expose ids and bounded image content, never paths, shell or credentials. A saved report must match the requested session, image and schema.

A shared provider registry records transport and observed capability. Detection does not prove login, quota or a valid report.

A one-time schema step in `LocalLibrary.open()` copies the file, checks the copy, then removes retired data and moves discarded agent ids to `claude-code`. Writes need the current version. Deletes leave tombstones.

## Consequences

Browser and agents share one library. Cozy generation and credentials stay in Cozy; `studio_generate` replaces any wizard-specific generation tool.
