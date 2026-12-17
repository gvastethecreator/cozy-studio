<p align="center">
  <img alt="Cozy Studio — your space to create images" src="docs/assets/brand/cozy-studio-banner.webp" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/gvastethecreator/cozy-studio/actions/workflows/ci.yml"><img alt="CI status" src="https://shieldcn.dev/github/ci/gvastethecreator/cozy-studio.svg?workflow=ci&branch=main&variant=secondary&size=xs" /></a>
  <a href="https://gvastethecreator.github.io/cozy-studio/"><img alt="Project site" src="https://shieldcn.dev/badge/site-pages-087f86.svg?logo=githubpages&variant=branded&size=xs" /></a>
  <a href="https://bun.com"><img alt="Bun 1.4.5" src="https://shieldcn.dev/badge/runtime-Bun%201.4.5-000000.svg?logo=bun&variant=branded&size=xs" /></a>
  <a href="https://github.com/gvastethecreator/cozy-studio/stargazers"><img alt="GitHub stars" src="https://shieldcn.dev/github/stars/gvastethecreator/cozy-studio.svg?variant=secondary&size=xs" /></a>
  <a href="LICENSE"><img alt="MIT license" src="https://shieldcn.dev/github/license/gvastethecreator/cozy-studio.svg?variant=secondary&size=xs" /></a>
</p>

**Your ideas, freshly brewed.** Cozy Studio is a free image studio that runs on your own machine. Make images with the subscription you already have (ChatGPT, Grok or Antigravity), pick a style, and keep every result in a folder you can open. No API key is needed for the ChatGPT connection.

[Project site](https://gvastethecreator.github.io/cozy-studio/) · [Source and issues](https://github.com/gvastethecreator/cozy-studio)

<p align="center">
  <img src="docs/assets/screenshots/library.webp" alt="Cozy Studio Library with searchable image results in mosaic view" />
</p>

## What you get

- **Styles catalog.** Browse installed presets by pack or category, find filters by typing, and resize the preview next to the grid. Mix up to five styles in Default Create, or add a preset's visual directions to any workflow prompt. When a configured extension source marks a starter pack as default, Studio installs it on first start.
- **Prompt Wizard (optional module, off by default).** Turn it on in Settings → Extensions. It reads a reference image into a technical sheet, a report and prompts for the pieces it contains, in image or video format. It compares a result with its reference, turns an analysis into a Cozy style, and generates through Cozy, filing results in the `Prompt Wizard` workspace. Open it from the navigation rail or at `/prompt-wizard.html`.
- **Your ChatGPT plan, no API key.** Sign in from Studio Settings and generate with GPT Image models over ChatGPT's own HTTP path. You do not need `OPENAI_API_KEY`, and ordinary jobs do not start `codex app-server`.
- **Files you can find.** Images go to a `Cozy Studio` folder in your Pictures folder, all in one place, named `{timestampUtc}_{generation}_{style}_{prompt}`, for example `2026-10-03_183042Z_000127_kodak-portra-400_retired-lighthouse-keeper-selling-handmade-kites.png`. Sorting by name follows the generation date, time and sequence.
- **Private by default.** The database, thumbnails, logs and sign-in tokens stay in a private app-data folder on your machine. Nothing goes to a hosted library.
- **Workflows beyond a prompt box.** Remaster, Visual Perception, Relight, Character Sheet, Camera View, Timeline Frame and Sprite Sheet, with Character Lab, Cinematic Storyboard, Animation Sequence with GIF export and Sprite Atlas available to turn on.
- **Other providers when you want them.** Codex app-server, Grok Imagine, Google Nano Banana and Antigravity sit behind the same backend.

| Create                                                                                                                                      | Styles                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/assets/screenshots/create.webp" alt="Create with prompt, style mix, format controls and a stained-glass cat illustration" /> | <img src="docs/assets/screenshots/styles.webp" alt="Styles view with pack navigation, searchable style cards and selection" />                          |
| **Style packs**                                                                                                                             | **Generation and output**                                                                                                                               |
| <img src="docs/assets/screenshots/packs.webp" alt="Installed style packs in Settings, Styles" />                                            | <img src="docs/assets/screenshots/output.webp" alt="Generation and output settings with output folder and filename preview" />                          |
| **Workflow picker**                                                                                                                         | **Image viewer**                                                                                                                                        |
| <img src="docs/assets/screenshots/workflows.webp" alt="Visual workflow picker for creation, relighting and character tools" />              | <img src="docs/assets/screenshots/viewer.webp" alt="Image viewer with a stained-glass cat illustration, inspector details, tags and reusable prompt" /> |

Screenshots show the desktop interface on December 16, 2026. Installed packs and results depend on your local library.

## Quick start

You need:

- Bun on `PATH` for source checkouts. Install it yourself from <https://bun.sh/docs/installation>. Each platform-specific portable ZIP includes Bun; Cozy Studio never silent-installs Bun globally.
- A supported provider account for real image jobs. ChatGPT is recommended; sign in through Settings → Providers. That login is not bundled.
- A modern browser.
- Optional, only for the Codex provider: Codex CLI from <https://github.com/openai/codex> with `codex login`.

**From a checkout.** Development also needs Node.js 22 (22.18 or newer), 24 (24.11 or newer) or 26+, as Vite+ requires.

```bash
git clone -c core.longpaths=true https://github.com/gvastethecreator/cozy-studio.git
cd cozy-studio
bun install
bun run studio:onboard --setup
bun run studio:init
bun run dev
```

On Windows, keep `-c core.longpaths=true`. Some workflow asset paths are about 160 characters long, and a clone into a deep folder fails without it.

Then open the UI at <http://localhost:17222>. For daily use without the Vite dev server, run `bun run studio` instead of `bun run dev` and open <http://localhost:17223>; it builds the UI when needed ([platform support](docs/PLATFORMS.md#start)). To update a checkout later, use **Settings → Updates**. **Commits on main** is the default; select **Releases** to follow published release tags. Both fast-forward a clean `main`, install dependencies and restart Studio.

Prompt Wizard starts off. Turn it on in **Settings → Extensions**; until then its tab, routes and `wizard_*` tools do not exist and none of its code loads. Run `bun run prompt-wizard` to start the local runtime and get the standalone URL, or open `/prompt-wizard.html` on a running Studio. Both use the same library. Turning the module off keeps its library; the module's row in Settings can erase it after a checked backup.

In Prompt Wizard, use **Settings → Clients** to check the analysis provider. Claude Code requires a verified native Claude session. If it is signed out, run `claude auth login` in your terminal and check again. Private Ollama requires 0.40.19 or newer and an installed local vision model that you select in Wizard.

**Portable ZIP.** Download the ZIP for your OS and CPU from [Releases](https://github.com/gvastethecreator/cozy-studio/releases), extract it and follow [PORTABLE.txt](PORTABLE.txt). [Platform support](docs/PLATFORMS.md) lists the OS requirements. To build your own, run `bun run validate:release` and then `bun run portable:build`; [Tooling](docs/TOOLING.md) lists the targets.

The portable root launcher starts `app/`; its default Studio data folder stays beside that folder. Portable updates use published releases, verify the ZIP and replace only `app/`. The ZIPs are unsigned. Read the [first-run and recovery steps](docs/PLATFORMS.md#releases-and-updates).

**Ask an agent.** Open this folder in Claude Code, Codex or Cursor and ask for first setup, or copy the setup prompt on the first screen of the setup guide. The prompt points at `skills/cozy-studio-setup/SKILL.md`.

```text
Set up Cozy Studio for first run.
```

After setup, an agent can drive Studio through the `cozy-studio-mcp` server: check readiness, organize Library images with tags and collections, install or update style packs, change settings, generate images and apply app updates. [Agent tools (MCP)](docs/agents/mcp.md) lists the tools and how to register the server.

## First image

1. Sign in with ChatGPT from the welcome screen or **Settings → Providers**. Codex CLI is not required for this connection.
2. Open **Create** and choose **Default** in the workflow picker.
3. Write a prompt. Optionally add a reference or open the style catalog and choose up to five styles.
4. Check the provider and model in the Create footer, then select **Generate**.
5. Find the result in **Library** and in your images folder. Open the viewer to inspect the image, reuse its prompt or download it.

The setup guide shows the images destination and what is still left to set up. If setup is blocked, see [Troubleshooting](docs/TROUBLESHOOTING.md) or ask an agent to use the [setup skill](skills/cozy-studio-setup/SKILL.md).

Original PNG, JPEG and WebP files can contain the generation prompt and model as metadata. Sharing an original file also shares that text. To remove it, convert the image with metadata turned off.

## Documentation

- [User guide](docs/USER_GUIDE.md): Settings, Library, files, style packs, providers, jobs and updates
- [Changelog](CHANGELOG.md) and [upgrade guide](docs/UPGRADING.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md): blocked setup, provider errors and recovery
- [Contributing](CONTRIBUTING.md) and [Tooling](docs/TOOLING.md): start the app, checks and portable builds
- [All documentation](docs/README.md)

## Status

Cozy Studio is in open-source preview. ChatGPT HTTP is the recommended provider, and the user path is the browser with `bun run dev` or a portable launcher. The [roadmap](ROADMAP.md) lists the current priorities.

For feature requests, open an issue or a pull request. If this project is useful, star it or become a sponsor.

---

<h4 align="right">Support the further development of this tool 🤍</h4>
<p align="right">
  <a href="https://github.com/sponsors/gvastethecreator/"><img src="https://shieldcn.dev/badge/%E2%9D%A4-sponsor%20this%20project-red.svg?animate=pulse" alt="Sponsor this project" /></a>
  <a href="https://ko-fi.com/gvaste"><img src="https://shieldcn.dev/badge/Ko--fi-support%20development-ff5e5b.svg?logo=kofi&variant=branded" alt="Support development on Ko-fi" /></a>
  <a href="https://x.com/gvastebb"><img src="https://shieldcn.dev/x/mention/gvastebb.svg?variant=branded" alt="Follow on X" /></a>
</p>
