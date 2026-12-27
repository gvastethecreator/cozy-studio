# User guide

For installation and your first image, start with the [README](../README.md#quick-start). If something is blocked, use [Troubleshooting](TROUBLESHOOTING.md).

## Find a setting

Open **Settings** from the navigation rail. Settings starts in **General**. Search opens the matching section and focuses its control. Each change saves at once: text when you leave its field or press Enter, and a slider when you release it. A notice names the change, and **Undo** in it restores the previous value. If a change cannot be saved, Studio restores the old value, says so and offers **Retry**. Full control for agents and spending ChatGPT credits ask before they apply.

An invalid or empty filename template is not saved. The field explains the problem and names the template that Studio still uses. Press Escape to restore it. Provider settings and the setup guide's **Open in Settings** open **Providers**.

| Section             | Use it for                                                                          |
| ------------------- | ----------------------------------------------------------------------------------- |
| General             | Language, startup workflow, workspace results in Create and the review list         |
| Appearance          | Theme, accent, text and motion, interface sounds and panel positions                |
| Providers           | Sign in, provider selection and model execution defaults                            |
| Styles              | Install style packs; your own styles and what new styles start with                 |
| Wildcards & helpers | Wildcard options and lists; turn prompt guides on or off and pin them               |
| Library             | Bring in images and repeated files; rename tags and collections; the details panel  |
| Workspaces          | Create, rename, export or delete workspaces, with their styles and folders          |
| Folders & names     | Generated image destination, subfolders and filename templates                      |
| Extensions          | Install and manage code extensions, workflow permissions and local models           |
| Agents              | Connect an agent, its access, allowed import folders and prompts for a check        |
| Maintenance         | Library health and size, thumbnails, copies, database, logs and repair              |
| Version & help      | Installed version, updates, restart, the setup guide, shortcuts, links and licences |

A direct workflow link takes priority over the startup workflow.

### Agent access

Settings → **Agents** connects an agent to Studio. Choose yours, copy the command or the lines for its settings file, and open a new session in the agent. When it calls Studio, its name and its last call show at the top of the section.

**Agent access (MCP)** sets what a local agent can do:

- **Off**
- **Read only** (the default)
- **Organize**: also changes tags and collection memberships, undoes organize changes, saves smart collections, creates workspaces, restores images from the Trash and edits wildcard lists. It can ask you to approve a model download
- **Full control**: also generation, imports, settings, style packs and updates

To let an agent import local image references by path, set **Agent access (MCP)** to **Full control**. Studio asks before it gives Full control. Add its folder under **Allowed import folders**. The permission includes subfolders. An empty list turns off import by path. Studio copies and optimizes the image and does not change the source. See [Studio MCP](mcp/contract.md#import-an-image-reference) for the limits and tool inputs.

## Find, select and compare images

The header labels **Workspace** and **Workflow** separately. Workspace chooses the Library: its images, tags and collections. Workflow chooses the creation tools.

While a filter is on, its button in the toolbar shows your choice. Tags, **Unorganized** and **3D models** show as chips in the search field. The number of images that match and **Clear filters** are beside the filters. When filters leave nothing to show, the Library says how many images they hide. The **Inputs** view stays on when you reload the page; opening another workspace goes back to **Outputs**.

Library search, Favorites and sorting apply to the whole workspace before the results are paged. Selections stay with each workspace while you search or load more images. The selection bar shows how many selected images are not shown now. Download, convert and **Move to Trash** act on that full selection. **Move workspace images to Trash** shows a fresh count and includes images hidden by filters.

Click an image to select it. Ctrl-click (⌘ on macOS) adds or removes one image, Shift-click selects a range, and a drag on empty space draws a selection box. Double-click an image, or press Enter on it, to open the viewer. Ctrl+A selects every matching image, the arrow keys move between images, and Esc clears the selection. With **Details panel** on (in **View** in the Library toolbar or **Settings → Library**), the selection opens a panel on the right: one image shows its preview, prompt, tags and actions; several images show what they share and the selection actions. With it off, the floating selection bar holds those actions.

**Delete workspace**, in the workspace menu in the header, moves the images of that workspace to the Trash and deletes its tags and collections. You cannot delete the default workspace, **Outputs**. When you restore an image of a deleted workspace, it goes to **Outputs**, with its tags but without their old colors.

**Trash** in the navigation rail lists the images you moved there. **Restore** brings them back, and **Restore all** brings back every image in the list. The Trash has its own selection: images you selected in the Library are not selected there. **Delete permanently** and **Empty Trash** remove their files from disk and cannot be undone.

To move images to another workspace, select them and choose **Move to workspace…** in the selection bar, then pick a workspace or **New workspace…**. Each image keeps its tags (a tag missing in the target is created with the same color) and leaves the collections of its old workspace. While workspace folders are on (**Settings → Folders & names**), its file moves into the folder of the new workspace; otherwise the file stays where it is. Studio moves one image at a time: an image that fails stays whole in the old workspace, and the notice says how many moved, were skipped or failed. Select the ones that stayed and move them again. **Undo** in the notice restores the original workspace, file location and collections. After restarting, select the moved images in their destination, open **Move to workspace…** and choose **Undo move**. Studio remembers the latest move of each image. A renamed collection keeps its new name. Studio reports deleted collections and skips them. If you filed an image in a new collection, it stays there. Remove it from those collections first if you want to undo its move. A later move, a missing workspace or a file conflict can also prevent a return.

Select 2 to 9 images and choose **Compare side by side** under **Actions** in the details panel or **More actions** in the floating bar. All images share one zoom and position; **One at a time** switches between them without losing it. Scroll or use the zoom buttons; drag or use the arrow keys to pan. When the grid is taller than the window, the wheel scrolls it and Ctrl+wheel or pinch zooms. **Fit** resets the view, and **Actual size** shows an original at 1:1. Each image shows what differs (prompt, style, model, provider, size). **Pick** marks your favorite. A missing original shows an error in its own cell.

ZIP downloads show progress and the exported count. A partial download lists the missing count, and **Retry missing images** puts those images in a separate ZIP. If every image fails, no empty ZIP is downloaded.

Open **More image actions** on a result or Library image. **Copy image**, under **Copy**, puts a full-size PNG on the clipboard, preserving transparency. Allow clipboard access for Studio in your browser if prompted. Under **File**, **Open image in new tab** shows the original file at its own URL. On the computer running Studio, **Open containing folder** opens the saved image’s folder in the system file manager.

### Tags and collections

Right-click an image, or open **More image actions** in Library, the viewer or the workspace canvas, and choose **Organize…**. It shows tags and collections as chips. For several images, select them and use **Tags and collections** in the selection bar. The viewer's details panel has the same controls.

In Create, the result thumbnails sit in a column to the right of the main image. To put them in a row below it, use **View options** in the image toolbar or **Settings → Appearance → Panel layout**. Right-click a carousel thumbnail to act on that image without changing the selected preview. Keyboard users can press Shift+F10 on a focused thumbnail.

**Tags.** Click a tag to add it, and click it again to remove it. To make new ones, type hashtags, such as `#character #boss`, and press Enter. For a selection, a count shows how many images have the tag. Click the tag to add it to the rest, or use × to remove it from the selection.

- Hashtags use lowercase letters, numbers, underscores or hyphens. Accents are supported.
- Each image can have up to 32 tags of up to 64 characters each.
- Existing metadata tags stay in place. If saving fails, the input stays available for retry.
- Tags are saved in the Studio catalog. Original image files do not change.
- Tags and tag colors belong to the current workspace. The same tag name in another workspace is a separate tag with its own color.

**Collections.** Collections work the same way. A new collection contains the selected images. Changes save immediately.

- An image can belong to more than one collection. Collections belong to the current workspace.
- Removing images from a collection, or deleting the collection, never deletes the images.

**Undo.** Click **Undo** on the success notice, or open **Recent changes** in the **Tags** or **Collections** menu. The menu shows the last five changes, including changes made by an agent. Undo the newest active change first. It restores only the tags and memberships that change affected, so earlier ones stay. A newly created collection stays, empty. Studio keeps 20 changes per workspace; Undo does not move, archive or delete images.

**Filter and search.** The **Tags**, **Collections** and **Color** menus filter Library. They stay open while you choose, and count the images that match. Search, Favorites and sorting still apply inside an open collection. **Unorganized**, in the **Show** menu (**Outputs**, **Inputs** or **All**), shows only the images with no tags and no manual collection in this workspace. Images leave that view as you organize them. It includes older imports whose only tags are the source tags that Studio hides.

**Smart collections.** Filter Library and choose **Save** at the foot of a filter menu, or open **Collections** and choose **New smart collection**. Combine search text or hashtags with favorites, Unorganized, provider, workflow, style and a date range. The provider, workflow and style lists show values present in this workspace. Saving opens the collection; its images and count update as matching images change. Search, Favorites and sorting can narrow the view further.

The **Smart** marker distinguishes these collections. Select one, reopen the menu using its name in the toolbar and choose **Edit rules…** to change its filter. Smart collections do not appear in image organization checklists, and you cannot add images to them by hand. An image that only matches a smart collection still counts as Unorganized. Deleting a smart collection removes its rule and leaves every image in place. Library archive export and import preserve the rules.

**Image Search.** Install and enable Image Search in Settings → Extensions. Open Search by similarity beside Library search. Review the local download, then describe a scene or select one image to find similar outputs. Matches appear on the right, closest first. Your Library search, selection and sort stay in place. Select a match to search from it or show it in the Library. **Show in Library** clears the words in the search box if needed and keeps your tags. Double-click or press Enter to browse the matches in the viewer. Escape returns to the panel, then closes it. You can pause indexing and search the images already indexed.

**Suggestions.** Choose **Library actions → Suggest collections…** in a workspace to review groups of images that are in no collection, also when they have tags. Groups come from how the prompts start, then from saved styles, workflows and words. This uses no provider and spends no generation usage. Suggestions cover the newest 5000 images and list up to 20 groups; apply them and choose **Suggest collections…** again to see the next ones. When the workspace has imported references, switch the dialog from **Images** to **References** to group them by the first word of their file name. With a saved visual index, Studio groups remaining references by how they look. Suggest works even when Image Search is off. Edit collection names and tags, and uncheck groups you do not want before applying them. When there is nothing to suggest, **Show unorganized images** closes the dialog and turns on the **Unorganized** filter.

Each selected group is one organize change. If a group fails, earlier completed groups stay applied and the dialog reports the failure. **Undo** restores confirmed changes newest first and keeps any created collections. It stops if a newer change from elsewhere must be undone first. If an apply response is lost, close the dialog and use **Recent changes** in Tags or Collections to check and undo that change before trying again. The dialog cannot undo a group whose result it could not confirm.

Search Library with `#boss` to match that exact tag in the current workspace, or with `#boss #forest` to require both. You can combine tags with prompt text, Favorites and sorting. For metadata tags with spaces, use quotes, such as `#"imported reference"`.

To rename items, choose tag colors or collection emojis, open Settings → **Library** → **Tags & collections**. It shows the tags and collections of the current workspace only. Edit the row, then select **Save** or **Cancel**.

## Keep and reuse creative work

In the viewer, choose **Download** under **Export** to save the image file. The right panel also holds the complete prompt and its copy button. In Create, double-click the image to fit it in the canvas. In the viewer, double-click a point in the fitted image to zoom in there. Double-click again to see the whole image. Click the zoom percentage to return to **100%**, one image pixel per screen pixel.

**Use as reference** adds an image to the references. A result in Create goes first. In the image viewer, **Reuse prompt and settings** keeps the current references, and **Reuse with the original references** brings back those of the result. If an original is missing, Studio leaves your draft alone. Choose **Prompt & settings** in the notice to continue without restoring the missing inputs. Check the provider and model in Create before generating. Reuse keeps the current provider and your current model for Neon and custom providers.

Closing the image editor keeps its instruction and mask for that image and workflow during the current tab session. **Discard draft** clears that edit. With the mask in focus, move the brush with the arrow keys. Hold Shift for smaller steps and Space to paint or erase. While you paint, Ctrl+Z (⌘Z on macOS) undoes the last step and Ctrl+Shift+Z repeats it; in the prompt box the keys undo your typing. This draft does not survive a reload of the tab.

If a creation draft or reference cannot be saved, a notice offers a retry and a local copy. Keep that copy before you close the tab if saving still fails.

While images are generating, the Generate button shows the animated Cozy cup. Hover or focus the button to see **Add to queue** with the current image count. Click it to add that batch to the queue.

### Export and import a Library archive

Open Settings → **Workspaces**, open a workspace with its arrow and select **Export**. It downloads one ZIP with the original images, prompts, favorites, dates, tags, tag colors and collections. Missing files are listed in the archive.

**Import**, above the list of workspaces, accepts a Studio Library ZIP up to 1 GiB and opens a new workspace. The source workspace stays as it was. Studio skips unreadable images and pictures over 64 MiB or 40 megapixels. It lists the reason for each skipped file. Imported files get new IDs; references to local files, jobs and provider credentials are not restored. The metadata-only legacy workspace export remains export-only.

### Check the health of your Library

Settings → **Maintenance** starts with one sentence that says if everything is fine, and with the fix beside it when something is not. Below it you see how much space Studio uses and how many images you made in each of the last 12 weeks. Then there is one row for thumbnails, exact copies, the database, the logs, the Trash and the images of each workspace. Point at a chart to read its numbers. **Rebuild**, **Compact** and **Clean up** say what they will do and ask before they change anything. **Empty** deletes for good the images in the Trash of every workspace, after it says how many. **Delete all…**, in the **Studio data** row, is for starting over: it deletes your Library, the Trash, your settings and styles, and the images inside the data folder, and it signs you out. Image files in other folders stay. You cannot undo it, so export your workspaces first. Nothing else on this page touches your original images.

### Review duplicate images

In Settings → **Maintenance**, use **Find** in the **Exact copies** row to scan the current workspace. **Same file** groups come first: those images have exactly the same bytes. **Looks alike** groups compare visual similarity, so review each one before moving images. Older images get their same-file check during the scan, a few at a time. Later scans reuse successful results and retry files that were previously missing or unreadable.

**Repeated files**, in Settings → **Library** → **Bring in images**, sets what a folder import does when the file is already in the Library: link to the image this workspace has or import a copy, import a copy with a note or leave it out when another workspace has it, and restore the copy in the Trash or import a new one. The defaults are link, import with a note, and restore.

Studio prefers keeping a favorite, then an organized image, then the oldest. Other favorites are not selected automatically. Keep at least one image in every group. **Move to Trash** asks for confirmation, and those images can be restored from the Trash.

## Where your files go

Cozy Studio keeps its own data apart from your images. [Platform support](PLATFORMS.md#default-paths) lists the exact default paths for each OS.

| What                                                                                       | Where                                                                                                       |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Studio data folder: SQLite, settings, references, thumbnails, temporary files, logs, trash | `Library` inside the private app-data folder                                                                |
| Installed style packs                                                                      | `Extensions` in the same app-data folder                                                                    |
| Sign-in tokens for ChatGPT, xAI and Google                                                 | A private file for the current user, never in SQLite                                                        |
| Generated images                                                                           | `Cozy Studio` in your Pictures folder, or the folder you choose in onboarding or Settings → Folders & names |

Input images (Create references, masks, images you or an agent import) are kept once each in the Input Store, `.studio/inputs/` in the Studio data folder. Studio uses the same file for every job that needs that image, also when you upload it in Create and an agent imports it. If you used Studio before the Input Store, a notice in Settings → **Maintenance** recommends moving the older input images there. **Move N images** moves them and updates every image and job that uses them; no image is lost and old links keep working. **Not now** hides the notice until Studio starts again or the count changes. Studio moves them only when you click it, and you can run it again safely.

A portable ZIP has a launcher in its main folder and the application inside `app/`. Start Studio with that outer launcher. It keeps the default Studio data folder, `Cozy Studio Library`, beside `app/`, unless you set `STUDIO_LIBRARY_DIR`.

### File names and folders

Settings → Folders & names can add subfolders and change the file name. The default template is `{timestampUtc}_{generation}_{style}_{prompt}`.

The file name tokens are `{date}`, `{time}`, `{timestamp}`, `{timestampUtc}`, `{generation}`, `{style}`, `{prompt}`, `{workspace}`, `{workflow}`, `{provider}`, `{model}`, `{job}`, `{jobId}` and `{recipe}`.

- `{generation}` is a continuous number with at least six digits. Studio assigns it when a job is queued and keeps it on retry. It continues across days and restarts. Cancelled jobs can leave gaps.
- The default `{timestampUtc}` uses the job creation time in UTC, marked with `Z`, so clock and time zone changes do not reorder files. The custom `{date}`, `{time}` and `{timestamp}` tokens use local time.
- `{prompt}` keeps the first meaningful words of your prompt. `{style}` keeps the style name, or the names of a style mix joined with `+`. An empty token drops its separator.

Folder levels can use workspace, date, workflow, provider and model. The older `recipe` token also names the workflow; when none is selected, it uses `no-recipe`, while `workflow` uses `default`. Custom templates and running jobs keep their captured choices. Existing files stay in place and stay in the catalog. With **Use workspace as the top folder** on, **Move images** moves the images already in the output directory into their workspace folders, and **Undo** next to it moves them back. An image you move to another workspace moves its file too. Renaming a workspace renames its folder; if a program holds one of its files open, the rename stops and nothing changes.

In Settings > Workspaces, open a workspace to find **One folder per collection**. It works while each workspace saves in its own folder. A new image generated with a collection is saved in a subfolder named after that collection, inside the workspace folder. Images without a collection stay in the workspace folder. Turning it on moves no existing file by itself: **Move images** under the workspace shows how many images would move and into which collection folders, and moves them only when you confirm. **Undo** moves them back. Images outside the workspace folder stay where they are; use **Move images** in Folders & names first. Turning it off moves nothing. While it is on, adding an image to its first collection moves its file into that collection's folder, and removing it from that collection moves the file to its next collection or back to the workspace folder. Undo moves it back. An image in several collections keeps its file in the first one; to pick another, use the pin button next to that collection in the image details (**Use as folder**). A filled pin marks the collection that holds the file. If a file cannot move, for example because another app has it open, Studio shows a short notice and the file stays where it is; close that app and organize the image again. Renaming a collection renames its folder; if a file cannot move, the collection keeps its old name and Studio says why. Deleting a collection moves its files to their next collection, or to the workspace folder. Neither has an undo: rename it back to move the folder back.

Downloads and ZIP exports keep their file names. Duplicate names in a ZIP get a numeric suffix. Studio never writes outside the registered folders and never overwrites existing outputs. The Library opens with the newest images first unless its URL selects another order.

### Embedded metadata

New PNG, JPEG and WebP results carry the compiled generation prompt and the requested or captured image model inside the file, with the workflow, output settings and generation date. When the server explicitly reports an image model, Studio adds `reported_image_model`; this may be a generic identifier. Codex app-server does not report its internal image model, so its model field is `unknown`. Studio writes metadata without recompressing the image, and original downloads and ZIP exports keep it. Sharing the original file also shares this prompt.

Existing images are not rewritten automatically. A manual metadata rewrite rebuilds the prompt from the saved job with the current provider compiler.

### Convert or compress images

Use the image action in Library, the image viewer or a workflow result. For several images, select them in Library and choose **Convert or compress**. Choose JPG, WebP or PNG.

- JPG and lossy WebP have a quality slider. WebP also offers lossless encoding. PNG has lossless compression levels.
- JPG fills transparent areas with the chosen background color.
- Keep metadata on to keep the embedded prompt, model and EXIF, or turn it off to remove descriptive metadata. Color profiles stay, to keep the appearance.
- Use PNG for 16-bit images. Lossless WebP accepts only 8-bit sources.
- Animated images are not supported.

Save copies in the current output folder and Library, or prepare a download (a ZIP for several images). The originals do not change. The result shows the actual file sizes; conversion does not always make a smaller file. You can retry failed items without repeating completed ones.

### Change storage locations

The setup guide walks through the Library, a way to generate, styles, workflows and agent access. Only the Library is required, progress is saved, and you can reopen it from **Help** in the navigation rail or **Settings → Version & help → Setup guide**.

The setup guide shows the actual images destination. Studio uses the Pictures folder that your OS reports. To use another images folder for new jobs, change it in Settings → Folders & names. Existing files do not move.

To group new images by workspace, turn on **Use workspace as the top folder** in Settings → Folders & names. Studio adds a workspace subfolder inside the selected output directory, before any other folder levels. Jobs already in the queue keep the destination captured when they were submitted.

To use another Studio data folder, set an absolute `STUDIO_LIBRARY_DIR` in `.env.local`. `STUDIO_IMAGES_DIR` sets the default images folder for a new data folder. Paths must be absolute for the OS that runs the server. Studio keeps an existing images destination or `STUDIO_LIBRARY_DIR`, and it does not migrate an older data folder automatically.

```env
# Windows
STUDIO_LIBRARY_DIR=D:\Cozy Studio Library

# macOS
STUDIO_LIBRARY_DIR=/Users/<your-user>/Cozy Studio Library

# Linux
STUDIO_LIBRARY_DIR=/home/<your-user>/Cozy Studio Library
```

### Import external images

**Settings → Library → Bring in images** lists every folder Studio imports from. ComfyUI comes first, then the folders you add with **Add folder…**. Each row says how many new images the folder holds, and its button imports them all. Open the row to choose only some by their picture: click one, or hold Shift to choose every one up to it. The latest images come first. Studio copies the images to the workspace you pick under **Save to workspace**; the originals stay where they are, and nothing is copied until you import. An image you import is no longer listed as new. A file that fails stays chosen, so you can retry it.

**Remove folder** makes Studio forget the folder. It deletes no file and keeps the images you already imported. Adding a folder here does not change where new images are saved.

## Style packs

Your own styles appear under **Styles → My styles** even without a pack. To browse packs, open **Settings → Styles → Discover**. You can preview sample cards before installing a pack.

- The default sources are the public `gvastethecreator/cozy-styles` repository, which holds style packs, and the public `gvastethecreator/cozy-extensions` repository, which holds the official code extensions such as Organizer. Neither needs a token. Browse the styles at <https://gvastethecreator.github.io/cozy-styles/>. Code extensions appear under **Settings → Extensions**, not in the pack browser.
- To add sources, set `STUDIO_EXTENSION_REMOTE_SOURCES=owner/repo,owner/repo`. A private source also needs `COZY_STYLES_GITHUB_TOKEN` in `.env.local`.
- To use packs built on this machine, point `STUDIO_EXTENSION_SOURCES` at their build folder.
- To pick a specific starter pack on first run instead of the source's `default: true` entry, set `STUDIO_DEFAULT_STYLE_PACK` in `.env.local`.

If someone shares a private pack hub with you, choose **Discover** in Settings → **Styles** and open **Private packs**. Enter its link and password, and select **Unlock**. Studio checks the password with the hub and lists the hub's packs there. **Forget** removes the hub. Studio keeps the password in a private file next to its sign-in tokens, not in Studio Settings.

Each pack downloads with small thumbnails. Turn on **Full-quality cards** to also download its large sample cards. An update keeps the cards you already have. After you install or remove a pack, reload Studio to see the change in Styles.

When a starter or compilation pack copies styles from full packs (`copiedFrom`), installing the full pack hides the matching duplicate copies so a style never shows twice. Editorial collections, category display names, pack icons and themes come declaratively from your installed packs, and collections list only what your installed packs contribute.

## Code extensions

A code extension can add workflows in Create, views in the rail or tools for agents. Studio installs code extensions turned off. Review what an extension can do before you enable it. Its interface runs in the Studio page and its server code runs in a separate process on this computer.

- The list groups extensions by what they add: **Workflows**, **Tools** and **Providers**. Point at a name to read what it does, or open its details. **Open** takes you to the extension's view, or to Create with its workflow selected. An extension that asks for a new permission comes first, with the reason.
- Extensions your sources publish sit in the same groups with **Install**. It copies the files and then asks whether you want to turn the extension on. Cancel keeps it installed and off. Agents cannot install, remove or turn on a code extension.
- **Organizer** (beta) tidies loose Library images into collections with tags. Studio does not install it for you: install it here when you want it. Open it to see the plan as cards, take out what you do not want and choose **Tidy**. Undo reverses the whole run. A workspace with many images takes several runs.
- **Cutout** removes image backgrounds on this computer. Choose **Remove background** on Library images, or open Cutout and drop files. With its model downloaded, it cuts each image as you open it, and you save the ones you like.
- **ComfyUI Starters** starts and stops ComfyUI from Studio and adds ready models to **Create → provider menu → ComfyUI models**.
- An official extension, released by the Cozy Extensions project and verified at install, turns on with its switch. While it is off, the row says what it can do. If an update asks for a new permission, Studio asks you again before it runs.
- Any other extension opens a dialog first. The dialog shows the extension id, the publisher, the source, the agent tools and each permission. Turn on only extensions you trust: extensions are not sandboxed.
- The permissions to read your wildcard lists and to read helpers let an extension read them through Studio, the same way agents do. Lists and helpers you turned off stay hidden from it. Lists and helpers an extension ships need no permission; they show once you turn the extension on.
- Open the details of a row for its version, source, permissions, local model and actions. Turning an extension off stops its process and removes its rail item. **Remove** deletes the extension files and keeps its data. **Erase data** backs up the data folder first, then removes it.

To use extensions built on this machine, add their build folder (for example `cozy-extensions/dist`) to `STUDIO_EXTENSION_SOURCES`. Such a dev folder never counts as official and always uses the dialog the first time. After you turn an extension on once, rebuild it and select **Reload**: Studio runs the new build without asking again.

## Providers

On a new installation, if ChatGPT is signed out, Studio uses the first image provider you connect as the default. It never selects Codex automatically. Choosing a default in Settings takes precedence, even if you choose ChatGPT before signing in. Existing installations keep their choice.

Use the provider control in the Create footer to choose the provider for the next image job. It shows readiness, and Studio Settings saves the choice. A connected session confirms authentication, not available quota.

### ChatGPT (recommended)

Sign in from Settings → Providers. With ChatGPT **In use**, choose its image model in the same row. The default stays GPT Image 2.5 Flare. The composer can override it for a draft; choose **Account default** to use Settings again. Regenerate keeps the result's requested image model.

The static-image choices include `gpt-image-2.6-flare` and `gpt-image-2.6-sunburst` as requested aliases. ChatGPT may report a generic identifier such as `gpt-image-2-codex`, which does not confirm the exact variant. Job details show **Requested image model** and **Image model reported by ChatGPT** separately; older jobs may have no report. GIF generation remains available only through the OpenAI Images API.

These jobs do not create Codex turns, so they do not spend the Codex app-server usage. They can still reach the ChatGPT HTTP usage limit. This path is not a second subscription. When its usage window is used up, jobs can spend the account's ChatGPT credits, which cost money; check the usage state before generating. The status bar, the composer and Setup show that state, and the status bar shows the credit balance. ChatGPT does not report a price per image, so Studio reads the balance before and after each job that spends credits and records what each image cost; the ChatGPT usage popover and the spend confirmation show the measured credits per image. Jobs that run at the same time share one balance drop, and credits spent outside Studio while a job runs count on that job. In Settings > Providers, "When the ChatGPT window is used up" picks what Studio does then: ask before using credits (the default), use credits, or stop at 0%. Agents follow the same setting.

### Codex

Codex uses local `codex app-server` and your `codex login`. Choose it only when you want that route. If the Codex path or app-server support is unclear, run `bun run runtime:doctor`. Do not set `STUDIO_CODEX_CLI_PATH` to a `node_modules/.../vendor` binary. Use a supported launcher, such as the desktop binary or `codex.cmd`.

### Grok Imagine

1. Sign in with xAI from Studio Settings, add an xAI API key there, or set `XAI_API_KEY` in `.env.local`. For local CLI generation, use Grok Build 0.2.114 or later, below 2.0, and sign in with `grok login`.
2. Make sure that `bun run providers:preflight -- --provider=grok` reports `canAttempt=true`.

Grok Build keeps its CLI login under `GROK_HOME`. Grok Build 2.x and Agents Window can connect to Studio through [MCP](mcp/contract.md#grok-build). Default supports Grok, including its optional styles. Other workflows offer Grok only when they declare Grok support, so use Default when you want Grok. With references, Grok edits the image; without them, it generates a new one. Each Grok job makes one image, so a batch makes one job per image.

### Google Nano Banana (Untested)

1. Open **Settings → Providers**, choose **Add key** on **Google**, and paste a restricted Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey). Studio verifies the key live before saving it in its private local credential file. (`GOOGLE_API_KEY` or `GEMINI_API_KEY` in backend environment variables also works and takes precedence.)
2. Optional: if you prefer Google Cloud OAuth instead of an API key, expand **Google Cloud OAuth (Advanced)** inside the Google card, enter your Desktop OAuth Client ID and Google Cloud Project ID (with the Generative Language API enabled and your account added to test users while in testing), then connect Google there. (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_CLOUD_PROJECT_ID`, and optional `GOOGLE_OAUTH_CLIENT_SECRET` env vars are also supported.)
3. Make sure that `bun run providers:preflight -- --provider=google` reports `canAttempt=true`.

Nano Banana 3 (`gemini-nano-banana-3`) uses the Gemini Interactions API; older models use `:generateContent`. An API key takes priority over OAuth. Both direct API routes use the Cloud project billing and quota, separate from Antigravity and Flow.

Google can generate Sprite Sheets, Sprite Atlas rows, Animation Sequence frames and Character Lab images. Enable optional workflows in Settings → Extensions. Choose **Generate** under Operation for these workflows. For a Sprite Sheet without a reference, choose both a view and a style. Check the grid before slicing it. Use Nano Banana 3 for transparent PNGs and Visual Perception maps.

The existing default remains `gemini-nano-banana-2.1` (1K, 2K or 4K). Select **Nano Banana 3** for 1K, 2K, 4K or 8K, native transparent PNGs, up to 14 image references, and adjustable thinking. Its direct upscale and layered SVG operations are available in Create; use a prompt for layer decomposition, object isolation, segmentation, depth or surface-normal maps. Studio files all returned assets in order. Precision Inpaint submits a matching PNG mask, and MCP can supply a catalog PNG as a separate mask. Saved results keep the model and options. Studio also supports `gemini-3.1-flash-lite-image` (1K), `gemini-3.1-flash-image` (512px, 1K, 2K or 4K) and `gemini-3-pro-image` (1K, 2K or 4K). You can switch models and output sizes directly in **Create** or in **Settings → Providers**. Saved jobs keep their selected model. See [Google's image model guide](https://ai.google.dev/gemini-api/docs/image-generation).

**Billing:** Gemini API requires its own billed project. Flow credits do not pay for API requests. Eligible Google AI Pro and Ultra users can claim separate monthly developer Cloud credits under [My Benefits](https://me.developers.google.com/benefits) and apply them to the billed project; check [billing eligibility and prepaid balance requirements](https://developers.google.com/profile/help/faq) and [current image prices](https://aistudio.google.com/docs/pricing#gemini-nano-banana-3). A key or successful model listing does not prove that generation is funded. Studio does not spend credits for a preview plan.

Source images must be in the Library or uploaded through Studio. Requests too large for the 20 MB inline limit use the Gemini Files API, with local per-image and group memory limits. Uploaded files expire at Google after 48 hours. Native interactions are stored by Google to support continuation; a previous interaction ID only works while the provider retains it (the paid-tier default is 55 days; project settings can change this). Search grounding is not enabled: Google's [grounding conditions](https://aistudio.google.com/docs/terms#grounding-with-google-search) require associated search suggestions and restrictions on storage that need a separate product flow. Native video inputs are not supported by the image-only Studio composer. Live Nano Banana 3 generation has not been verified yet.

### Nano Banana through Antigravity

1. Install the official `agy` CLI. If you are not signed in yet, click **Sign in with Antigravity** in **Settings → Providers** (which opens `agy acp --login`), finish Google sign-in, and click **Refresh status**.
2. Or verify from a terminal with `agy models` and `bun run providers:preflight -- --provider=antigravity` (`canAttempt=true`).
3. Select Antigravity in Studio. By default Studio picks a lightweight Flash orchestration model (such as `gemini-3.8-flash-low`) so image jobs don't burn heavy reasoning quota. Nano Banana runs behind the CLI through `generate_image` or the built-in `image-generator` subagent, and Studio shows your live 5h/Weekly quota and G1 credits in Settings and the status bar.

Studio never reads or copies Antigravity credentials. It runs one sandboxed headless conversation in a temporary workspace, imports one validated image and leaves Antigravity's own artifact history in place.

In **Settings → Providers** or the provider step of setup, expand a provider to see its setup steps. The step to do now is highlighted. A problem shows beside the step that fixes it. For Google, OpenAI, fal, Replicate and Neon, **Copy agent prompt** copies public instructions only. Paste the credential yourself in Studio. Never send it in chat. The agent can check readiness with `studio_providers`.

### Neon AI Gateway (Untested)

1. In [Neon Connect](https://neon.com/docs/ai-gateway/get-started), choose your branch and create a token with `ai_gateway:invoke`. Neon uses [prepaid credits](https://neon.com/docs/ai-gateway/prepaid-credits). The minimum purchase is $5 and you need at least $2 remaining to make a request.
2. In a supported project, open **Connect → AI Gateway → Copy snippet**. In **Settings → Providers → Neon AI Gateway**, paste both lines into the masked field. You can also paste one at a time, including a full endpoint. Studio checks the connection as soon as it has both values. Studio keeps only its origin. Each field shows its source and has its own Replace and Remove actions. The server variables `NEON_AI_GATEWAY_TOKEN` and `NEON_AI_GATEWAY_BASE_URL` override the corresponding saved values.
3. **Check connection** refreshes the branch catalog immediately without generating anything. A locked model shows what to do. If Neon requests a billing country even with a positive balance, try adding a payment card with that country under **Billing → Payment info** and check again. [Neon supports Free accounts](https://neon.com/docs/ai-gateway/models#model-access). Other locks can involve credits, verification or a daily limit. If the list contains no compatible models, check the branch address. Studio caches the list for one minute and shows built-in choices when offline.
4. In **Create**, select an enabled image model. Gemini accepts up to 14 references and no masks on this route. **Nano Banana 3** returns JPEG at up to 8K. Every model requires prepaid credits. New image models start at 1K square with no references or price estimate. GPT Image 2 makes 1K, 2K and 4K images in 10 ratios, from `21:9` to `9:16`, and accepts up to 16 input images without masks. Create shows the exact pixels: `3:4` is 1152 × 1536 at 1K, 1536 × 2048 at 2K and 2448 × 3264 at 4K. Studio asks for medium quality at every size, as it does with ChatGPT. The request, with its images, can hold up to 32 MiB. Neon documents only the minimum size, so it could refuse a size or an edit. If it refuses a size, the job says so and Studio does not send it again. For the host model, Studio prefers GPT-6 Luna and otherwise selects the cheapest enabled compatible host by combined input and output token rates. The host’s tokens also cost money.

For Styles without references, any enabled image model works. Gemini and GPT Image 2 also run workflows for multiple references, precise edits and exact layouts. Neon cannot supply the registered PNG maps required by Visual Perception. If the selected model cannot run the workflow, choose **Change model** to see compatible options. Studio keeps your choice until you change it.

Open a finished image’s details for the estimated image output cost. Studio uses reported image tokens and the branch rate when available, then the published size price. If neither is available, the price is unknown. Text and thinking tokens can cost extra.

[Published image prices](https://neon.com/docs/ai-gateway/overview#available-models) in USD exclude separately billed tokens. GPT Image 2 has no price per size. When Neon reports its image tokens, Studio uses the [OpenAI rate](https://developers.openai.com/api/docs/pricing) of USD 30 per million, because Neon [adds no markup](https://neon.com/docs/ai-gateway/models#pricing).

| Model                  | 512 px | 1K       | 2K       | 4K       | 8K    |
| ---------------------- | ------ | -------- | -------- | -------- | ----- |
| Gemini Nano Banana 3   | —      | 0.034    | 0.050    | 0.113    | 0.340 |
| Gemini Nano Banana 2.1 | —      | 0.034    | 0.050    | 0.113    | —     |
| Gemini 3.1 Flash Image | 0.045  | 0.067    | 0.101    | 0.151    | —     |
| Gemini 3 Pro Image     | —      | 0.134    | 0.134    | 0.240    | —     |
| GPT Image 2            | —      | Variable | Variable | Variable | —     |

A compatible Prompt Wizard release can use Neon separately for analysis, chat and image generation. Choose Neon in the extension and check the model before sending. Text and images go to the gateway and the model provider. Review [data retention](https://neon.com/docs/ai-gateway/data-retention) before sending sensitive content.

### Other untested providers

Settings marks these adapters **Untested**. They follow each API's documented request shape but have not run against the live service. Each one shows Setup until its key or endpoint exists.

To add a key, open **Settings → Providers**, choose **Add key** on the provider and save its API key. Studio keeps the key in the OS credential store (Windows Credential Manager, macOS Keychain or the Linux Secret Service), or in a private file when the OS store is not available. Settings shows where the key comes from and only its first and last four characters. An environment variable such as `FAL_KEY` wins over a saved key.

- fal.ai: a saved key, or `FAL_KEY` or `FAL_API_KEY`. `FAL_MODEL` overrides the model. With the default FLUX Schnell model, Studio adds exclusions to the prompt.
- OpenAI Images API: a saved key, or `OPENAI_API_KEY`. When a pack supplies descriptions for artist names, Studio uses them in the pack’s style text for this provider and leaves your prompt alone. `OPENAI_IMAGE_MODEL` overrides `gpt-image-2.6-flare`. In **Settings → Providers**, choose **Use** on OpenAI, then pick Flare or `gpt-image-2.6-sunburst`. For a direct animation, choose OpenAI in **Create**, describe the motion without references, and select **Animated GIF**. Studio saves the returned GIF in the Library. For GIFs and for ratios outside the three canvas shapes of GPT Image 1 models, Studio asks for the ratio in the prompt. The returned dimensions can differ. GIF generation requires the API provider; Studio's ChatGPT subscription route currently rejects it.
- Replicate: a saved token, or `REPLICATE_API_TOKEN`. `REPLICATE_MODEL` overrides `black-forest-labs/flux-schnell`. The default model takes text only. For other models, Studio checks the model’s inputs before sending images. It uses `negative_prompt` for exclusions when the model declares that field and otherwise adds them to the prompt.
- ComfyUI local: the server URL saved on the ComfyUI card in Settings, or `COMFY_API_URL` or `COMFYUI_API_URL`, which win over it. Runs also need `COMFY_WORKFLOW_TEMPLATE_PATH`. Put `{{prompt}}` in the workflow where your text goes. Without a separate `{{negativePrompt}}`, exclusions go into the prompt.

### Custom providers

You can add any image server that speaks the OpenAI Images API, or a ComfyUI workflow, on this computer or online. Open **Settings → Providers** and choose **Your own… → Your own server or workflow**, beside **To connect**. The provider opens on its own page; **Providers** at the top takes you back to the list. When editing an existing provider, choose **Save** to keep changes or **Cancel** to leave. Studio asks before discarding unsaved changes.

1. Enter a name, the server address (for example `http://127.0.0.1:8080/v1`) and the model. Use `https://` for a server on the internet. `http://` works only for this computer, and for your local network with a warning.
2. Under **Key**, choose a bearer key, a key in a named header or **No key**. Select **Add provider**. If the server requires a key, choose **Add key** on its row and save it. Until you do, the row shows **Needs key**. Studio keeps it in the same private key store as other providers.
3. Choose **Test connection**. It reads the server's model list and never generates an image.
4. Pick the provider in **Create** like any other provider.

For a **ComfyUI workflow**, choose that kind, enter the address ComfyUI prints when it starts (for example `http://127.0.0.1:8188`) and drop a workflow file on the page, or click to choose one. In ComfyUI, open the workflow and use **Export (API)**, or use a PNG that ComfyUI saved; Studio keeps a copy of the workflow and blanks any value that looks like a key, and a badge says how many it blanked. When the workflow was built in ComfyUI's App Mode, Studio starts from the inputs and output marked there. Studio then picks the inputs it sets: the prompt, the negative prompt, the seed, the width and height, the batch size and an input image. Check each choice; each list shows every text or number input of the workflow by its node title, and **Not used** leaves an input as saved. Before each run Studio writes your prompt, a new seed, the size from the composer and a batch of 1 into those inputs, and nothing else. A workflow with an input image takes one reference image in Create. **Output** names the node whose image Studio keeps; **First image of any node** keeps the first image ComfyUI returns. **Inputs in Create** lists other inputs, such as steps or a LoRA strength, that Create shows under **Options** for each run; an empty field keeps the workflow's value, a dot marks a value you changed, and **Reset** goes back to the workflow's values. Inputs named like keys cannot be shown. A local ComfyUI needs no key. **Test connection** asks ComfyUI whether it has every node of the workflow; it never queues a prompt, and it refuses partner nodes that spend credits.

**ComfyUI models**, in the provider menu of Create and under **Your own…** in Settings → Providers, lists ready ComfyUI workflows from extensions you turned on in **Settings → Extensions**. Each row shows the task, the graphics memory it needs, the model license and the size; **Non-commercial** marks a license that does not allow commercial use of the model. Start ComfyUI there if it is off. **Download** adds a normal ComfyUI provider that uses the ComfyUI Studio found running (you can change the address on its page) and downloads its files into the models folder named at the bottom; when it finishes, Create uses it. The provider keeps working if you turn the extension off. When ComfyUI lacks a model file, the provider's row lists each missing file with its models folder and size, and Create keeps **Generate** off until the files are in place. **Set up** (on the row, and next to the notice in Create) shows the ComfyUI models folder Studio found on this computer, each file with its size and license, the total and the free space on that drive; nothing downloads until you click **Download**. Studio adds new files only: it never replaces, renames or deletes a file in that folder, checks each download against its pinned SHA-256, and deletes only its own partial file when one does not match or when you cancel. An interrupted download resumes next time. **Copy links** copies the download links and **Open folder** opens the models folder, if you prefer to add the files yourself; then choose **Check again**. Studio matches files by name, so a file in a subfolder counts. An agent’s request appears under **To connect**. Choose **Review** for an existing provider or **Add and review** for a new preset.

A new provider shows **Untested** until one of its jobs finishes. Under **Limits and price** you can set the sizes and aspect ratios it accepts, the images per run, the jobs it runs at once, a timeout, and your own price estimate per image, which agents see in their plans. An OpenAI-compatible server also has **Request**, for fixed extra input values. Open the provider's row for **Test connection**, **Edit**, **Export** and **Remove**. **Export** saves the provider as a `.cozy-provider.json` file without its key; **Your own… → Import a provider file** shows what a file contains before it adds it. Removing a provider also removes its key; its images keep its name.

Google's Gemini API key and optional OAuth client settings are saved from their own Settings card into Studio's private `0600` credential file. On a host without an OS credential store, set `STUDIO_SECRET_STORE=file` to keep saved keys in the private file. Never put Provider Secrets in SQLite, logs, screenshots, docs or committed files.

## Workflows

Open **Create → Workflow**. Choose **Default** for an ordinary image or add styles to it. The picker shows named workflows once you enable their extensions. Choose the workflow that opens at startup in **Settings → General**.

### Add or re-enable a workflow

1. On a new installation, Studio downloads compatible starters from its official catalog. It verifies them and installs them turned off. **Review starter workflows** preselects the available starters. Uncheck any you don't want and read the permissions for your selection. Enable only code you trust, or choose **Skip** to leave everything off.
2. To add a workflow later, choose **Add workflows** in the picker. **Installed · Off** needs only your approval. **Download required** needs a connection first. Select the workflows you want, review their permissions and choose **Enable selected** or **Install and enable**. If a download changes before you confirm, review the new version.
3. Turn a workflow off or back on in **Settings → Extensions**. Turning it off hides its editor and preserves images, jobs and saved recipes. If you remove a starter, Studio won't reinstall it at every launch.

If the catalog is offline or no compatible starter is available, keep using Default and Styles. You can enable installed copies offline. Some workflows still need a model download or an online provider. Reconnect and retry **Add workflows** for missing copies.

After an update, **Keep your workflows** offers previously enabled workflows for review. For earlier runs, follow [the upgrade guide](UPGRADING.md#recover-earlier-runs).

### Examples once enabled

- Visual Perception makes segmentation, depth, normals and G-buffer sheets from an image. Add a reference and choose **Masks**. Select **Points & boxes** to mark the image directly. If you use **By prompt**, select **Open point and box annotator** to add marks. Click the picture to add a point or drag to draw a box. Drag a mark’s number to move it. With the number in focus, the arrow keys move it, Shift with the arrows resizes a box, and Delete removes it.
- Relight changes the key light of an image.
- Camera View composes a subject from a described camera angle and takes no reference image.
- Timeline Frame prepares neighboring storyboard frames. **Before** and **After** say on which side of the selected frame the new one goes, and the strip shows its place. Animation Sequence owns frame sequences and GIF export. Sprite Atlas assembles frames into a sheet for games.
- Sprite Sheet: press a cell on the sheet to say what goes in it; Enter goes to the next cell. While the page is open, a smaller grid keeps the prompts of the cells it hides and gives them back with the larger grid. Without a picture, choose a style: Studio then uses a front view until you choose another.
- Character views share the source character within a workspace. Each keeps its own action, prompt, appearance, format and background drafts.
- Style packs can ship wildcard lists (`files.wildcards`); they show in the `@` menu and the wildcard browser.
- Style packs that ship declarative component atlases (`files.components`) open their finishes, layouts and recipes in Component Studio. It exports a digital PNG composition and does not certify a physical print process.

### Wildcards

A wildcard list is a text file with one entry per line. In the Create prompt, type `@` and start a word (for example, `@sky`). Choose a list to insert a chip. Pick a word from the menu to pin that one value; **Alt+Enter** writes it as plain text. Click a chip to choose **Random** (uses the batch settings) or pin one entry; **Advanced** turns it into plain text or edits its token.

- **Settings > Wildcards & helpers > Add starter lists** copies a **Starter** collection into `Wildcards/starter/`: common prompt terms in English for subjects, people, places, sky, light, camera and look. They are yours to edit or delete. Adding them again restores only the missing lists and never overwrites one you changed.
- Lists live in `Wildcards/<collection>/<category>/<list>.txt` inside the Studio data folder. When there is none yet, the `@` menu offers to open that folder. Lines starting with `#` are comments; `3::red` makes an entry three times as likely.
- An entry can name another list, such as `a knight with @{head/haircuts}`.
- Prompts pasted from other tools that use `__list__` become chips when the list exists.
- A chip for a list that does not exist is red, and a message under the prompt says why.
- Installed style packs and extensions can bring lists of their own. While a style is applied, the lists made for it come first in the `@` menu, under **For your styles**.
- **All wildcards…** at the end of the `@` menu, or **Open list** on a chip, opens the wildcard browser: every list by source and category, with search, favorites and each list's entries. Star a list to rank it first; click an entry to insert that one value. **Import** copies lists into a new collection: choose or drop a folder, or a ZIP, TXT, YAML or JSON file.
- **Settings > Wildcards & helpers** turns the `@` menu off, turns sources on or off, and sets **Batch picks**: **Per image** (each image picks again) or **Per batch** (the whole batch shares one pick).
- The negative prompt takes tokens too.
- More ways to write a prompt: `@{head/haircuts*2}` takes two different entries (`*1-3` takes one to three); `@{head/*}` picks from every list in a folder; `@{$hero=heroes/archetypes}` picks once and each `@{$hero}` repeats it; `{red|blue}` and `{3::red|blue}` pick an inline option.
- You can also use wildcards in Styles and workflow fields that support them. The dice control beside the batch count sets how Studio picks the words. Choose **Each image**, **Whole batch** or **Every combination**. Every combination makes one image per combination and asks first, with the count and, for ChatGPT, the credit estimate. The limit is 16 images across all active fields.
- The dice button beside it previews the prompt: three sample prompts with the picked words tinted, and a button to roll again. It is only a sample and costs nothing; the real run picks again. With **Whole batch** it shows the one shared pick, and with **Every combination** the first combinations.
- A list marked as a template in its collection's `collection.json` (`"kind": "template"`) holds whole prompts. Type `@` and the start of its name, then choose a template to insert its text as chips you can edit. In **All wildcards…**, **Save prompt as template** adds the current prompt to `templates/saved` in your **My Wildcards** collection.
- Each image keeps its template, its resolved prompt and its picks. **Reuse prompt and settings** restores the template for new picks (when the image came from a workflow extension that is not installed or is off, the warning has a **Get** or **Enable** button that opens Settings → Extensions on it; nothing installs or turns on by itself); the toast's **Same picks** restores the exact values.

### Helpers

A helper is a short guide for writing prompts: what to name, what to leave to the style, and a few recipe lines. The book button next to the Create prompt shows how many helpers suit the styles you applied, the open workflow and the lists in your prompt.

- Open it to read each helper's Brief and recipes. **Use** puts a recipe line at the caret, with its wildcard chips. Nothing goes into the prompt by itself.
- **Pin helper** keeps a helper on top for every prompt, and for agents too.
- Style packs and extensions can bring helpers. Your own go in `Helpers/<name>/SKILL.md` inside the Studio data folder: the same format as an agent skill, with a `## Brief` section. Studio reads only `SKILL.md`; it never runs scripts from that folder.
- **Settings > Wildcards & helpers** lists every helper by source, with its size. Turn a helper off there and no one gets it, agents included. **Rescan helpers** rereads your folder; **Open Helpers folder** creates it when needed.

### Style catalog

**Styles** opens on every installed style. The chips above the grid narrow it: your recent, favorite and own styles, the styles of this workspace, or a category of your packs. A category shows its groups in a second row. The search looks inside the chip you chose. **Packs** opens one pack or the pack settings. The style panel in Create works the same way.

Cards show the style name and a preview when available. Select a card to open the style: its examples come first, then one sentence about it, and **Full prompt** holds the whole recipe with a copy button. **Use this style** adds it to your mix. The menu beside it uses the style as a prompt or makes your own copy. Choose **Use in Create** above the grid to open **Default** with your mix. Select an example to see it large, with zoom, download, its prompt and any original metadata. Full cards show when they are installed. **Style prompt** marks the preset instructions when the image has no embedded original prompt.

With a reference, **Preserve** keeps its camera and framing. Choose **Reinterpret** to adjust **Camera** in **Advanced layers**. **Save mix** keeps your layers, intensities and exclusions for other workspaces.

### Backgrounds and transparency

The **Remove background** switch in Create shows when the provider and model can make transparent images.

- **Off** keeps the source background for image-guided work. Explicit prompt or action changes take priority. With text only, it follows the requested scene and uses workflow defaults only when the scene is not specified.
- **On** requests a native transparent PNG and turns off automatic backdrops. Native alpha uses the ChatGPT provider and GPT Image models. Flare and Sunburst support transparent output, and GPT Image 2 support is in preview. See the [OpenAI image prompting guide](https://developers.openai.com/api/docs/guides/image-prompting).
- If the provider rejects the request, Studio shows an error. Studio keeps opaque results and reports an alpha warning. It does not apply a hidden cutout.

PNG keeps full alpha. Animation Sequence export can keep alpha or apply an explicit solid fill. GIF uses binary alpha at 128 and clears each frame to avoid trails. A checkerboard is only a preview aid, never part of the saved image.

## Jobs

**Activity** shows one card per request. Filter it by **Everything**, **In progress**, **To review**, **Failed** or **Finished**, and by workspace. **Concurrent jobs** shows the active slots and provider limits.

**Jobs** separates **Active**, **To review**, **Failed** and **Done**, with a workspace filter for each view. Active holds only queued and running jobs. Jobs that need review stay in **To review** and do not show as loading images in the gallery. Each job has its batch progress and retry. Queued jobs show why they wait. Providers take turns, and jobs of one provider keep their arrival order.

**Waiting for space** means Studio has the picture in memory but cannot save it. Keep Studio open. Free space or reconnect the drive. Studio saves the picture and resumes the queue automatically. Closing Studio or canceling the job loses the unsaved picture. Check the provider’s history before you retry.

If a provider rejects your sign-in, for example when the ChatGPT session expires, Studio pauses that provider's queue instead of failing each job. A notice asks you to sign in again, and Active shows the pause. After you sign in in Settings → Providers, the paused jobs start again.

In **To review**, select several jobs with their check boxes, **Select group** or **Select all**. **Resume** reads the remote result of each selected job that Studio can still resume. **Mark as failed** moves the others to Failed after the same warning as for one job: if the provider already made an image, a retry uses usage again.

In the Activity header, the clear button hides finished jobs and jobs to review. The choice persists in this browser and syncs across its Studio tabs. Jobs that are active when you clear stay visible after they finish. Images and job records are kept. **Earlier ones hidden** brings them back.

The host sets the worker capacity, which applies after a restart. `STUDIO_MAX_CONCURRENT_JOBS` sets the global limit (default 4, range 1–16). Each `STUDIO_MAX_CONCURRENT_<PROVIDER>_JOBS` value limits one provider (default 1, no higher than the global limit). Invalid limits stop startup. `.env.example` in the checkout lists the names for the main providers.

## Updates and restart

Studio checks its selected update channel when it starts. In **Settings → Version & help**, choose **Check** to look again or **Retry** if the last check failed. Choose **Release notes** when available for details about an update. **What’s new** shows the installed version’s features when no update is pending. Turn on **Notify me about updates** for a status bar notice and hourly checks while Studio is visible. Connected agents see the same source, channel and status through `studio_status`.

Git checkouts default to **Commits on main**, which follows `origin/main`. They may select **Releases (recommended)** to update only to a published release tag. Portable installs use **Releases** and show the installed and available versions. On **Releases**, a stable installation sees only stable releases. A beta also sees newer betas. Once you install a stable release, you get only stable ones.

**Update and restart** requires a managed launcher and no queued or running jobs. A Git checkout must be on clean `main`, without local commits ahead of the checked target. A portable install must keep its Library outside `app/` and start from the launcher in the main Cozy Studio folder.

Git updates fast-forward to the checked commit, run `bun install --frozen-lockfile`, restart the backend and UI, and reconnect the page. With `bun run studio`, the restart builds the UI for the new commit first. If installation fails, Studio blocks new work and keeps the error visible. Retry installs dependencies for the commit already applied, without fetching Git again.

Portable updates download the matching release ZIP, verify its checksum and stage a new `app/` folder. The root launcher carries over `.env.local` and starts the new app. If it fails before the server begins listening, the launcher restores the previous app. The data folder stays in place; database backups are never restored automatically. See [platform support](PLATFORMS.md) for recovery and unsigned first-run instructions.

**Restart Studio** also works without an update. Portable archives started with the launcher in their main folder can restart. Servers started without a managed launcher cannot update or restart from Settings.
