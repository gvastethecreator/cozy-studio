# Product requirements — Prompt Wizard

Prompt Wizard is a Cozy Studio app for visual creators. A reference image becomes a technical report and reusable prompts. Cozy generates the images. It runs as a Studio tab (`#prompt-wizard`) and as its own page (`prompt-wizard.html`, `bun run prompt-wizard`) on the same Cozy server. Rules for agents that change it: `packages/prompt-wizard/AGENTS.md`.

Local-first means the user owns projects, images, reports and job receipts. It does not mean cloud models run offline: a request goes through the agent the user selects, and that agent keeps its own login.

## Users

- Visual creator: style consistency across generations.
- Developer: UI screenshots to React/Tailwind code.

## Requirements

### Workspaces

Isolated workspaces by color and context. The only mode is the image Analyzer. Video analysis, director, laboratory and extractor modes are removed.

### Analysis input

- The uploader accepts still images only and resizes client-side to a 2560 px max dimension.
- The request accepts JPEG, PNG, WebP and GIF bytes, with an 8 MiB decoded ceiling. The browser never sends a file path or a client command.
- The report extracts lighting, camera, materials, palettes, scene graph, characters, textures and prompts.
- Observations are kept apart from estimates and suggestions. Focal length, sensor, film stock, IOR and light temperature are not presented as measured from pixels.

### Analysis agents

The agent choice is separate from prompt syntax and from the image provider. The local registry (`domain/analysis/providers.ts`) holds the agents:

| Agent | Path | Requirement |
| --- | --- | --- |
| Claude Code | Automatic. Explicit default | Native CLI with the user's claude.ai subscription. No API key |
| Codex | Automatic | Cozy's Codex executable and doctor |
| OpenCode / ACP | Automatic | Negotiated image support, tools denied |
| Ollama | Automatic, local | Ollama on `127.0.0.1:11434` with an installed vision model. The app never pulls a model |
| Manual exchange | Own option | A ZIP out, a report back |

- The browser calls `/api/prompt-wizard/v1/visual/*` with Cozy's same-origin session. The server runs the analysis; the package imports nothing from `apps/`.
- Every result passes one bounded validator (2 MiB ceiling) before it becomes an analysis result. Invalid or truncated output is not published.
- A failed agent never switches to another. Detection, protocol negotiation and a completed run are separate states. A stored `gemini`, `grok` or `antigravity` selection becomes `claude-code`.
- Manual exchange binds `schemaVersion`, `requestId` and the image SHA-256 to the report. Import checks them against the original session. The same exchange imports once.
- The destination session is captured before analysis. Deletion, cancel, timeout or replacement stops a stale result from being published.

### Generation

- Generation goes through Cozy's studio API (`services/cozyGeneration.ts`). Cozy owns provider credentials and image jobs. Prompt Wizard has no model SDK and no second picker.
- The reference is imported once; the request is saved with its `requestId` before submit. A retry reuses the same request.
- Outputs go to the Cozy workspace `Prompt Wizard`, with tags `prompt-wizard` and `generated` and the collection `Prompt Wizard`.
- Viewer, comparison, jobs, toasts and trash are Cozy's.

### Prompt writing

- `PromptComposer` owns the system instructions. Format instructions apply to each prompt.
- Natural language prompts forbid command-line parameters and Markdown code blocks (JSON requests excepted). Midjourney prompts include `--v` and an `--ar` matching the reference.
- With high fidelity on, generic quality tokens are filtered and physical description is preferred.
- Video prompts from an image use three generator families (cinematic prose, shot script, one motion sentence) with anchor, action, camera and rhythm, in three intensities. No audio, no negative prompt, no seconds in the text, no Sora.

### Library and agent tools

- One SQLite library (`%LOCALAPPDATA%\Prompt Wizard\library.sqlite`) holds workspaces, trash, preferences and reports for the browser and for MCP. There is no IndexedDB source and no storage fallback.
- Images are not copied. Receipts keep `batchId`, `jobIds`, `catalogImageIds` and `cozyWorkspaceId`; thumbnails are read from the Cozy catalog by id.
- Writes require the current version. Session ids and deletion tombstones stop lost reports and revived deletions. Backup import is one transaction.
- The `wizard_*` tools sit in Cozy's MCP: `wizard_status` and `wizard_projects` (read); `wizard_create_project`, `wizard_create_session`, `wizard_attach_image`, `wizard_compose_request` and `wizard_save_report` (organize). They share the UI's validated operations. Saved reports must match the session, image and schema. Generation uses `studio_generate`.

## Non-functional

- Opening and editing local work needs no account. The service binds to loopback.
- Credentials stay in each agent's own account or in Cozy. Provider API variables are stripped before a local client starts.
- Claude gets image bytes on standard input with tools and MCP disabled. This is not an OS sandbox.
- Dialogs manage focus and Escape. Motion respects `prefers-reduced-motion`.
- Cozy's toolchain: Bun, Vite+, React 19, Tailwind 4, `oxfmt`/`oxlint`.

## Out of scope

Grok and Antigravity agents, repository review with Codex, Monster cloud, video analysis and generation, cloud sync, a desktop installer.
