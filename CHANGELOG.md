# Changelog

What changed in Cozy Studio, for people who use it. The text in parentheses says where to find it in the app.

## [1.0.0-beta.2] - 2026-12-28

### Highlights

- **Pick up where you left off.** Studio checks the original references before replacing your draft. If a file is missing, you can load just the prompt and settings.
- **Try a different model for one draft.** Pick a provider in Create without changing your default.
- **See a batch take shape.** Each picture appears in its own place as it arrives. Retry just the ones that failed.
- **Find a picture and keep your place.** Similar images open beside the Library. Combine filters and save them as a smart collection.
- **Vary more than the prompt.** Use wildcards in Styles and supported workflow fields. Check the image count before you generate.
- **Change a setting and get back to work.** Settings save as you go. Use **Undo** in the notice to put the old value back.

**Coming from beta 1?** Back up first. Download beta 2 by hand from [Releases](https://github.com/gvastethecreator/cozy-studio/releases/tag/v1.0.0-beta.2). Beta 1 checks only for stable releases. Read [Breaking changes and upgrade](https://github.com/gvastethecreator/cozy-studio/blob/main/CHANGELOG.md#breaking-changes-and-upgrade) before you switch.

### Create and styles

- Scroll through all the workflow settings even in a short window.
- Add several references at once from the Library. When you drop or paste files, Create tells you which ones the model can use.
- **Reuse with the original references** finds older originals even when hundreds of newer files have the same size.
- **Reuse prompt and settings** keeps your exclusions separate from a style’s and restores the controls of your own ComfyUI workflow.
- Reopen a wildcard template to edit it, or choose **Same picks** to keep the words that made the picture.
- **Every combination** shows the total before you start and warns you if it exceeds 16 images.
- Import a wildcard ZIP under a new name and its templates use the copied lists.
- Search inside a wildcard list without leaving the prompt. You can also create a list, import one or copy the starter lists.
- If a workflow needs another provider, Create offers one that can run it or shows you how to connect one.
- Turning off a workflow keeps your draft on screen. Turn it back on to continue.
- In **Edit area**, use the arrow keys and Space to paint or erase a mask.
- In Create, open a style preview to see the full gallery of examples.
- **Styles** opens with all your styles. Search by category, add one with **+** or open it to see examples and the full prompt.
- Each workspace remembers its own recent styles.
- The canvas remembers the background you choose in **View options**.

### Library and workspaces

- Studio tells you when a move to Trash is waiting and ignores repeated clicks.
- Before exporting a workspace, review any files that can’t go in the ZIP and choose whether to continue.
- A paused ZIP download no longer blocks the Library. If a picture disappears, Studio asks you to export again.
- Emptying the Trash keeps thumbnails that other pictures still use.
- Add references in Create while Studio moves pictures or empties the Trash.
- An update with an unreadable style card leaves your installed pack intact.
- Keep browsing while Studio moves, renames or restores pictures. The status bar shows progress across tabs.
- After a restart, Studio removes unclaimed files left by interrupted workspace imports and extension saves.
- If the disk fills up during an import or extension save, Studio removes the incomplete file.
- Large folder imports can finish without a timeout. Other tabs refresh their file lists too.
- Undoing a rename keeps each title with its file even if Studio closes halfway through.
- When you move or copy the Library, Settings follows the output folder inside it.
- When two pictures are identical, the image editor remembers which one you chose.
- Reuse a workflow edit with its original picture and saved guide. If the picture is in Trash, restore it first.
- Combine tags, collections and colors while the menus stay open. The count shows how many images match.
- Use **View** to change the layout, size, order, titles or details panel. List view fits more pictures on screen.
- **Organize** shows your most used tags and lets you add or remove tags and collections with a click.
- Press **F2** to rename one picture or preview a pattern for several.
- Resolve open jobs before deleting a workspace. Studio checks before moving any pictures to the Trash.
- Move pictures into a new workspace without leaving the Library. You can undo a move even after restarting Studio.
- The Trash has its own selection. **Restore all** brings everything back, and **Undo** reverses that restore.
- Reusing a workflow layout no longer reports a missing style.
- Reusing a picture from the viewer takes you straight to Create.
- When another tab moves or removes a picture, the viewer closes and the selection updates.
- Use the arrow keys to move between pictures and Tab to reach the actions for your selection.
- Compare pictures by touch in the viewer.
- Animated WebP pictures use their first frame for thumbnails and references.
- If a selection is too large for one ZIP, Studio asks you to download fewer images at a time.
- Workspaces with long names that start alike get separate folders.
- Your style cards keep their pictures when you rename the files.
- Find accented names and prompts even when the accents were typed differently.
- Tags and collections follow the alphabet of your language after recent items.
- Long file and folder names keep whole emoji.
- When a restored file needs a new name, its job points to the restored copy.
- Emptying Trash keeps files and previews still used by another picture.
- Emptying Trash also clears extra thumbnail sizes and file records for generated and imported pictures.
- Check what the ZIP and JSON exports leave out before clearing Studio.
- Workspace ZIPs keep image models and reusable workflow controls.
- Workspace ZIPs keep your folder settings and the folder you chose for each image.
- Workspace ZIPs keep your image names, even when two pictures have identical pixels.
- Duplicate checks and imported workspace ZIPs use the orientation you see in the viewer.
- Dry runs now have thumbnails in the Library and Trash.
- The Library scrolls more smoothly and finds pictures faster by name or tag.
- The Library no longer loads extra pages into memory as pictures arrive.
- Switching between the Library, Create and Jobs no longer keeps old pages of pictures in memory.
- Importing a folder takes less time in large Libraries created with an earlier version.
- Moving pictures, restoring them and emptying the Trash take less time on slow disks.
- Small workspaces export faster even when the Library has thousands of pictures.
- A custom ComfyUI workflow can turn a picture into a 3D model. Find it under **3D models** to view or export it.

### Activity and recovery

- Jobs keeps the latest page in view as work finishes. Use **Load older jobs** to keep earlier pages open.
- **Edit** and **Retry** in Activity now check that the original picture is still available.
- If Studio loses the reply to a picture request, check **To review** before trying again.
- Sending the same workflow step from two windows or retrying it while it runs no longer pays for it twice.
- Activity groups each request on one card. Cancel the whole request or use **Edit** to reopen a failed one with its settings and references.
- Jobs tell you when to sign in again after a session expires.
- Studio stops after one attempt when your provider confirms you are out of credits or quota. Temporary limits still retry.
- Jobs explain what to check when a provider refuses a prompt, needs payment or asks you to wait.
- When the network returns, Studio catches up on jobs and images without clearing your selection or closing the viewer.
- **To review** distinguishes a provider outage or lost reply from trouble saving an image. Check the provider’s history before retrying.
- If a workflow step needs review, check it in **Jobs** before sending it again. An older review stops blocking the step once a later request succeeds.
- If the disk fills up or disconnects, Studio pauses the queue and keeps returned images in memory. Free space or reconnect the drive to continue. **Closing Studio loses unsaved images.**
- Restoring a backup over the same Library no longer sends a request again after its picture was saved.
- If Studio cannot record whether a picture was saved, it asks you to review the job at the next start.
- When you turn off an extension, it stays off even if Studio is still checking an earlier approval.
- If an extension update stops halfway, Studio restores the previous version the next time you start it.
- Starting the portable app twice with the same Library brings you back to the running Studio and its queue.

### Providers and extensions

- When upgrading offline, you can still see your previous workflow names.
- When extension sources are offline, Settings shows one message in your language.
- An empty Project styles view names the missing pack.
- Favorites now says when your saved styles are unavailable.
- After an interrupted installation, Studio clears its unfinished files on the next start.
- Studio checks style cards in parallel and keeps the previous pack if a local ZIP contains a broken card.
- Reinstalling a style pack refreshes its helpers and wildcard lists right away.
- Workflow checks can use their own settings when explaining why Generate is unavailable.
- If an update runs out of disk space, Studio clears its unfinished copy before you retry.
- Studio checks the exact size of an update before installing it.
- A stalled model or extension download stops after a minute without data so you can try again.
- Studio now identifies a full disk during a model download.
- If a model host refuses to resume a download, Studio starts it again from the beginning.
- On a fresh install with ChatGPT signed out, Create uses the first image provider you connect. Studio never picks Codex for you.
- Nano Banana 3 checks the size of your picture before sending a masked edit.
- Studio flags retired OpenAI image models before sending a request.
- Studio respects provider requests to wait or stop retrying.
- After an interruption, Studio asks you to check Neon, Grok or Antigravity before sending the same request again.
- Studio picks up pending fal and Replicate images after a restart without sending the request again.
- Cancelling a pending fal or Replicate image also asks the provider to stop. You may still be charged.
- **Settings → Providers** groups the provider in use, connected providers and those you can add. Each connection step shows what to do next.
- **Neon AI Gateway** lists the models on your branch. Choose a size in Create to see the exact pixels for GPT Image 2.
- Edit with up to 16 images and a mask on supported OpenAI Images API models.
- With the OpenAI Images API, Studio uses a style pack’s description of an artist when available. Your own prompt stays as you wrote it.
- Replicate models that accept images can edit them. Supported fal models receive all the references you selected.
- Exclusions reach more providers, including compatible image servers and ComfyUI workflows that take one prompt.
- ChatGPT and Grok Imagine can save JPEG and WebP images.
- **Settings → Extensions** shows what each extension does and how to use it. Review its permissions, then choose **Open** to go straight to it.
- **Image Search** is now optional. Enable it to search by description or example. Studio keeps your existing index and can include standard PNG, JPEG and WebP images up to 100 megapixels.
- **Prompt Wizard** is a separate extension. Use it to improve a prompt in Create and undo the change if you prefer your own wording.
- **Organizer** lets you review suggested tags and collections before filing loose pictures. You can undo the whole plan.
- With **Cutout**, choose **Remove background** in the Library. Save the result to move on to the next picture.

### Settings and agents

- A new Library starts in English or Spanish according to your browser. Existing Libraries keep their language.
- Search Settings in English or Spanish, with or without accents. Use the arrow keys to choose a section and Tab to enter it.
- **Settings → Library** shows new pictures in each import folder. Select a range with Shift+click and choose the destination workspace.
- Stop an import after the current batch. If the connection drops, Studio checks what it already copied.
- **Settings → Workspaces** shows picture counts and linked styles. Open a workspace to rename, export or delete it.
- **Settings → Maintenance** shows disk use and checks free space before a backup. **Delete everything and start over** lists what you will lose before you confirm.
- **Settings → Agents** has connection instructions, access levels and import folders. If you copied the Codex settings from beta 1, copy them again for the longer ComfyUI startup time.
- Agents can follow long Library operations without resending a move.
- Agents can plan, resume and export supported workflows. Review the cost before starting a run.
- Press **?** to search the keyboard shortcuts.

### Breaking changes and upgrade

- Beta 2 updates your Library database from version 47 to 50. It adds recent styles per workspace, 3D model attachments and the history needed to undo a move between workspaces.
- The first time the official Organizer starts, Studio copies saved plans from the earlier built-in Prompt Wizard. It keeps the original records and backs up the databases first. An existing Organizer plan with the same ID stays in place.

- Finish Animation Sequence and Sprite Atlas runs before upgrading. When you enable each official extension, Studio copies your earlier runs and keeps the originals. [Recover earlier runs](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#recover-earlier-runs).
- **Default** and **Styles** are the two built-in workflows. Review **Keep your workflows** or choose **Create → Workflow → Add workflows** later. Your pictures, recipes and jobs stay in the Library.
- If Studio cannot verify the queue after an update or restore, it puts waiting jobs in **Jobs → To review**. Check for results before retrying.
- Studio backs up the database before upgrading it. To go back, restore the old app and its matching data backup together.
- A beta 1 Git checkout cannot fast-forward. Follow [Update a Git checkout](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#update-a-git-checkout) or [Update a portable ZIP](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#update-a-portable-zip).
- On Linux, the portable launcher runs in the background and needs `setsid` and `flock` from util-linux. Use `--stop` to quit or `--foreground` to see its output.
- On Linux without libsecret, Studio keeps provider keys in a private file.
- If you serve the interface from another address, set `STUDIO_UI_ORIGIN` to that address.
- From beta 2 on, the Releases channel also offers newer betas in **Settings → Version & help**.

### Known limits

- Downloads need a connection. Some workflows need local models or a compatible provider. Code extensions are not sandboxed. Enable only code you trust.
- Portable ZIPs are unsigned. Follow the [first-run steps](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/PLATFORMS.md#releases-and-updates).

## [1.0.0-beta.1] - 2026-12-18

A beta of 1.0.0, published as a GitHub prerelease. Studio 0.3.0 does not offer it, so you install it by hand. From the beta, Studio offers 1.0.0 and later stable releases in **Settings → Updates**, like any update.

Read the [upgrade guide](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md) before you update from 0.3.0. Back up first. A Git checkout cannot update itself this time.

Cozy Organizer is an optional extension in beta. Install and enable it when you want it.

### Highlights

- **Extensions.** Add views, workflows and agent tools to Studio. The first official one, Cozy Organizer (beta), plans tags and collections for you to review; install it when you want it (Settings → Extensions).
- **Wildcards and helpers.** Type `@` in a prompt to vary it from your own lists, and apply short prompt guides (Create; Settings → Wildcards and Helpers).
- **Starter wildcard lists.** Add ready lists of common prompt terms and edit them as your own (Settings → Wildcards → Add starter lists).
- **A new Library.** Select with a click, read details in a side panel, and search by color or by similarity (Library).
- **Your own providers.** Add an OpenAI-compatible image server or a ComfyUI workflow and use it like any other provider (Settings → Providers).
- **Workflow dock.** Seven workflows keep their controls in a dock under the picture, and the main button shows progress, stops the run and names what is missing (Create).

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

- **Add workflows** in Create lets you choose extensions for tasks such as Visual Perception and Relight. Default and Styles stay built in.
- On first start, Studio downloads compatible starters and installs them turned off. Review the permissions for Remaster, Character Sheet, Camera View, Sprite Sheet, Timeline Frame, Visual Perception and Relight. Uncheck any you don’t want or choose **Skip**.
- Sprite Atlas, Animation Sequence, Character Lab and Cinematic Storyboard are separate downloads. Enable installed workflows in **Settings → Extensions**. You can do that offline, though a model or provider may still need a connection.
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

- The [upgrade guide](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#mcp-changes-since-030) lists the changes.
- Agents can organize, rename, move, restore and import images, within the access level you choose (Settings → Maintenance).
- A browser agent can use the same tools from the open Studio page.
- Cozy Studio is registered for Grok Build in the checkout.

### Interface, Jobs and setup

- Jobs is a full view with Active, Review, Failed and Done, job details and a log (navigation rail → Jobs).
- The status bar shows providers and usage, agent activity, ComfyUI and Restart Studio.
- On Windows, a tray icon shows the server state; a click opens Studio, and its menu starts, restarts or stops the server.
- New typefaces for the interface, titles and code.
- A guided setup covers the Library, making images, styles, workflows and agents (Help).
- Eight surface themes, light, dark or system mode, spacing, motion and sounds (Settings → Appearance).
- Much more of the interface is in Spanish (Settings → General).
- An available update shows its release notes before you install it (Settings → Updates).
- An installed prerelease is offered the next stable release. A stable installation never sees a prerelease.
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

- The public repository history was replaced once, so a 0.3.0 Git checkout cannot fast-forward. Follow [Git checkout](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#update-a-git-checkout).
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

Studio updates the database on the first start, from schema version 25 to 47. It saves a copy of the old database in `.studio/state/pre-migration/` first. See [the list](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#database-changes).

Do not open the same data with 0.3.0 after the update. Restore your backup instead.

### Known limits

- Similarity search has no engine for Intel Macs, and shows at most 100 matches.
- Suggest looks at the newest 5,000 images and lists up to 20 groups.
- Move to workspace has no undo.
- Relight is experimental with ChatGPT.
- Code extensions are not sandboxed; turn on only extensions that you trust.
- Some server messages are still in English.
- Portable ZIPs are unsigned. Only the Windows x64 ZIP is runtime-verified; the others are cross-built.
- Cozy Organizer is in beta.

### Upgrade

For people:

- Back up first, then follow [Update a portable ZIP](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#update-a-portable-zip) by hand: 0.3.0 does not offer a prerelease in Settings.
- From 1.0.0-beta.1, **Settings → Updates** offers 1.0.0 when it is out. Keep your backup until then.
- **Keep your workflows** offers previously enabled workflows for review and respects opt-outs. The first time you enable the official run extensions, Studio verifies copies of earlier runs and keeps the originals. [Recover earlier runs](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#recover-earlier-runs) before retrying a blocked copy. Cozy Organizer remains optional.

For agents that update a setup:

- Follow the [agent checklist](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#for-agents). After the first start, `GET /api/health` reports `storage.schemaVersion: 47`.
- MCP: `studio_status` reports usage in `usage`. The `organizer_` tools exist only while Cozy Organizer is installed and on. See [MCP changes](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#mcp-changes-since-030).
- Settings: new keys for tagging, thumbnails, wildcards, helpers and duplicate imports. The old workflow switches are no longer editable. See [Settings keys](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#settings-keys).
- Data: input images move to `.studio/inputs/` only when the user selects **Move images**; the database backup is in `.studio/state/pre-migration/`. Do not move, delete or restore Library data on your own.

## [0.3.0] - 2026-11-23

Styles linked to workspaces, clearer jobs and providers, and a faster large Library. [Release notes](https://github.com/gvastethecreator/cozy-studio/releases/tag/v0.3.0).

## [0.2.0] - 2026-11-11

Better Library browsing, image actions and workspace organization. [Release notes](https://github.com/gvastethecreator/cozy-studio/releases/tag/v0.2.0).

## [0.1.1] - 2026-11-03

The first public portable release. [Release notes](https://github.com/gvastethecreator/cozy-studio/releases/tag/v0.1.1).
