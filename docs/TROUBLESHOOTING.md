# Troubleshooting

Start with the fast diagnostics. Then find your symptom below. Each section gives the check and the fix. Provider setup steps are in the [user guide](USER_GUIDE.md#providers).

Paths that start with `.studio/` are inside the Studio data folder, not in the checkout. [Platform support](PLATFORMS.md#default-paths) lists its location on each OS.

The terminal commands below assume a source checkout. For a portable ZIP, use the [root launcher for your OS](PLATFORMS.md#start), **Help → Set up Cozy Studio** and **Settings → Maintenance** for diagnostics. No global Bun installation is needed. If the browser does not open, use the URL printed by the launcher.

## Fast diagnostics

1. Run `bun run studio:onboard --probe` or use **Help → Set up Cozy Studio**.
2. Run `bun run studio:init` when the Bootstrap Configuration or the Studio data folder still needs repair.
3. Use the running Studio instance if there is one. If none is running, start the UI and backend with `bun run dev`.
4. Run `bun run providers:preflight` to check built-in providers. For your own server, expand its row in **Settings → Providers** and choose **Test connection**. Use `bun run runtime:doctor` only for the Codex route.
5. Open `http://localhost:17223/api/health` (or your configured API port).

## Setup and data folder

### First run is not finished

Open **Help → Set up Cozy Studio → Make images → Sign in with ChatGPT**, or choose **Sign in** on the ChatGPT row in **Settings → Providers**. Codex CLI, its login and app-server matter only when you choose the Codex route.

To run setup from a terminal:

```bash
bun run studio:onboard --probe
bun run studio:onboard --setup
```

Mutating steps need an explicit yes. On a TTY the command asks `[y/N]`. Agents that already have user authority can pass `--yes`. A no leaves the disk unchanged.

### The Studio data folder is in the wrong location

In a source checkout, the default Studio data folder is `Library` inside the private Cozy Studio app-data folder (`%LOCALAPPDATA%\Cozy Studio` on Windows). To keep or choose another folder, set an absolute path in `.env.local`. For example, on Windows:

```env
STUDIO_LIBRARY_DIR=D:\Cozy Studio Library
```

On macOS or Linux, use an absolute path for that OS, such as `/Users/you/Cozy Studio Data` or `/home/you/Cozy Studio Data`. Then run `bun run studio:init`. Studio keeps an existing `STUDIO_LIBRARY_DIR`. Selecting a new folder does not copy or move the old data. If you moved the data folder yourself, set the new path: Studio updates the paths in its database at the next start.

Portable ZIPs default to `Cozy Studio Library` beside `app/`. Keep that data outside `app/` so updates can replace the app safely. See [paths and overrides](PLATFORMS.md#default-paths) for all launch modes.

### Studio asks which folder to use

Studio cannot tell on its own which data folder to use: most often it found a copy while the original is still there. Compare the number of images and the last change, then choose. If one folder is nearly empty, it was probably created at the old path after a move with 0.3.0: choose the folder with your images. Studio writes to neither folder until you choose. See [move or copy a Studio data folder](PLATFORMS.md#move-or-copy-a-studio-data-folder).

If Studio says that image files are missing, copy them into the folder and select **Check again**. If it says that the original folder is not available, connect its drive or restore it and select **Check again**. If it says that it could not update the data folder, fix the reason shown (often a read-only file or a full disk) and try again. Your images are not changed.

Studio remembers **Keep using the original**. To get the question back, close Studio and delete `.studio/state/library-location.json` in the copy.

If you write an old `STUDIO_LIBRARY_DIR` line back into `.env.local` to start an empty folder there, Studio may ignore it and open the folder beside `app`. Delete `.studio/state/retired-path-line.json` in that folder, or choose the new folder in Studio setup.

### Studio stays on "updating your data folder"

A large Library can take several minutes to back up and update. Keep the Studio window open; you can close the page. If Studio was closed in the middle, start it again: the database is unchanged until the update finishes. If the page says that Studio did not start, look at the Studio window and `.studio/logs/studio.log` in the data folder.

### New images are not in the folder I expected

A folder in Bring in images is an import source, not the generation destination. Generate writes to the images folder chosen in onboarding or Settings → Folders & names, which defaults to the OS Pictures folder plus `Cozy Studio`. A new destination applies to new jobs; existing files do not move.

### A provider check fails next to saved settings

A failed provider diagnostic can show beside settings that loaded or saved correctly. It does not mean that the settings write failed: when a change cannot be saved, a notice says so and the old value comes back.

## ChatGPT

### ChatGPT HTTP generation is rejected

A connected session only confirms authentication. The job diagnostics name the cause: exhausted quota, a temporary rate limit, an expired session, missing access or a service failure. They keep a sanitized provider message and `Retry-After` when the provider sends it. A generic HTTP 429 or "rate limit" message is a temporary limit, not proof that the subscription is exhausted.

Studio does not switch a failed job to another provider. If a submission was interrupted or its result is uncertain, the job goes to review. Inspect it before you generate again.

### ChatGPT sign-in expired and the queue is paused

Symptoms: a notice says the ChatGPT sign-in expired or was rejected, and Jobs shows the queued ChatGPT jobs as "Sign in to ChatGPT again in Settings to resume".

When ChatGPT rejects the session, Studio stops sending ChatGPT jobs. The job that got the rejection goes back to the queue with its siblings; none of them fails, and the rejected request used no usage. Sign in again in Settings → Providers. The paused jobs then start on their own. Other providers keep running. A Studio restart forgets the pause: the first ChatGPT job that gets a rejection pauses the queue again.

## Codex route

These problems affect only the Codex provider. They do not block an authenticated ChatGPT connection.

### `codex` is missing or does not respond

Symptoms: `codexCli.available: false`, and jobs that use the Codex provider do not start.

Make sure that the selected CLI path and `PATH` are correct. Restart the terminal after you install Codex. Then run:

```bash
bun run runtime:doctor
```

The doctor reports the selected executable, CLI metadata, app-server support and the recommended action. It does not print secrets. A changed version string alone is not a setup failure.

### Studio stopped working after a Codex update

Symptoms: a checkout that worked before the update no longer starts jobs, `app-server` fails to bind, or Runtime Doctor reports a path inside `node_modules/.../vendor`.

1. Stop the old `bun run dev` process and start it again. Managed shutdown closes the UI, the backend and the owned `codex app-server` process tree.
2. Run `bun run runtime:doctor`. Make sure that it selects a supported desktop, npm, Bun or PATH launcher with `app-server` capability.
3. Open `http://localhost:17223/api/health`. `checks.onboardingReady` is true when the Studio data folder is ready and either Studio ChatGPT Sign in or Codex CLI + app-server + Local Codex Session is ready.
4. If you set `STUDIO_CODEX_CLI_PATH` or `CODEX_CLI_PATH`, point it at a stable launcher. Never pin a release-specific vendor path.

### An old `codex` install is selected

Symptoms: jobs fail with WebSocket connection errors, `runtime:doctor` reports `codex_cli_legacy`, and health shows `codexRuntime.status: blocked`. The selected CLI does not have `codex app-server`.

A common Windows case: `C:\Users\<you>\AppData\Roaming\npm\codex.cmd` points to an unrelated old npm package named `codex`, and OpenAI Codex is missing or later in `PATH`. The setup UI shows the selected executable, the failing command, the top candidates and repair commands that you can copy.

```bash
npm uninstall -g codex
codex login
bun run runtime:doctor
```

If Codex is still missing after you remove the old shim, install or update the current OpenAI Codex CLI through its supported channel. Then run `bun run runtime:doctor` again and restart `bun run dev:server`.

### `codex app-server` is not available

Symptoms: the backend starts but generations do not progress, and `appServer.running: false`.

Make sure that app-server support is present, the Codex session is signed in and the WebSocket port is free.

### Codex session expired

Symptoms: Codex CLI exists, but jobs fail with permission or authorization errors.

Run `codex login`, complete its ChatGPT authentication, and restart the Studio runtime if necessary. Studio's ChatGPT provider signs in separately through Settings → Providers. That sign-in does not repair a Codex CLI session.

If the selected route is unavailable, Studio blocks the job and shows the setup action for that route. It does not switch accounts silently.

### Codex usage is exhausted

Luna Reserve belongs to the signed-in Codex app-server session. When the regular Codex usage is exhausted, select `GPT-Reserve` and a reasoning mode such as `MAX`. For ordinary image jobs, use the ChatGPT provider instead. The [user guide](USER_GUIDE.md#chatgpt-recommended) explains how the two routes use your plan.

## Grok Imagine is missing or blocked

Symptoms: the Grok Settings card shows `not_configured`, or Grok jobs fail before they run.

```bash
grok version
grok models
bun run providers:preflight -- --provider=grok
```

The preflight must report `canAttempt=true`. If it does not, sign in with xAI from Studio Settings or set `XAI_API_KEY` in `.env.local`. For a compatible CLI earlier than Grok Build 2.0, check its local sign-in with `grok login`.

- **HTTP 403 after a successful xAI sign-in.** Some SuperGrok tiers lack access to API image generation. Studio can switch to a ready CLI after a confirmed entitlement rejection. If the outcome of an HTTP request is uncertain, Studio puts the job in Needs review for you to inspect.
- **CLI 2.x is installed.** Its native Imagine tools and result format still need verification. Use xAI HTTP for image generation. For agent access to Studio, see [Grok Build MCP](mcp/contract.md#grok-build).
- **The wrong binary is selected.** Check the executable reported by preflight. Set `STUDIO_GROK_CLI_PATH` to a compatible native Grok executable and restart the backend.
- **A stored model is rejected:** HTTP generation uses `grok-imagine-image-2.0` unless `GROK_IMAGE_MODEL` or Settings store a current `grok-imagine-*` ID. If the stored model is not in the `grok models` list, Studio rejects the job before it is queued.

Studio also rejects these Grok jobs before they are queued:

- unresolved remote references
- source files outside the Studio data folder that the job captured
- more than five CLI source images or three HTTP edit source images
- unsupported explicit aspect ratios
- output counts other than one

Import the reference into the Library, or choose a supported ratio (`1:1`, `16:9`, `9:16`, `4:3` or `3:4`), and retry. The Generate dock names the same blocks.

## Google Nano Banana is missing or blocked

Symptoms: the Google Settings card shows `not_configured`, Sign in cannot start, or Studio rejects a Google job before it runs.

```bash
bun run providers:preflight -- --provider=google
```

The preflight names the missing field without showing its value. For the fastest setup, paste a Gemini API key from Google AI Studio directly into **Settings → Providers → Google** (Studio verifies it live before saving). If you use the optional **Google Cloud OAuth (Advanced)** path, make sure the Generative Language API is turned on in your Cloud project and check the steps in the [user guide](USER_GUIDE.md#google-nano-banana-untested).

- **An old model override fails:** remove a `gemini-2.5-flash-image` override and retry.
- **The browser cannot return to Studio after Google sign-in:** the callback uses `127.0.0.1` on a temporary port. Allow local loopback traffic, cancel the pending sign-in and retry. A state mismatch closes that sign-in.

Studio does not reuse credentials from Antigravity, Gemini CLI, a browser profile or another token store.

## Antigravity is missing or blocked

Symptoms: the Antigravity Settings card shows `not_configured`, or the job fails before the CLI starts.

```bash
agy --version
agy models
bun run providers:preflight -- --provider=antigravity
```

Studio needs a current CLI with the headless stream, sandbox, model and permission controls. If `agy models` reports an authentication error, click **Sign in with Antigravity** in Studio Settings (or run `agy acp --login`), finish Google authentication, and click **Refresh status**. Set `STUDIO_ANTIGRAVITY_CLI_PATH` to an absolute native executable path only when normal discovery selects the wrong binary.

Edit sources must already be inside the Studio data folder that the job captured. A ready preflight proves the CLI, login, flags and model discovery. It does not prove image credits or account access; only a live generation does.

## Startup

### Only the UI is running

Symptoms: the page says “Studio can't reach its local server”. It reconnects automatically when the server is ready.

Use `bun run dev`. To run `dev:server` and `dev:ui` in parallel, first set `STUDIO_UI_ORIGIN` for the server to the address of the UI, for example `STUDIO_UI_ORIGIN=http://127.0.0.1:17222` in `.env.local`. Without it, the server answers that UI with `Forbidden origin`. For custom ports, set `VITE_STUDIO_API_BASE` to the backend URL and pass the UI port to `bun run dev:ui --port <port>`.

### The UI starts slowly

Symptoms: `bun run dev` prints "Studio UI at … is still starting; the server keeps running."

`bun run dev` starts the backend and the Vite UI together. On a busy machine Vite can need most of a minute. The launcher prints that note after 10 seconds and a second note if the UI still does not answer after 60 seconds, but it never stops the backend for a slow UI. Jobs and agents keep working. Reload the page when Vite answers. After an update restart, the page reloads by itself once the UI answers. Only a UI process that exits stops `bun run dev`. For daily use without Vite, run `bun run studio` ([platform support](PLATFORMS.md#start)).

### Studio does not start after an update

Symptoms: startup stops with "Studio did not update the database".

Before Studio changes the database for a new version, it keeps a copy of the old database in `.studio/state/pre-migration/` inside your Studio data folder (the newest 3 copies). If that copy cannot be written, Studio does not update the database and does not start. Free disk space or fix access to that folder, then start Studio again. If Studio still does not start, stop it and ask for help before you replace any file.

### Studio 0.3.0 does not update to 1.0.0

Symptoms: a Git checkout says that local commits differ from the update target, or `git pull` refuses to merge unrelated histories.

Neither one changes your files. A portable install updates from Settings, except to the beta: 0.3.0 does not offer a prerelease, so install 1.0.0-beta.2 by hand. Follow the [upgrade guide](UPGRADING.md).

### Studio says a newer Studio updated the database

An older Studio is opening data that a newer one already updated. Studio does not change it. Start the newer version, or restore the backup from before the update.

### Studio does not open an older database

Symptoms: startup stops with "Studio cannot open the database … it has schema version N" (N is 19 or lower), or "it has no schema version".

This version of Studio opens databases with schema versions 20 through 50. An older database can come from an earlier checkout or backup. Studio did not change it. To keep its data, stop Studio, then open the database once in [Studio v0.2.0](https://github.com/gvastethecreator/cozy-studio/releases/tag/v0.2.0) (the release ZIP for your platform; set `STUDIO_LIBRARY_DIR` in its `.env.local` to that Studio data folder). Studio v0.2.0 updates the database. Then stop it and open the data folder in this Studio again. Keep the database and its `-wal` and `-shm` files together while you move or copy them.

For a portable update, start through the root launcher. If the new server fails before readiness, the launcher restores the previous app and keeps `app.failed` for review; it does not restore the database. Keep the recovery folders when an update reports a blocked cleanup. [Portable update recovery](PLATFORMS.md#releases-and-updates) explains the protected paths and recovery copies.

### Ports are busy

If the portable launcher finds Studio running with the same Library, it opens that instance. If another program owns the port, the launcher shows the new address.

For `bun run studio`, an occupied port stops startup. Use the existing Studio if it serves your Library. Otherwise stop your own server or set `STUDIO_SERVER_PORT` to a free port before starting Studio.

For `bun run dev`, set `STUDIO_UI_PORT` in `.env.local` if the UI port is busy. The launcher looks for a free backend port starting at `STUDIO_SERVER_PORT`. Use `STUDIO_CODEX_WS_PORT` for the Codex connection. `bun run dev` returns the exit code of the first child that fails. On Windows, it stops the wrapper process trees, so Vite or Codex children do not keep the ports after a failed start.

### `bun install` stalls on Windows

Symptoms: Bun stops responding after it extracts dependencies.

Stop that install and retry with `bun install --backend copyfile`. Use the same backend with `--frozen-lockfile` when you validate that checkout. Do not change the package manager or edit the lockfile by hand.

## Storage and logs

### The Studio data folder uses too much disk space

Run `bun run storage:audit`. It reports SQLite size, WAL and SHM files, logs, transcripts, references, historical inline payloads, missing thumbnails, duplicate references and compactable payloads. It does not print private content. In the app, Settings → Maintenance runs the same audit and the plans below.

`storage:compact` only plans by default. To write the historical compaction, stop the local server and run:

```bash
bun run storage:compact -- --write --confirm=compact-inline-payloads
```

### Old images have no thumbnails

To plan the backfill without writing, run:

```bash
bun run storage:thumbnails:backfill
```

To write a planned batch, run:

```bash
bun run storage:thumbnails:backfill -- --limit=1000 --write --confirm=backfill-thumbnails
```

### I cannot find older log lines

Backend logs rotate under `.studio/logs/history`. `/api/logs` and the activity panel show a recent window, not the full history. `/api/logs?level=error&limit=10` returns the newest errors only.
