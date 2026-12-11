# Product requirements — Prompt Wizard

Prompt Wizard is a Cozy Studio app for visual creators. A reference image becomes a technical report and reusable prompts. Cozy generates the images. It runs as a Studio tab (`#prompt-wizard`) and as its own page (`prompt-wizard.html`, `bun run prompt-wizard`) on the same Cozy server. Rules for agents that change it: `packages/prompt-wizard/AGENTS.md`.

Prompt Wizard is an optional workflow module (ADR 0011). It starts off, unless its library already exists. The user turns it on in Settings → Styles & workflows → Workflow modules. With the module off, Cozy hides its tab, its Library menu item, its drop zone and its Settings section, and loads none of its code, texts or styles. Its routes and `wizard_*` tools answer 404. Its library stays on disk and can still be erased from the module's row in Settings.

Local-first means the user owns projects, images, reports and job receipts. It does not mean cloud models run offline: a request goes through the agent the user selects, and that agent keeps its own login.

## Users

- Visual creator: style consistency across generations.
- Developer: UI screenshots to React/Tailwind code.

## Requirements

### Workspaces

Isolated workspaces by color and context. The only mode is the image Analyzer. Video analysis, director, laboratory and extractor modes are removed.

### Analysis input

- The uploader accepts still images only and resizes client-side to a 2560 px max dimension. The upload then enters Cozy's Library through Cozy's reference import (`POST /api/prompt-wizard/v1/references`): WebP, at most 2048 px, tagged `imported reference`, in the Library workspace `Prompt Wizard` (created when missing). An upload whose bytes are already in the Library reuses that entry and leaves it in its own workspace.
- A Library selection sent to the Wizard asks first: it shows the image count and the agent, opens one session per image and analyzes them one at a time (`store/analysisQueue.ts`), at most 20 per batch. A single image sent from the Library or Create only opens its session.
- Every session image is a catalog id in `media.catalogImageId`. A reference taken from Cozy's Library (menu or drop) keeps its own id. It is a link, not a copy. If the image leaves the Library, the session says so and keeps its report and pieces.
- The browser names the image by id. The server reads the bytes from the catalog and accepts JPEG, PNG, WebP and GIF, with an 8 MiB decoded ceiling for what the agent receives. The browser never sends image bytes, a file path or a client command.
- The report extracts lighting, camera, materials, palettes, scene graph, characters and prompts, in the same run:
  - Technical sheet fields: light direction (0° from the camera, 90° frame right, 180° behind the subject, 270° frame left) and elevation in degrees, equivalent lens, aperture, camera angle and framing, and composition (rule, focal points, guide lines in 0–1000), each with its confidence. The "Artwork Study" preset reads technique and materials.
  - `elements[]`: one prompt per piece (character, object, background, texture), with an optional `box_2d`. Pieces the user adds or that already have images survive a new analysis.
  - `transferableStyle`: eight fields rewritten to work on other images: color, light, camera, materials, aesthetic, subject treatment, atmosphere and rendering. `domain/analysis/styleDraft.ts` turns it into a Cozy style draft for Cozy's style editor; nothing is saved without the editor. The last four fields are marked as suggested. A report without them leaves them empty and pending, never filled with generic text.
- Language: the text a person reads (titles, observations, explanations) follows Cozy's language. Every prompt, every style field and the tags are English, because generators read English.
- Observations are kept apart from estimates and suggestions. Focal length, sensor, film stock, IOR and light temperature are not presented as measured from pixels.
- The browser measures the session image once (`lib/measure/`, a worker over a 256 px copy): palette with real area and a 32-bin luma histogram in `session.measured`. Only measured data is "measured"; everything from the agent is "estimated".

### Analysis agents

The agent choice is separate from prompt syntax and from the image provider. The local registry (`domain/analysis/providers.ts`) holds the agents:

| Agent           | Path                        | Requirement                                                                             |
| --------------- | --------------------------- | --------------------------------------------------------------------------------------- |
| Claude Code     | Automatic. Explicit default | Native CLI with the user's claude.ai subscription. No API key                           |
| Codex           | Automatic                   | Cozy's Codex executable and doctor                                                      |
| OpenCode / ACP  | Automatic                   | Negotiated image support, tools denied                                                  |
| Ollama          | Automatic, local            | Ollama on `127.0.0.1:11434` with an installed vision model. The app never pulls a model |
| Local model     | Automatic, local            | Qwen4 on `llama-server`, installed from the local model manager (ADR 0006)              |
| Manual exchange | Own option                  | A ZIP out, a report back                                                                |

- The browser calls `/api/prompt-wizard/v1/visual/*` through Cozy's `request()`, under Cozy's local API guard, with the header `X-Requested-With: PromptWizard`. The server runs the analysis; the package imports nothing from `apps/`.
- The request carries its schema options (`options`, video target included) and a `scope`. `full` asks for the whole report. `element` (one piece's prompt), `transferable_style` (the eight style fields) and `comparison` (the differences between a result and its reference, plus a corrected prompt) are bounded analyses with their own short instruction and a small schema. A `comparison` carries two images by id: the result in `image` and the reference in `referenceImage` (no other scope carries one); each agent receives the result first. The server rebuilds the schema from the scope and `options` and refuses a schema that differs. A new analysis replaces the prompts of the previous one that the user did not edit, favorite, generate from or compare; those stay.
- When Claude Code runs with the account's own model, Cozy's log names the model that the CLI reports.
- Claude Code takes an optional model (`sonnet`, `opus`, `fable`, `haiku`) and effort (`low` to `max`) from Prompt Wizard's Settings. Unset, the model is Sonnet; "Account default" means the account's own model and effort. A session can choose its own agent without changing the default in Settings; the session keeps that choice (`session.analysisProviderId`).
- Limits and deadlines live in one file, `domain/analysis/limits.ts`: image 8 MiB, instruction 64 000 characters, schema on Claude Code's argv 20 KiB. Each agent has its own deadline (Claude Code and Ollama 480 s, others 300 s). The route and the browser add a margin over it. A retry after a timeout can ask for less effort or more time (up to 600 s) for that attempt only.
- While an agent runs, Cozy's event channel carries `prompt_wizard.analysis_progress` (`starting`, `thinking`, `writing`, with the elapsed time; `starting` also gives the bytes the agent receives). The screen shows the phase and the time. Library writes from the UI or the `wizard_*` tools send `prompt_wizard.library_changed`, and open tabs reload once.
- The local model manager (Settings → Prompt Wizard → Local model) checks the hardware, downloads the pinned catalog files after a click, or registers files the user already has without copying them. `llama-server` starts with the first local analysis on `127.0.0.1`, sleeps after idle, and stops on Free the GPU, when the module is turned off and when Cozy shuts down. Without room on the GPU, the analysis waits and says why (`starting` progress carries `engine`: `waiting_gpu`, `waiting_comfy` or `loading`); the user can cancel or choose Analyze without waiting (`withoutWaiting`, local model only), which runs the experts on the CPU.
- A failed analysis answers with a code (`analysis_timeout`, `analysis_busy`, `client_auth_required`, `image_missing`, `image_too_large`, and so on), an English detail and `retryable`. The screen shows the cause from the code. Cozy's log keeps the code and the time per phase, never image content.
- Every result passes one bounded validator (2 MiB ceiling) before it becomes an analysis result. Invalid or truncated output is not published.
- A failed agent never switches to another. Detection, protocol negotiation and a completed run are separate states. A stored `gemini`, `grok` or `antigravity` selection becomes `claude-code`.
- Manual exchange binds `schemaVersion`, `requestId` and the image SHA-256 to the report. Import checks them against the original session. The same exchange imports once. The request contract is version 3. A version 2 package still imports, and its report is read without the retired sections (`harmony`, `temporal`, `actors`, `keywords`, `replication_guide`); a package prepared with version 1 asks for a new package. Stored sessions are normalized the same way when they are read.
- The destination session is captured before analysis. Deletion, cancel, timeout or replacement stops a stale result from being published.

### Generation

- Generation goes through Cozy's studio API (`services/cozyGeneration.ts`). Cozy owns provider credentials and image jobs. Prompt Wizard has no model SDK and no second picker.
- Each session keeps its image provider (`session.imageProviderId`), chosen in the batch bar; a new session starts with the last one used.
- Google uses the image model configured in Cozy Settings. The model is recorded in each request, and Nano Banana 3 offers its native 8K size and extended ratios. Older models keep their own size and ratio limits.
- The reference is imported once; the request is saved with its `requestId` before submit. A retry reuses the same request.
- Outputs go to the Cozy workspace `Prompt Wizard`, with tags `prompt-wizard` and `generated` and the collection `Prompt Wizard`.
- Viewer, comparison, jobs, toasts and trash are Cozy's.
- Batches: one bar at the bottom of the analysis view, "Generate N of each", over the selected prompts and the pieces checked in Elements. There is no second batch button. `planBatch` shows Cozy's plan first (`/api/jobs/batches/plan`, no spend); `generateBatch` saves one receipt per item before sending and reuses its identity after an uncertain answer. Each image is recorded on its prompt or piece.
- "Compare with the reference" opens Cozy's `ImageComparison`. "Open in Create" sends the prompt and the references to Create.
- Every result uses the same prompt card. A result in the Video format opens on its Video tab and says that Cozy makes still images (its first frame). The Video tab shows the three intensities, the shot timeline (energy as height, no seconds), copy, save to Prompts and a ZIP (image and `.txt`).

### Prompt writing

- `buildAnalysisInstructions` (`services/ai/analysisRequest.ts`) is the only owner of the analysis instruction. Format instructions apply to each prompt.
- Natural language prompts forbid command-line parameters and Markdown code blocks (JSON requests excepted). Midjourney prompts include `--v` and an `--ar` matching the reference.
- With high fidelity on, generic quality tokens are filtered and physical description is preferred.
- Video prompts from an image use three generator families (cinematic prose, shot script, one motion sentence) with anchor, action, camera and rhythm, in three intensities. No audio, no negative prompt, no seconds in the text, no Sora.
  - The research behind the families, with its sources, is `video-families.md`.
  - The "Video" format replaces "Video Director". The target generator (`domain/video/generators.ts`) sets the family: Veo 3.1, Runway Gen-4.5, Kling 3.0, Luma Ray 3.2 and Pika (prose); Wan 3.0, Seedance 2.0 and MiniMax-H3 (shots); Grok Imagine 1.5 (one sentence). MiniMax-H3 can add `[pan] [zoom] [static]` tags.
  - Each prompt stores `contentVideo`: family, generator, compatible generators, the optional duration as separate data, and per intensity the text, the anchor and ordered `shots[{ id, action, camera, energy 0–1 }]` without seconds. Prose and one-sentence takes have one shot.
  - Older sessions: "Video Director" becomes "Video" with the prose family; a plain-text video prompt is kept as `legacyVideoText` and asks to analyze again.

### Wizard Chat

- A chat panel beside any Studio view (the hat in the header) and a Chat tab on the Wizard page. It opens with context chips from where it was called: the Library selection, an image's menu or viewer ("Ask the Wizard", "Variations"), Create's prompt, or a saved prompt. Up to 8 image chips; only the first goes with a turn.
- Quick chips choose the task: Ask (a question about the image, scope `question`), Prompts (`compose`, with or without an image), Variations (`variations`, one deliberate change per card on an axis) and Video. Free text asks the image when there is one and composes otherwise.
- Prompts and Variations return the number of prompts the user's message asks for ("one prompt", "5 variations", "dos prompts"), 3 when it names none, at most 8 (the chat's card limit).
- The Wizard answers in cards: answers, and prompts with Copy, Save, Use in Create and, for variations, a Variation that opens Create with the original's recipe and only the prompt swapped. Styles are chips; the agent gets their names and the prompts leave the look to them.
- Chat agents: every analysis agent except manual exchange (a Claude Code text turn uses the chat model, default Sonnet at the account's effort; Haiku is the faster option), plus ChatGPT (chat only, through Studio's sign-in). ChatGPT checks its usage window first; when the window is used up, Studio asks before a turn may spend credits, and never spends them after the user stops credits.
- Chats belong to a project or to none, keep their turns, and appear on the project's dashboard. Deleting a chat is permanent.
- The mascot in the panel header shows the chat state (idle, thinking, answering, needs you, error and others) as one still frame each; animation comes later.

### Library and agent tools

- One SQLite library (`%LOCALAPPDATA%\Prompt Wizard\library.sqlite`) holds workspaces, trash, preferences and reports for the browser and for MCP. There is no IndexedDB source and no storage fallback.
- Images are not copied. The session image is a catalog id; the server reads its bytes by id for analysis and `wizard_compose_request`. Only sessions migrated from schema 3 without a catalog id keep the bytes they had (`images` table); nothing new is written there. Receipts keep `batchId`, `jobIds`, `catalogImageIds` and `cozyWorkspaceId`; thumbnails are read from the Cozy catalog by id.
- Writes require the current version. Session ids and deletion tombstones stop lost reports and revived deletions. Backup import is one transaction.
- Library schema 3 removes the Extractor and Video Director leftovers (`spatialData`, textures, motion intensity, the four video presets) after the usual backup and readback.
- Library schema 4 keeps each session in its own row with its own version, after the same backup and readback. `session.save` writes one session and `session.patch` changes parts of it (receipts too) in one transaction, so a checkbox writes one session, not the project.
- Each session keeps the prompts saved on purpose (`promptArchive`: piece prompts, video takes, edited prompts) with tags.
- Library schema 5 adds the chats (`chats`, `chat_turns`) and the saved prompts shelf (`saved_prompts`), after the usual backup and readback; session archives are copied to the shelf once. The Prompts view is the shelf: session prompts and saved prompts in one list, with search, tags, a source filter (session, chat, Library, workflow, by hand) and this project or all projects; Use in Create, Send to Wizard, and Delete for saved prompts.
- The `wizard_*` tools sit in Cozy's MCP: `wizard_status` and `wizard_projects` (read); `wizard_create_project`, `wizard_create_session`, `wizard_attach_image`, `wizard_compose_request` and `wizard_save_report` (organize). `wizard_compose_request` also builds one chat turn (`scope`); `wizard_variation_context`, `wizard_prompts` and `wizard_chats` read, and `wizard_save_prompts` adds prompts to the shelf. The page tool `page_open_wizard_chat` opens the chat with context. They share the UI's validated operations. `wizard_attach_image` takes a catalog id; an agent imports a new image first with `studio_import_reference`. Saved reports must match the session, image and schema. Generation uses `studio_generate`.

### Cozy Organizer

The Cozy Organizer is no longer part of Prompt Wizard. It moved to the Cozy Organizer code extension (ADR 0016), with its own view and its `organizer_*` MCP tools. Prompt Wizard has no Organizer routes, tools or analysis scope. Its library keeps the old `organizer_plans` rows until Studio copies them to the extension.

## Non-functional

- Opening and editing local work needs no account. The service binds to loopback.
- Credentials stay in each agent's own account or in Cozy. Provider API variables are stripped before a local client starts.
- Claude gets image bytes on standard input with tools and MCP disabled. This is not an OS sandbox. Claude Code starts without a host-managed provider variable, so it uses the user's own claude.ai login.
- An automatic analysis sends the agent a copy of the image with its long side at most 1568 px (WebP q85), made on the server by Cozy. The Library image keeps its size; manual exchange packs the Library image.
- Dialogs manage focus and Escape. Motion respects `prefers-reduced-motion`.
- Cozy's toolchain: Bun, Vite+, React 19, Tailwind 4, `oxfmt`/`oxlint`.

## Out of scope

Grok and Antigravity agents, repository review with Codex, Monster cloud, video analysis and generation, cloud sync, a desktop installer.
