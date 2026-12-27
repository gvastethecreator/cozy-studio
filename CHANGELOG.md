# Changelog

What changed in Cozy Studio, for people who use it. The text in parentheses says where to find it in the app.

## [1.0.0-beta.2] - YYYY-MM-DD

**Coming from beta 1?** Back up first. Download beta 2 by hand from [Releases](https://github.com/gvastethecreator/cozy-studio/releases/tag/v1.0.0-beta.2). Beta 1 checks only for stable releases. From beta 2 on, **Settings → Version & help** also offers newer betas on the Releases channel.

### Create and extensions

- Agent requests with too many references for a custom provider stop before a job enters the queue.
- You can paint and erase a mask with the arrow keys and Space.
- Reuse finds older originals even when many newer images have the same file size.
- If original inputs cannot be restored, you can still load the prompt and settings from the notice.
- Reusing a setup names unavailable inputs and leaves your draft intact instead of substituting its images.
- Turning off an open workflow keeps the draft visible and stops generation until you enable it again.
- Create stays open through a lost connection and reconnects without a page reload.
- The guide shows how to mark objects in Visual Perception with **Points & boxes** or **By prompt**.
- Relight can reopen the original reference from a beta 1 image.
- Create opens sooner the first time you switch to it.
- Workflows can show what to fix under Generate before you confirm a batch.
- Studio keeps a workspace and its images while a job there is still open, and says why. A deleted workspace no longer comes back empty.
- **Reuse prompt and settings** keeps your own exclusions apart from those of a style you made.
- **Every combination** checks the whole batch for broken wildcard lists and names the provider before you confirm.
- Agent imports explain the 40 million pixel limit when a reference is too large.
- Create rejects unreadable drops and pastes and keeps the reference you tried to replace.
- Closing a review returns keyboard focus to the button that opened it.
- Changing the language keeps your object mask, even while it’s being calculated.
- Choose a provider for this draft in Create. Change the default separately in Settings.
- Agents can plan, resume and export supported workflows on the page or over MCP. Review each paid step before sending. The page also supports filing, undo and batch retries.
- Studio now saves JPEG and WebP images from Grok Imagine and ChatGPT (Create).
- Image Search can include standard PNG, JPEG and WebP images up to 100 megapixels.
- Similar images open in a panel beside the Library. Search by description or example without losing your place.
- Library searches wait for current results. Missing edit inputs now explain what to replace before retrying.
- **Styles** now run on the OpenAI Images API, which refuses some prompts that name an artist. When a style pack describes its artists, Studio sends the description to this provider. Your own words stay as you wrote them. If OpenAI still refuses a text, the job says so and names the usual reason (Create).
- **Edit images with OpenAI:** use up to 16 images and a mask with the GPT Image models. For every provider, Create offers only the number of images and the mask that its model accepts.
- **Replicate** can edit images when the model accepts them. **fal** keeps all the images you picked and gets the size in pixels (Create).
- Exclusions now reach Replicate, fal’s default model, the OpenAI Images API, compatible image servers and ComfyUI workflows with a single prompt.
- OpenAI gets your requested aspect ratio in the prompt when it chooses the GIF size or only offers fixed canvas shapes.
- Create hides size and aspect ratio when your image server has size turned off.
- When you pick, drop or paste files, Create keeps as many references as the model accepts and tells you which files it skipped.
- When a provider cannot run a workflow, Create offers one that can.
- **Default and Styles** are the two built-in workflows. Choose the others you want (Create → Workflow → Add workflows).
- Enable Animation Sequence or Sprite Atlas to bring your finished GIFs, atlases and manifests into the extension.
- **Keep your workflows** offers extensions for the workflows you had on. Review their permissions before you enable them. You can decide later and keep your images, jobs and recipes.
- On a fresh install, Studio downloads starter workflows and leaves them off until you approve them. You can skip the whole selection.
- **Organizer** shows its plan as cards and tidies your loose images with one click. Undo takes it all back (Settings → Extensions).
- **Cutout** cuts out the subject as soon as you open an image, and moves to the next one after you save (Library → Remove background).
- **ComfyUI models** downloads a model and leaves it ready to use. If ComfyUI does not start, Studio says why (Create → provider menu).
- **Allow** starts ComfyUI in the same step. You can cancel while it starts (Settings → Providers).
- An install that stopped halfway no longer loses the extension: its earlier version comes back at the next start. Uninstalling also removes the copies left behind (Settings → Extensions).
- Pages of other programs on this computer can no longer reach Studio. Agents keep working as before.
- Each extension shows its own icon and what it does before you install it, and **Open** takes you to it (Settings → Extensions).
- **Prompt Wizard** is a separate extension. Install it from the official catalog and turn it on (Settings → Extensions). It can also improve the prompt you are writing in Create, and you can undo it.
- The details of an extension show the steps to use it, in your language (Settings → Extensions).
- A **ComfyUI workflow** of your own can turn a picture into a 3D model. The Library marks it with a cube, and the viewer shows it in 3D and exports the file (Library → 3D models).
- **Reuse prompt and settings** tells you which extension to get or enable and warns you when it leaves out old controls.
- **Reuse prompt and settings** brings back the wildcard template, keeps style exclusions editable and restores the controls of your own ComfyUI workflow. Retrying the same job keeps its seed.
- **Edit** on a failed job opens Create with the provider, model and reference pictures of that job (Activity).
- **Your own OpenAI-compatible provider:** if Studio loses the answer to a request, the job waits for your review instead of asking for the image again. The rest of the queue goes on (Activity).
- When none of your providers can run a workflow, Create asks you to set one up (Create).
- An import that was cut off reuses the copies it had finished, so you no longer get the same picture twice.
- **Trash:** an image whose file is gone can no longer be restored as an empty entry. If Studio stopped after deleting a file permanently, it removes the leftover entry when it can reach the Trash folder again.
- Changes to your own styles in Settings show at once in the style browser and in the open mix.
- An extension you uninstall can be installed again without a reload (Settings → Extensions).
- **Undo move** returns images to their original workspace and any collections that still exist, even after a restart. Images filed in a new collection stay there (Library → Move to workspace). Agents can undo moves too.
- A folder path you typed for agents stays while you change section. Studio says when the folder is already allowed and when it is saved (Settings → Agents).
- Two Studios open at once no longer undo each other’s extension permissions.

### Around Studio

- Workspace ZIP imports identify images above the 40 MP limit instead of reporting a damaged file.
- A brush smaller than a pixel now marks the pixel you click in the mask editor.
- Animated WebP images now supply their first frame for thumbnails, references and controls.
- Duplicate Review and imported workspace ZIPs use the orientation shown in the viewer.
- Changing the computer clock no longer cuts short or prolongs the wait for Studio to reopen.
- On first use, Studio follows your browser’s first supported language. Existing Libraries keep their language.
- Library cards leave more room for the file format beside a single provider icon.
- Provider keys and the viewer’s relighting control now follow the Spanish language setting.
- The Library and Activity show your edit prompt without local reference paths or provider instructions.
- Switching workspaces and opening the viewer and editor no longer keeps old Library pages in memory.
- Trash uses local calendar dates for today and yesterday, including daylight saving changes.
- Studio refreshes usage limits after the clock moves back.
- ZIP exports say when the file is ready. Your browser confirms whether it was saved.
- Disk errors during imports, backups and updates now tell you what to check before retrying.
- You can retry a portable update if the disk filled up while Studio wrote its version file.
- Studio checks free space before a maintenance backup and only lists complete copies.
- Studio retries an interrupted thumbnail instead of reusing a broken preview.
- Interrupted imports no longer leave a broken image in the Library.
- ChatGPT’s network timeout no longer interrupts a local save. You can cancel while waiting for disk space.
- If the database cannot record the outcome, Studio asks you to review the image after restarting instead of sending the job again.
- If the disk fills up or disconnects, Studio holds the returned image in memory and pauses the queue until it can save. Closing Studio loses unsaved images.
- Checking provider availability on Windows no longer blocks Studio while a command starts or stops.
- Activity and Settings open sooner when you point to their buttons or reach them with the keyboard.
- Shift+Tab leaves the prompt without inserting a wildcard suggestion.
- Switching workspaces no longer shows the previous workspace’s images under the new name.
- Opening Studio while it restarts after an update waits for the new one instead of opening the closing window.
- Starting Studio twice at once opens one Library and one job queue.
- The keyboard focus ring stays visible inside Library thumbnails.
- Tab reaches selection actions without stepping through every image. Use the arrow keys to move between images.
- Scrolling through a large Library is smoother, and search results appear sooner.
- Opening Studio again reuses the running server for the same Library instead of starting another job queue.
- The portable launcher explains why Studio opens on a different port.
- The portable launcher tells you how to retry when startup takes too long.
- The first-image guide explains which controls depend on your provider.
- Create keeps references linked when an image moves to another workspace.
- Compare drops images trashed in another tab even when a search hides them.
- Edit area closes when its source is moved or trashed in another tab, keeping your draft.
- Moving an open image to another workspace closes the viewer instead of showing its neighbor.
- Open tabs refresh the workspace list when Studio reconnects after missing changes.
- After a server restart, Studio clears stale selections and drops unavailable Create references.
- The viewer closes when another tab moves the open image to or from Trash or deletes it permanently.
- Moving an image to Trash removes it from Create references and closes searches based on it.
- The Library keeps up with changes in another tab even when a similarity search closes.
- After a batch move to Trash or restore, keyboard focus goes to **Undo** unless you have moved on to another control.
- **Restore all** includes images beyond the first 2,000. **Undo** puts back only the images you just restored.
- Closing the startup workflow notice with the keyboard returns focus to the status bar.
- Turning off detailed instructions unblocks the current style mix without having to select it again.
- **Advanced** reopens on the first click, counts only active style layers and explains why **Preserve** locks the camera (Styles).
- Workspace metadata JSON leaves out local paths and reference images.
- Failed jobs point to the prompt or model settings to check before retrying.
- Jobs in Review explain when a custom image server returned no image or an unreadable one. After you mark the job as failed, **Retry** can request a new image.
- An unreadable provider image no longer appears as a finished job with a broken tile.
- Jobs show the wait time a custom image provider asks for before a retry.
- A payment refusal from a custom image provider now shows as failed, with a reminder to check your balance.
- A collection keeps its name if a missing image prevents its folder from moving.
- The image menu now says which metadata the download removes.
- Workspace ZIPs leave local reference paths out of image prompts.
- Studio resumes an interrupted first start and protects existing Libraries with an empty database file.
- Move and rename errors now tell agents when to close a file and try again.
- Studio tells you when the database runs out of disk space.
- Studio stops accepting changes if its data drive disappears.
- If the data drive is offline or the database can’t be read or written, Studio explains how to reopen it.
- Folder imports correct the copy’s file extension and tell you which images couldn’t be read.
- Moving images between workspaces takes less time in Libraries with many collections.
- When you move, trash, restore or permanently delete images, other tabs update their lists and remove those images from the selection.
- Studio uses less memory after you clear large Library selections.
- Filtered Library counts now update when an image outside the filter moves or goes to Trash.
- Reusing settings and `studio_image` now explain how to recover an image in Trash or a missing file.
- Opening a second tab no longer hides new review and failure notices in the first tab.
- The top bar, the left bar and the status bar share one tone, with no lines, and frame your work in every theme. The frame curves where the bars meet, in line with the panels inside it. The status bar has more room above and below its text.
- **Even spacing:** the gap between the bars, the panels and your images is the same on every side and in every view, and smaller than before. The result in Create is larger, and the panels in Library, Activity and Jobs are cards like those in Create. The column with the settings of a workflow is one of those cards too.
- **Quieter sliders and switches:** a thin rail with a small round handle, and a small flat switch, without outlines or shadows. They look the same in Studio and in its extensions, and they are as easy to grab as before (everywhere).
- **Every control answers:** buttons, tabs, menus, switches and cards change color when you point at them and again when you press them. Selected items do too (everywhere).
- **Softer edges:** borders are 2px wide and almost invisible. Fields, cards and selected items stand out by their tone (everywhere).
- A faint shadow no longer shows in the top left corner, and Styles has no line under the top bar.
- **One set of tones:** the page, the bars, the panels, the dialogs and the controls each have one tone, the same in every view. All 8 themes follow it in light and dark (Settings → Appearance).
- **Neon AI Gateway** makes images with the models enabled on your branch. Paste the branch address and token together or one at a time. Studio checks them and counts the models you can use (Settings → Providers).
- Create suggests Neon models for each workflow. Locked models say how to get access. Edits with Gemini or GPT Image 2 use the first image as the base. Prompt Wizard can also use Neon for chat and image analysis (Untested).
- **GPT Image 2 on Neon** offers 10 ratios at 1K, 2K and 4K. Create and the agent’s plan show the exact pixels. Studio asks for medium quality. You can use up to 16 images without a mask. The whole request must fit in 32 MiB.
- If Neon refuses a size or an edit, the job says so. Studio does not send it again. If GPT Image 2 returns several images, Studio keeps them together and leaves the price of each one unknown (Activity).
- **Nano Banana 3 on Neon** makes images up to 8K. The image alone costs about USD 0.034 at 1K and USD 0.34 at 8K. Image details show the estimate when Studio knows it. For GPT Image 2, Neon must report the image tokens. The host model costs extra (image viewer).
- **Provider badges** show who made each image in the Library, Create, the viewer, comparison and Jobs. Images made through Neon also show the model maker. Point at a badge to read the model.
- **Image Search** is now an optional extension. Enable it in Settings → Extensions to search the Library by description or example. Studio keeps existing indexes and reuses verified downloads. Duplicate checks still work without it.
- Each workspace remembers its own recent styles (Create).
- Search an open wildcard list and load more entries without leaving the prompt.
- The wildcard menu lets you create your first list, import one or copy the starter lists (Create).
- **Reuse with the original references** in the viewer brings back the reference images, also for images made in beta 1.
- Compare images by touch in the viewer. Use the arrow keys in the tag and collection menus.
- The lighting controls also fit on a narrow screen (image viewer).
- Source links and extensions show the name you see in the Library, without the long file ID.
- Long names are easier to read, controls fit better in narrow panels and more errors explain how to retry in English and Spanish.
- **Workflow wildcards** also work in declared instruction fields and Styles. Every combination counts each choice once, even when the model sees it twice. Reuse an image to edit the template or choose Same picks to repeat the saved values. Updated Animation Sequence and Sprite Atlas keep shared choices for the entire run. New choices prepares a separate run.
- **Every combination** counts before you click: the button shows how many images it makes, and the line below says when they pass the limit of 16 (Create → wildcards).
- **Generate** is dimmed while something is missing, and the line below says what (Create).
- **Provider errors** give a short reason. Open the job for the details Studio can show (Activity).
- If you cancel while Studio sends a request, it checks which images went through before you try again (Create).
- After you restore a backup, waiting jobs go to **Review** instead of running again on their own. The first start after this update does the same with jobs left waiting (Activity).
- Codex has 90 seconds to start on a busy computer. If its answer gets lost, Studio asks you to check before it sends the image again (Activity).
- When Antigravity takes too long to list its models, Studio says so instead of asking you to install it and sign in (Settings → Providers).
- **Smart collections by color** show their real number without opening them first. A “…” means Studio is still reading the colors (Library → Collections).
- **Restore all** is the main button in the Trash, with Undo. Emptying it asks in one sentence (Trash).
- **The Trash has its own selection.** Images you selected in the Library no longer appear there with **Delete permanently**, and it forgets its selection when you leave (Trash).
- **New workspace** asks for its name first and keeps you where you are (workspace menu → New).
- Empty views offer the next step: an empty workspace starts with **Create an image**, and empty **Inputs** says that your references appear there (Library).
- **Provider menu:** the providers that are ready come first, and the rest wait under **Connect**, which opens their setup (Create).
- **Your own providers** let you pick the model and the image size in Create when they offer several.
- **Add references from the Library:** the Add button in Create opens your images with search, and you pick several at once (Create → References).
- **One switch for every extension.** It moves only after you accept what the extension may do. Cancel leaves it off (Settings → Extensions).
- **Extensions share one row:** the same icon tile, then **Open**, the switch and the details, always in the same place. The details say where each one comes from (Settings → Extensions).
- **Extensions at a glance:** two columns, grouped into workflows, tools and providers, with the ones you can install beside the ones you have. Point at a name to read what it does. What needs your approval comes first and says why (Settings → Extensions).
- **Open** also works for workflows: it takes you to Create with that workflow ready (Settings → Extensions).
- **Install** continues to the question that turns the extension on, so you no longer look for it in the list. Cancel keeps it installed and off (Settings → Extensions).
- Six more icons for extensions, so that similar ones no longer look the same. Each extension starts to use its own with its next version.
- Dialogs share one frame: the title and the main action stay in view while the content scrolls.
- **Rename** one image with a name field and Enter. Several images keep the pattern and the preview (Library → F2).
- **Organize** shows tags and collections as chips: one click adds or removes them, with Undo. The tags you use most are already there (Library, with images selected).
- **Move** lists your workspaces with their number of images, and can make a new one on the spot (Library, with images selected).
- **New smart collection** starts with a name and one rule. Add the rules you need and see how many images match before you create it (Library → Collections → New smart collection).
- After a restart without connection, Studio keeps your language. The quota diagnostic, the storage cards and the names of new automatic collections are translated too.
- **Your own style** starts with empty fields and says what each one is for (Styles → New style).
- Studio asks before it archives a style of yours or removes a downloaded pack (Styles, Settings → Styles).
- The Create canvas starts with the background of your theme and remembers the one you pick (Create → Canvas background).
- Closing the image editor returns to the image you came from, and **Discard draft** appears only when there is a draft (image viewer → Edit area).
- The selected thumbnail in the image viewer has the same accent tint as in Create.
- **Update all** names what it does, and sources without packs stay out of the way (Settings → Styles).
- **Getting started** and **Keyboard shortcuts** open at their beginning (Help).
- **List view** shows almost twice as many images: its rows are half as tall (Library → List view).
- Keyboard focus has one color everywhere, hints no longer cover what they explain, and the same thing has the same name in every view.
- **Outputs**, **Inputs** and **All** are one menu. It stays open while you choose and counts the images that match. **Unorganized** and **3D models** are inside it (Library).
- **Tags**, **Collections** and **Color** show their name and what you chose. Their menus stay open, so you can combine several filters and watch the number of images change (Library).
- The tags you filter by sit in the search box as chips. Beside the filters you see how many images they leave, such as “8 of 53”, and one click clears them. The second bar is gone (Library).
- **View** gathers how the images look: grid, mosaic, list or cards, their size, the order, the titles and the details panel (Library).
- **Save** the filters you have on as a smart collection, from the foot of any filter menu (Library).
- On a narrow window the Library toolbar is one row: search, filters, view and actions. The filter key opens every filter in one panel (Library).
- Settings → Providers shows one row per provider. The one in use sits at the top with its model beside it. Each of the others has one button: Use, Sign in, Add key or Start. Accounts, keys and other options open under their row. Your own servers and ComfyUI workflows have the same row, and **Your own…** holds every way to add one.
- Connecting a provider shows which step you are on, with its link beside it, one clear place to paste and any problem next to its fix. The first setup uses the same guide (Settings → Providers).
- Activity shows one card for each request, with its images, one reason when it fails and one button to retry only the images that failed. **Edit** brings a failed request back to Create, with its settings and references.
- In Activity, one filter menu replaces the tabs, and Cancel stops all the images of a request.
- While images are made, the canvas keeps a place for each one and fills it as they arrive. The line below **Generate** says how many are done and, when some fail, retries only those. Completion notices leave the button clear (Create).
- Every image has the same short menu in Create, the Library and the viewer. It opens **Organize**, moves one image to another workspace with Undo, and groups **Copy**, **Send to** and **File**.
- **Delete** moves the selected images to the Trash (Library).
- The image toolbar in Create is shorter: **Variation**, **Edit**, favorite, download and a menu, with the zoom beside them. Its **View options** hold the background, the thumbnails and the prompt.
- **Styles** opens on every style, with search on top and one row of categories. The same chips work in the style panel of Create, so you add a style in two clicks. Each card shows the name and whose work it follows, and **+** adds it without opening it (Styles; Create → Add a style).
- An updated style pack shows its new names, texts and pictures at once. Before, Styles could show the old ones for up to an hour (Styles; Settings → Styles).
- The first download says **starter styles**. The number of styles can change (Styles).
- Long categories in Styles open one at a time as you scroll, so the view starts lighter. The search in Styles and the scroll in the Library also do less work (Styles, Library).
- The preview of a style you selected shows its picture for every installed pack (Create).
- A **style** opens on its images: up to six examples, one sentence and **Use this style**. The whole recipe waits under **Full prompt** (Styles → a style).
- Settings → Maintenance counts the space of the thumbnails; it always showed 0 B.
- Agents have their own section in Settings: access, import folders and ready-made prompts for a check. Links to the old place still open them. Agents can also read the guide of each extension you turned on.
- Studio stays quick with many agents connected.
- **Maintenance** opens with one sentence: everything is fine, or what to fix with its button beside it. Small charts show the space in use, the images of each week and the state of thumbnails, copies, database and logs. Every fix says what it will do and asks first (Settings → Maintenance).
- A file that is not a provider says so in one sentence, and the problems of a provider file show in your language (Settings → Providers → Your own…).
- ComfyUI has its full name everywhere, and a short provider key shows as “••••” (Settings → Providers).

### Settings

- Folder counts stay current when a reconnect scan finishes after an import.
- Folder imports show progress, stop after the current batch and recheck the folder after a disconnect.
- Confirmed appearance changes reach other open tabs. Previews stay in the tab you’re editing.
- **Delete everything and start over** replaces "Rebuild". It lists what it deletes, the sessions included, and what it keeps. You type a word to confirm, and you can export a copy first (Settings → Maintenance).
- After you import files, the folder says that they are all imported. It said that the folder had no images (Settings → Library).
- **Google** now shows the Untested label, because no image with a real key is on record. **Upscale** explains that it ignores the prompt, exclusions and styles (Settings → Providers, Create).
- **ComfyUI** in Settings → Providers has a **Choose models** button. It only offered "Check again" before.
- A server of yours whose test failed no longer says "Ready", the model name shows in full, and the test adapter is no longer in the list (Settings → Providers).
- **Search** in Settings finds everyday words in English and Spanish, with or without accents: "api key", "sign in", "free up space", "font" or "duplicates". The setting with that name comes first.
- Arrow keys move through the sections of Settings, and **Tab** goes straight to the content.
- Every part of Settings that cannot load says so in its place, with one **Retry** button. The Refresh button of the header is gone.
- **Exact copies** says which workspace it searches (Settings → Maintenance).
- Lists in Settings share one row shape, with a thin line between rows and buttons that look like buttons.
- **Style packs** in Settings has one header. A pack with a new version has its update button in its row, and the search shows from seven packs up.
- When a style pack or workflow is retired, Studio offers it only to people who already have it. Theirs stays and still gets its updates (Settings → Styles, Settings → Extensions).
- Settings no longer repeats a group title in the row below it. Language and startup share one group.
- Spanish texts say "espacio" and "Crear" where some said "workspace" and "Create".
- **Delete everything and start over** also clears the providers you added from the list at once. Before, they stayed until Studio restarted (Settings → Maintenance).
- **Bring in images** lists every import folder in one place, ComfyUI included. **Add folder…** opens your system's folder dialog, and each row says how many new images it holds (Settings → Library).
- **Remove folder** takes an import folder off the list. Its files stay on your disk, the images you imported stay in your Library, and **Undo** brings the folder back (Settings → Library).
- **Save to workspace** lets you choose where the images you import go (Settings → Library).
- Choose the images to import by looking at them: an import folder shows its newest pictures, Shift+click takes a whole stretch, and the button says how many will come in.
- Settings, Agents shows how to connect yours: choose Claude Code, Codex, Grok Build, Antigravity, Cursor, GitHub Copilot, OpenCode or Claude Desktop, and copy the command or the lines for its settings file. The last agent that called, and why Studio refused a call, show above.
- The lines for Codex now wait 210 seconds for an answer, because ComfyUI can take 180 to start. If you copied them from beta 1, copy them again (Settings → Agents).
- The four levels of agent access are in view with what each one adds, and the folders an agent may import from are added and removed one by one.
- Settings has 12 sections in five groups instead of 14 in a row. Wildcards and Helpers are one page, and so are Updates, the setup guide and About. Links and agents that use the old names still open the right page.
- What new styles start with is now in **Styles**, the workspace results in Create and the review list in **General**, repeated files in **Library**, and the styles, export and import of a workspace in **Workspaces**. **Generation & output** is now **Folders & names**.
- **Workspaces in one list:** each one shows how many images it holds and its linked styles. The arrow opens its name, its color and emoji, its styles, its folder, **Export** and **Delete** (Settings → Workspaces).
- **Delete a workspace** in Settings: Studio first says how many images go to the Trash (Settings → Workspaces).
- **Style packs and your own styles** are one after the other, without tabs. **Discover** opens the packs you can add, and each pack page says its version, size and license (Settings → Styles).
- **Providers in three groups:** the one in use, the ones that are connected and the ones to connect, each with its count. A provider that connects moves up and keeps the focus. When a server of yours does not answer, its row offers **Test again** (Settings → Providers).
- **Version and help on one page:** the version, whether it is up to date and when Studio last looked are in one line. The setup guide says how many steps are left (Settings → Version & help).
- **Release notes** open even when update notices are off (Settings → Version & help).
- **Keyboard shortcuts** have their own list with a search, now with renaming, the Trash, styles and zoom. **?** opens it from any view (Settings → Version & help).
- **Settings on a narrow window** use the whole width: the sections are a list, each one opens as a page and the arrow at the top takes you back. The search and links go straight to the setting (Settings).
- **Trash** has its row in Maintenance: how much space it takes, how many images it holds and **Empty**, which says how many it deletes and asks first (Settings → Maintenance).
- **Settings save at once:** there is no Save bar. A text saves when you leave its field, a slider when you release it. A notice names the change, and **Undo** in it brings the old value back (Settings).
- When a change cannot be saved, the old value comes back and the notice says why, with **Retry**. A file name template that is not valid is not saved, and the field says which one Studio still uses (Settings).
- Full control for agents and **Use credits** ask before they apply (Settings → Agents, Settings → Providers and the setup guide).
- **Check for updates**, **Restart Studio** and the setup guide no longer wait for you to save first (Settings → Version & help).

### Breaking changes and upgrade

- On Linux, the portable launcher starts Studio in the background, so you can close the terminal. Use `--stop` to stop it and `--foreground` to see its output. It now needs `setsid` and `flock` from util-linux.
- On Linux without libsecret, Studio keeps provider keys in a private file. Saving your first image no longer closes Studio.
- If Studio loses the reply after you choose your data folder, it checks which folder it saved (first run).
- A Git checkout of beta 1 cannot fast-forward across the second history replacement. Follow [Update a Git checkout](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#update-a-git-checkout). For a ZIP, follow [Update a portable ZIP](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#update-a-portable-zip).
- Finish Animation Sequence and Sprite Atlas runs before updating. The first time you enable each official extension, Studio verifies a copy of your runs and keeps the originals. [Recover earlier runs](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#recover-earlier-runs) explains missing images and blocked copies.
- Studio backs up the database and updates it from schema 47 to 50. To go back, restore the old app and your data backup together.
- Studio answers only its own page. If you serve the interface from another address, name that address in `STUDIO_UI_ORIGIN`.
- Agents can check installed workflows with `studio_recipes`. Only the user can enable extensions. See the [agent checklist](https://github.com/gvastethecreator/cozy-studio/blob/main/docs/UPGRADING.md#for-agents).

### Known limits

- Downloads need a connection. Some workflows also need local models or a compatible provider. Code extensions are not sandboxed. Enable only code you trust.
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
