# Changelog

What changed in Cozy Studio, for people who use it. The text in parentheses says where to find it in the app.

## [1.0.0] - Unreleased

Read the [upgrade guide](docs/UPGRADING.md) before you update from 0.3.0. A Git checkout cannot update itself this time, and you should back up first.

### Highlights

- **Extensions.** Add views, workflows and agent tools to Studio; the first official one, Cozy Organizer, plans tags and collections for you to review (Settings → Extensions).
- **Wildcards and helpers.** Type `@` in a prompt to vary it from your own lists, and apply short prompt guides (Create; Settings → Wildcards and Helpers).
- **Starter wildcard lists.** Add ready lists of common prompt terms and edit them as your own (Settings → Wildcards → Add starter lists).
- **A new Library.** Select with a click, read details in a side panel, and search by color or by similarity (Library).
- **Your own providers.** Add an OpenAI-compatible image server or a ComfyUI workflow and use it like any other provider (Settings → Providers).
- **Prompt Wizard.** Turn a reference image into a report and image or video prompts; it starts off (Settings → Extensions).

### Library

- A click selects, a double click or Enter opens the viewer, and a drag draws a selection box (Library).
- A details panel shows the selected image, or the actions for your selection (Library).
- The viewer has a new inspector beside the image (image viewer).
- Filter or sort by color (Library → Color and Sort images).
- Find images by a description or an example image, with a model you download first (Library → Search by similarity).
- See every workspace together, and switch between outputs, inputs and all images (Library).
- The filters in use are listed, and you can clear them (Library).
- Rename files and titles by template or by hand, and undo it (image menu → Rename).
- Move images to another workspace (selection → Move to workspace).
- Studio suggests groups for images that are in no collection, and for imported references (Library → Suggest).
- Duplicate review finds identical files as well as similar images (Settings → Maintenance).
- Choose what an import does with an image that is already in the Library (Settings → Maintenance).
- Save images in folders named after their collection, with a preview and undo for existing files (Settings → Workspaces).
- New images get your existing tags that their prompt names (Settings → Library).
- Tags have many more colors, and a custom color picker (tag menu).
- Load a setup from an image, or download a copy without metadata (image menu).
- Imports read the size and the recipe from the file, including ComfyUI data.
- Restore or delete images in one place (navigation rail → Trash).

### Create and workflows

- New workflows: Visual Perception and Relight (workflow picker).
- Sprite Atlas, Animation Sequence, Character Lab and Cinematic Storyboard start off on a new installation. They stay on if you used them before; turn them on in Settings → Extensions.
- Camera View has a new 3D studio stage (Create → Camera View).
- Wildcards: chips, a list browser, your own lists, imports, favorites, variables, preview, prompt templates and combination batches (Create; Settings → Wildcards).
- Helpers: short prompt guides that you can apply or pin (book button beside the prompt).
- Create says why it cannot start and shows the fix beside the reason.
- The result thumbnails can sit beside the image or below it (Settings → Appearance).
- Undo and redo area painting from the keyboard (area editor).

### Styles

- Styles has its own view (navigation rail → Styles).
- Save a set of selected styles as a mix and apply it again (style selector).
- Search style packs by their tags (Styles).
- Style packs can add wildcard lists and helpers (Create).

### Providers and usage

- Add custom providers, test them, and import or export them (Settings → Providers).
- Start and stop ComfyUI, see its status and log, use its interface inside Studio, and download the models a workflow misses (status bar → ComfyUI).
- Provider API keys are saved in the system credential store, or in a private file when there is none.
- The ChatGPT credit balance and the measured credits per image are shown (status bar).
- Before a batch spends credits, Studio shows its cost, your balance and the reset time.
- Google Nano Banana 3 models are available through the Google provider; they are not tested live.
- Antigravity has model options, a sign-in button and a usage reading (Settings → Providers).
- Opening model or session information no longer starts `codex app-server`.

### Extensions

- Turn code extensions on and off, review their permissions and manage their local models (Settings → Extensions).
- Official extensions turn on with a switch; others show what they ask for first.
- Extensions can add views, workflows, provider presets, wildcards, helpers and agent tools.
- Extension API version 1.23.0.

### Agents

- The MCP server has 66 tools instead of 30; the [upgrade guide](docs/UPGRADING.md#mcp-changes-since-030) lists the changes.
- Agents can organize, rename, move, restore and import images, within the access level you choose (Settings → Maintenance).
- A browser agent can use the same tools from the open Studio page.
- Cozy Studio is registered for Grok Build in the checkout.

### Interface, Jobs and setup

- Jobs is a full view with Active, Review, Failed and Done, job details and a log (navigation rail → Jobs).
- The status bar shows providers and usage, agent activity, ComfyUI and Restart Studio.
- A guided setup covers the Library, making images, styles, workflows and agents (Help).
- Eight surface themes, light, dark or system mode, spacing, motion and sounds (Settings → Appearance).
- Much more of the interface is in Spanish (Settings → General).
- An available update shows its release notes before you install it (Settings → About & updates).
- After an update, a short tour introduces the new features.
- New: a Help menu, a clear offline screen, a skip link and `Ctrl+B` for the sidebar.

### Files and data

- Reference images and masks are stored once each, in `.studio/inputs/` inside the Studio data folder.
- Older input files stay where they are until you choose **Move images** (Settings → Maintenance).
- Studio does not open a database that a newer version has updated.
- A moved or renamed Studio folder now opens its own data: Studio backs up the database and updates every saved path. 0.3.0 kept using the old path.
- A copied data folder no longer writes into the original: Studio asks which one to use.
- A large Library no longer fails to start: the Studio page opens at once and shows the backup, database update and path update while they run.
- The portable ZIP is much smaller. It installs only the packages that the server needs.

### Breaking changes

- The public repository history was replaced once, so a 0.3.0 Git checkout cannot fast-forward. Follow [Git checkout](docs/UPGRADING.md#update-a-git-checkout).
- Camera View no longer uses reference images.
- A single click selects an image instead of opening it.
- Tagging new images automatically is on.
- The Default workspace is now named Outputs if you never renamed it.
- Archived Images is now Trash.
- Settings sections have new names, for example **Accounts & models** is **Providers** and **Files & naming** is **Generation & output**.
- The activity panel is replaced by Jobs and its log.
- Agents: `studio_status` reports usage in `usage`, not in `chatgptUsage`.
- HTTP: `GET /api/providers/chatgpt/usage` answers in the common usage shape; `creditPolicy` moved into `detail`.

### Database migrations

Studio updates the database on the first start, from schema version 25 to 46. It saves a copy of the old database in `.studio/state/pre-migration/` first. See [the list](docs/UPGRADING.md#database-changes).

Do not open the same data with 0.3.0 after the update. Restore your backup instead.

### Known limits

- Similarity search has no engine for Intel Macs, and shows at most 100 matches.
- Suggest looks at the newest 5,000 images and lists up to 20 groups.
- Move to workspace has no undo.
- Relight is experimental with ChatGPT.
- Code extensions are not sandboxed; turn on only extensions that you trust.
- Some server messages are still in English.
- Portable ZIPs are unsigned.

## [0.3.0] - 2026-11-23

Styles linked to workspaces, clearer jobs and providers, and a faster large Library. [Release notes](https://github.com/gvastethecreator/cozy-studio/releases/tag/v0.3.0).

## [0.2.0] - 2026-11-11

Better Library browsing, image actions and workspace organization. [Release notes](https://github.com/gvastethecreator/cozy-studio/releases/tag/v0.2.0).

## [0.1.1] - 2026-11-03

The first public portable release. [Release notes](https://github.com/gvastethecreator/cozy-studio/releases/tag/v0.1.1).
