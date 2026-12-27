<p align="center">
  <img alt="Cozy Studio — your space to create images" src="docs/assets/brand/cozy-studio-banner.webp" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/gvastethecreator/cozy-studio/actions/workflows/ci.yml"><img alt="CI status" src="https://shieldcn.dev/github/ci/gvastethecreator/cozy-studio.svg?workflow=ci&branch=main&variant=secondary&size=xs" /></a>
  <a href="https://cozystudio.dev/"><img alt="Project site" src="https://shieldcn.dev/badge/site-cozystudio.dev-087f86.svg?size=xs" /></a>
  <a href="https://bun.com"><img alt="Bun 1.5.0" src="https://shieldcn.dev/badge/runtime-Bun%201.5.0-000000.svg?logo=bun&variant=branded&size=xs" /></a>
  <a href="https://github.com/gvastethecreator/cozy-studio/stargazers"><img alt="GitHub stars" src="https://shieldcn.dev/github/stars/gvastethecreator/cozy-studio.svg?variant=secondary&size=xs" /></a>
  <a href="LICENSE"><img alt="MIT license" src="https://shieldcn.dev/github/license/gvastethecreator/cozy-studio.svg?variant=secondary&size=xs" /></a>
</p>

**Your ideas, freshly brewed.** Cozy Studio is a free image studio that runs on your own machine. Make images with the subscription you already have (ChatGPT, Grok or Antigravity), pick a style, and keep every result in a folder you can open. No API key is needed for the ChatGPT connection.

[Project site](https://cozystudio.dev/) · [Source and issues](https://github.com/gvastethecreator/cozy-studio)

<p align="center">
  <img src="docs/assets/screenshots/library.webp" alt="Cozy Studio Library with search, tag, collection and color filters above a mosaic of images" />
</p>

## What you get

- **Styles catalog.** Browse installed presets by pack or category, find filters by typing, and resize the preview next to the grid. Mix up to five styles in Default Create, or add a preset's visual directions to any workflow prompt. When a configured extension source marks a starter pack as default, Studio installs it on first start.
- **Your ChatGPT plan, no API key.** Sign in from Studio Settings and generate with GPT Image models over ChatGPT's own HTTP path. You do not need `OPENAI_API_KEY`, and ordinary jobs do not start `codex app-server`.
- **Files you can find.** Images go to a `Cozy Studio` folder in your Pictures folder, all in one place, named `{timestampUtc}_{generation}_{style}_{prompt}`, for example `2026-10-03_183042Z_000127_kodak-portra-400_retired-lighthouse-keeper-selling-handmade-kites.png`. Sorting by name follows the generation date, time and sequence.
- **Private by default.** The database, thumbnails, logs and sign-in tokens stay in a private app-data folder on your machine. Nothing goes to a hosted library.
- **Workflow extensions.** Choose tools for photo restoration, lighting, character sheets, storyboards and game art. Add only the workflows you want from Create.
- **Other providers when you want them.** Codex app-server, Grok Imagine, Google Nano Banana, Neon AI Gateway and Antigravity sit behind the same backend.

| Create                                                                                                                                      | Styles                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/assets/screenshots/create.webp" alt="Create with prompt, style mix, format controls and a stained-glass cat illustration" /> | <img src="docs/assets/screenshots/styles.webp" alt="Styles view with search, favorite style cards and one style selected for Create" />                 |
| **Style packs**                                                                                                                             | **Generation and output**                                                                                                                               |
| <img src="docs/assets/screenshots/packs.webp" alt="Style packs, personal styles and new style defaults in Settings, Styles" />              | <img src="docs/assets/screenshots/output.webp" alt="Settings, Folders &amp; names, with the output folder, file name options and an example path" />    |
| **Workflow picker**                                                                                                                         | **Image viewer**                                                                                                                                        |
| <img src="docs/assets/screenshots/workflows.webp" alt="Workflow picker with Default and Add workflows" />                                   | <img src="docs/assets/screenshots/viewer.webp" alt="Image viewer with a stained-glass cat illustration, inspector details, tags and reusable prompt" /> |

The Library, Styles and Settings screenshots show the desktop interface on December 25, 2026. Installed packs and results depend on your local library.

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

On Windows, keep `-c core.longpaths=true`. This allows Git to check out long paths in deeply nested folders.

Then open the UI at <http://localhost:17222>. For daily use without the Vite dev server, run `bun run studio` instead of `bun run dev` and open <http://localhost:17223>; it builds the UI when needed ([platform support](docs/PLATFORMS.md#start)). To update a checkout later, use **Settings → Version & help**. **Commits on main** is the default; select **Releases (recommended)** to follow published release tags. Both fast-forward a clean `main`, install dependencies and restart Studio.

**Portable ZIP.** Download the ZIP for your OS and CPU from [Releases](https://github.com/gvastethecreator/cozy-studio/releases), extract it and follow [PORTABLE.txt](PORTABLE.txt). [Platform support](docs/PLATFORMS.md) lists the OS requirements. To build your own, run `bun run validate:release` and then `bun run portable:build`; [Tooling](docs/TOOLING.md) lists the targets.

The portable root launcher starts `app/`; its default Studio data folder stays beside that folder. Portable updates use published releases, verify the ZIP and replace only `app/`. The ZIPs are unsigned. Read the [first-run and recovery steps](docs/PLATFORMS.md#releases-and-updates).

**Ask an agent.** Open this folder in Claude Code, Codex or Cursor and ask for first setup, or copy the setup prompt on the first screen of the setup guide. The prompt points at `skills/cozy-studio-setup/SKILL.md`.

```text
Set up Cozy Studio for first run.
```

After setup, an agent can drive Studio through the `cozy-studio-mcp` server: check readiness, organize Library images with tags and collections, install or update style packs, change settings, generate images and apply app updates. [Agent tools (MCP)](docs/mcp/contract.md) lists the tools and how to register the server.

## Choose your workflows

Default and Styles are built in. Open **Styles** from the navigation rail and choose **Use in Create** after selecting a style.

On first start, Studio downloads compatible starter workflows from the official catalog and installs them **turned off**. In **Review starter workflows**, uncheck any you don’t want, review the permissions and enable your selection. Choose **Skip** to leave them all off.

To add one later, open **Create → Workflow → Add workflows**. Use **Settings → Extensions** to turn an installed workflow back on. Offline, you can use installed workflows with their available local resources. Downloads need a connection. See [Workflows](docs/USER_GUIDE.md#workflows) or [Upgrading](docs/UPGRADING.md#what-changes-on-the-first-start).

## First image

1. Choose **Make images → Sign in with ChatGPT** in the setup guide, or open **Settings → Providers** and choose **Sign in** on the ChatGPT row. Codex CLI is not required for this connection.
2. Open **Create** and choose **Default** in the workflow picker.
3. Write a prompt. If the provider supports **References**, choose **Add → From the Library** to use an existing image. Choose **Add a style** to mix up to five styles.
4. Check the provider and, if shown, the model in the Create footer, then select **Generate 1 image**.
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

Cozy Studio is in open-source preview. ChatGPT HTTP is the recommended provider, and the user path is the browser with `bun run dev` or a portable launcher.

For feature requests, open an issue or a pull request. If this project is useful, star it or become a sponsor.

---

<h4 align="right">Support the further development of this tool 🤍</h4>
<p align="right">
  <a href="https://github.com/sponsors/gvastethecreator/"><img src="https://shieldcn.dev/badge/%E2%9D%A4-sponsor%20this%20project-red.svg?animate=pulse" alt="Sponsor this project" /></a>
  <a href="https://ko-fi.com/gvaste"><img src="https://shieldcn.dev/badge/Ko--fi-support%20development-ff5e5b.svg?logo=kofi&variant=branded" alt="Support development on Ko-fi" /></a>
  <a href="https://x.com/gvastebb"><img src="https://shieldcn.dev/x/mention/gvastebb.svg?variant=branded" alt="Follow on X" /></a>
</p>
