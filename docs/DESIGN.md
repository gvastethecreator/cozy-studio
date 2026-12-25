# Design system and UX

Cozy Studio must feel like a professional creative tool. It is precise and technical, and it stays clear for new users. Use customUI as the design system. Retain the runtime accent preference, current controls and shared canvas layout while the components migrate.

This guide owns the visual rules and the CSS ownership map. It is not a token catalog. The token files are the source of truth for values.

## Principles

- Clarity before decoration.
- System state is visible and actionable.
- One vocabulary across the UI.
- Copy is clear for first-time visitors.
- Empty states teach the next step.
- Diagnostics name the blocker and the next action.

## Palette

customUI owns light and dark surfaces, state colors, borders, shape, depth, typography and motion. See [the migration plan](design-system/customui-migration.md) for source and scope.

- Appearance supports Light, Dark and System (`cozy-studio-appearance`, following `prefers-color-scheme` in System mode). `lib/surfaceThemes.ts` defines 8 surface themes (`warm-paper`, `graphite`, `cool-slate`, `sage`, `lavender-dusk`, `ink`, `dune`, `midnight`; default `warm-paper`), each providing a light and a dark OKLCH surface ladder and the text tones without changing the accent, fonts, radius, spacing or control height. The inline first-paint script in `index.html` applies the saved appearance and cached `cozy-studio-theme-boot-3` tokens before React starts so saved themes do not flash the default. `data-theme="carbon"|"paper"` stays on the root for legacy Workbench scopes.
- The accent starts as Violet (`#8b6cff`) and stays independent of the surface theme. The logo cycles the accent presets. `hooks/useTheme.ts` writes customUI's primary, ring, brand and signal roles, while `resolveSurfaceTheme` adapts `--accent-tint`, `--signal-text` and `--focus-ring-color` in OKLab to meet contrast targets (`bun run theme:contrast`). The existing shade inputs still serve consumers such as the mascot.
- Workbench and Create roles resolve to the surface ladder below. Keep only roles with current consumers. Use semantic customUI tokens directly in new components.
- The current control layout remains comfortable. Use the customUI row height, type scale and control radius. The ambient scopes use customUI control and well paint.
- The grounds behind a picture (`--image-ground-dark`, `--image-ground-light`) stay neutral in every theme, so a theme does not change how the colors of a picture look.

### Surface ladder

`styles/surfaces.css` holds the only opaque grounds of the interface. `lib/surfaceThemes.ts` writes them for each theme, and `bun run theme:contrast` checks the text and the distance between them.

| Rung    | Token               | Use it for                                                                                    |
| ------- | ------------------- | --------------------------------------------------------------------------------------------- |
| Page    | `--surface-page`    | The work area, under the panels                                                               |
| Bar     | `--surface-bar`     | The frame around it: the top bar, the rail and the status bar, one step toward the text color |
| Panel   | `--surface-panel`   | What lies on the page: a side panel, a card, the result                                       |
| Overlay | `--surface-overlay` | What floats: a dialog, menu, sheet, tooltip or message                                        |
| Control | `--surface-control` | A field, button, chip or track, one step toward the text color                                |

- The same rank has the same tone in every view. A field is always the control tone, never darker in one view and lighter in another.
- A group inside a surface uses `--surface-group`, one step down: the panel tone in a dialog or on the page, and the page tone inside a panel.
- A selected row or card is a surface too: a field or button on it steps from the accent tint, not from the theme. Add a new one to the list in `styles/surfaces.css`.
- The top bar, the rail, the narrow navigation and the status bar share the bar tone through the class `studio-frame-bar`, so they read as one frame. It differs from the page and from the panels in every theme. A control or a selected item on a bar steps from the bar tone (`--bar-tint` for the selected one), and quiet text turns to full ink under the pointer. The toolbar of a view belongs to the page and has no tone of its own.
- The top bar, the rail and the status bar have no border on any side, at any width. The status bar is 30px high: a 24px item, with 2px of padding above and below.
- The work area (`.studio-work-area`) lies on the frame and curves by `--frame-radius` where two bars meet: the radius of a card plus the gutter (22px, or 18px under 1024px), so it is concentric with the cards inside it. The right side has no bar and stays straight, because the scrollbars run along it. Without the rail (under 640px), only the two corners under the header curve.
- A border is `var(--border-size)` wide (2px) in `var(--border)` (1% of the text color), and there is no other width or color. It only softens an edge, so the tone must say "field", "card" or "selected". Part two groups with space, not with a line. Floating surfaces get their border from `--shadow-overlay`.
- Three outlines are not app borders and keep their own token: `--control-edge` (3:1, check box and radio), `--swatch-edge` (a color sample) and the focus ring. An invalid field keeps its red edge.
- Do not write a literal color or a new mix as a ground. The accent tint (`--accent-tint`) means state or selection only.
- `--card`, `--popover`, `--secondary`, `--well`, `--wb-panel`, `--wb-well` and the other names in that file point to a rung. Extensions read the `--wb-*` names, so keep them.

### Spacing between bars, panels and the work area

Two tokens in `styles/studio-foundation.css` set every distance. Both are 12px, and 8px on a window narrower than 1024px.

| Token           | Use it for                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `--gutter`      | The gap between a bar and the content on every side, and the gap between two panels or image cards  |
| `--panel-inset` | The padding inside a panel: its header, body and footer. The Settings content uses twice this value |

- A view does not write its own distance. If one value has to win, choose the smaller one.
- Every side panel is a card one gutter from the bars: the Create columns, the Library details, Activity and both parts of Jobs. A panel does not touch a bar. The column of a workflow without a dock is one card with its tabs, controls and footer inside, and the style catalog in it draws no second edge.
- The first item of a bar starts on the same line as the content under it. A quiet item lines up by its text or icon, because its edge does not show. The logo sits in the row of the top bar, and the first item of the rail starts level with the work area.
- A scroller keeps its scrollbar inside the gutter: `padding-inline-end: var(--gutter-scroll)` with `scrollbar-gutter: stable`. Both sides of its content then match.
- A toolbar over a scroller owns the gap under it. The scroller adds no second one.
- Do not reserve a strip for text that is not there. Dense lists keep their own smaller steps (`--stack-1` to `--stack-3`).
- Extension pages can read `--gutter` and `--panel-inset`.

### Hover, press and focus

`styles/state-layer.css` gives every control the same answer: a thin layer of the text color over its own ground, stronger while it is pressed, in 140 ms.

- It works on buttons, links, tabs, options, menu rows, switches, check boxes, selects and labels of a choice, by tag or role. A component does not write its own hover or pressed ground, and it does not add `hover:bg-*` classes. Text can still go from muted to full on hover.
- The layer also lies over the accent and the accent tint, so filled and selected controls answer too. A disabled control does not.
- Hover needs a real pointer, so nothing stays lit after a touch. A press shows on touch as well.
- On press only the icon dips. A control and its text never scale or move.
- A control that sets its own `transition` starts the list with `var(--state-transition)`.
- `data-state-layer="none"` is for a control whose ground is a picture, for example a checkered swatch. Give it another visible answer.
- Focus is a ring (`--focus-ring-color`), only for the keyboard. It does not depend on the ground or on the border.

### Sliders and switches

`components/ui/Slider.tsx` and `components/ui/switch.tsx` draw one family from flat, solid shapes: no outline, inner mark, shadow or glow.

- The rail and the track that is off use `--control-rail`, a layer of the text color. The filled part, the handle and the track that is on use `--control-fill`, the accent at 3:1 or more on every surface.
- A slider has a 4px rail and a 12px round handle. The handle grows a little under the pointer and again while it is dragged. It is the only control that changes size.
- A switch is 36 by 20px, or 28 by 16px (`sm`) in a dense row. The knob is gray at the start when off, and in the tone of the panel at the end when on, so the position tells the state too.
- The area to grab or press is at least 24px. High contrast mode uses the system colors.
- There is one look, without variants. Extensions draw the same shapes from the same two tokens.

## Typography and icons

- Use the owner's faces from `third-party/customui-fonts/` (SIL Open Font License 1.1): Surco UI (`--app-font-family`) for interface text, Brio Display (`--app-heading-font-family`) for real titles of 16 px or more (the view title, dialog and sheet titles, the empty-state title), and Pulso Mono (`--app-font-mono`) for numbers, code, file names and keys. Section labels and file names stay in Surco UI 600.
- Use only weights 400, 500, 600 and 700, and no fixed width for a label. Inter Tight Variable and JetBrains Mono Variable stay next in the stacks for the letters that the own faces lack (Polish, Czech, Cyrillic, Greek and others), so one word can show two faces.
- Controls use the customUI UI step (15px at the default type scale). Captions use the XS step (14px).
- Preserve Studio layout and content roles.
- Use Tabler Filled icons (`@tabler/icons-react`, mapped in `components/theme/icon-catalogs/tabler.tsx`) for primary navigation, settings and object glyphs; fall back to Tabler stroke glyphs where no filled form exists (such as arrows, chevrons, checkmarks, plus/minus and close).

## Studio navigation

The navigation rail is the primary desktop navigation. It is 60px wide when collapsed and 204px wide with labels. The browser remembers the choice. Destinations have accessible names and an accent-tint selection, without an accent border. Trash, Settings, Help and Support stay direct actions. Jobs is a page with the full history (`#jobs`). The Activity panel opens from the status bar, also on narrow screens, where the labeled navigation opens as a modal sheet.

Workspaces opens a customUI Sheet from the right, without changing the route. The Sheet contains the workspace list/grid, search, filters, drag and keyboard reorder, and a thumbnail-only preview of the hovered or focused workspace. The list/grid choice is a browser preference; the order is saved by Studio. The header keeps the active section, workspace, appearance and contextual workflow picker. Library offers **Create with workflow…** instead of a global workflow selector. Create measures its actual available width, including the space taken by the rail and Activity.

Settings groups the existing domains by intention. Styles separates discovery, using styles in Create, and managing packs in Settings. The Activity panel signals pending work and remembers the last selected list during the browser session.

Shell surface motion uses the customUI runtime with CSS as the default, a 220ms transform/opacity transition, and the existing reduced-motion preference.

## CSS load order and owners

`index.html` loads `index.css` and `main.tsx` and preloads Surco UI 400 and 600. `index.css` imports these sources in this order:

| Source                                                                    | Owns                                                                                         |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `@ui-sdk/core/layer.css`                                                  | UI SDK's CSS layer                                                                           |
| `tailwindcss`                                                             | Theme, one Preflight reset, generated utilities and Tailwind layers                          |
| `@fontsource-variable/inter-tight`, `@fontsource-variable/jetbrains-mono` | Self-hosted variable fonts for the letters that the own faces lack                           |
| `styles/fonts.css`, `styles/font-fallbacks.css`                           | The own faces with their character ranges, and metric-matched local fallbacks                |
| `styles/customui-tokens.css`                                              | customUI state colors, depth, type and motion values for light and dark                      |
| `styles/customui-theme.css`                                               | customUI Tailwind inline theme map and dark variant                                          |
| `styles/surfaces.css`                                                     | The surface ladder, the border and the names that point to them                              |
| `styles/workbench-tokens.css`                                             | Current component roles mapped to customUI and remaining scoped geometry                     |
| `styles/workbench-precision.css`                                          | Control size, typography, density and edge tokens                                            |
| `styles/workbench-ambient.css`                                            | Scoped Workbench roles using customUI material and shadow tokens                             |
| `styles/workbench-studio.css`                                             | Studio-specific Workbench controls and ambient specificity bridges                           |
| `styles/onboarding.css`                                                   | Guided setup dialog                                                                          |
| `styles/studio-settings.css`                                              | Settings dialog chrome, section rail, category icons, grouped cards, slim rows, theme picker |
| `styles/library-health.css`                                               | Library health card and charts in Settings → Maintenance                                     |
| `styles/compact-style-selector.css`                                       | Compact style selection, catalogs, tiles and disclosures                                     |
| `styles/studio-foundation.css`                                            | Tailwind theme extensions, base defaults, shared utilities and CSS motion primitives         |
| `styles/studio-workspace.css`                                             | Create and workflow composition, responsive rails, result tools, Library and viewer surfaces |
| `styles/studio-organization.css`                                          | Tag and collection menus, organization editors and the carousel details panel                |
| `styles/library-color.css`                                                | Library color filter                                                                         |
| `styles/library-rename.css`                                               | Rename dialog                                                                                |
| `styles/image-viewer.css`                                                 | Image viewer and Inspector layout                                                            |
| `styles/empty-state.css`                                                  | Empty states and their backdrop                                                              |
| `styles/studio-panel.css`                                                 | Docked panel look: Library details, viewer Inspector, Activity, style catalog                |
| `styles/job-card.css`                                                     | Job card that Activity and Jobs share                                                        |
| `styles/prompt-editor.css`                                                | Prompt editor and wildcard chips                                                             |
| `styles/style-catalog.css`                                                | Styles search, chips and grid                                                                |
| `styles/state-layer.css`                                                  | Hover, press and highlight for every control                                                 |

Vite uses the React and `@tailwindcss/vite` plugins. All CSS goes into one eager stylesheet that the lazy workflow routes share. Six sheets load with their component instead: `create-composer.css` (`CreateWorkspace`), `workflow-dock.css` (`WorkflowDockLayout`: the dock, its controls, the advanced panel and the stage), `workflow-offer.css` (`WorkflowOfferDialog`), `gift.css` (`GiftOpening`), `studio-update-guide.css` (`StudioUpdateGuide`) and `update-showcase.css` (`UpdateShowcaseView`). There is no second Preflight, Sass pipeline, CSS Modules build or runtime CSS-in-JS engine.

Import order is a contract. Workbench and workspace component rules are unlayered. The foundation keeps its `base` and `utilities` layers. Unlayered normal rules win over normal layered utilities. Do not move the component sheets into a new layer or reorder the imports during routine cleanup.

`!important` declarations reverse that layer priority. The toolbar and global keyboard-focus rules in the foundation's utilities layer can win over unlayered Workbench rules. Change those rules at their owner. Keep the third-party notice and license for retained Ambient code.

Generated reports and embedded HTML previews are separate documents, not Studio themes.

`lib/workbenchAmbient.ts` applies the theme, density, appearance and ambient attributes to the root. Registry overlays use UI SDK top-layer presentation and inherit the Studio theme. The compact style picker carries the same ambient attributes into its portal. `lib/providerBrand.ts` owns the provider glyph wells and the readiness and auth pill classes. Brand tint must not replace semantic text and status colors.

## CSS conventions

- Add theme semantics to the token owner. Keep the Workbench, precision, ambient and Create aliases where they serve different scopes. Two tokens with equal values are not always interchangeable.
- Add component rules at their existing owner. Keep one root definition per selector where cascade precedence allows it. Put responsive and state variants beside the family that owns them. Do not add a second override sheet.
- Keep complete Tailwind class names in maps and variants. `lib/utils.ts` owns the `clsx` plus `tailwind-merge` helper. Do not add a second class-merging helper.
- Keep runtime values in the component style or a bounded custom property. Examples are image transforms, portal positions, virtualized layout, card sizing and accent colors. They are not dead CSS.
- Keep the 639/640 and 1023/1024 viewport boundaries, the container queries for catalog, result and viewer widths, and the ResizeObserver-driven workspace layout. An open Activity panel changes the available workspace width without changing the viewport.
- Keep specificity and shorthand order when you merge rules. A repeated selector inside a media query has a different role from a duplicate root rule.
- Keep automatic Tailwind source detection unless you verified all dynamic consumers. [Dependencies](DEPENDENCIES.md) and the package manifest own the versions. Tailwind, the class helpers and GSAP each have a different role.

## Component geometry

- Single-line controls use the customUI control height (`--control-height`, 32px; `--control-height-sm` 30px, `--control-height-lg` 36px) and UI type step. The Interface spacing preference changes gaps and padding, not control height. Settings inherits this scale. Change these values only at their token owners. Compact icon clusters inside a toolbar (zoom, canvas background, status bar) may stay smaller.
- `studio-field` owns the field insets: 12px horizontal, and 6px vertical in a textarea. Inputs and selects take the control height without vertical padding. `studio-ghost-control` owns labeled action padding and an 8px icon gap. Icon-only SVG actions keep compact equal insets. Both have the control tone and the app border.
- The Create generation action is one line at the large control height (36px). `studio-workspace.css` owns its height, `create-composer.css` its padding, and `workbench-studio.css` its theme paint and type.
- Settings is a centered dialog up to 1200 × 900, bounded by the viewport. The header (with live search) and the section rail stay fixed; only the section content scrolls. The 252px left rail collapses to a 68px icon-only rail at ≤1100px with labels in tooltips; at ≤760px the sections fill the window as a list and each one opens as a page with a way back, search takes its own line, and wide controls go under their label. `lib/settingsSchema.ts` declares all sections, groups and rows rendered through `SettingsRow` so labels, tooltips, search and deep links stay in sync. `styles/studio-settings.css` owns the Settings dialog chrome, section rail, grouped cards, compact rows and theme picker; `workbench-studio.css` keeps the shared modal scrim and Workbench bridge rules.
- Onboarding is a guided setup in a centered 960 × 640 dialog, bounded by the viewport: a 52px header, a 236px step rail and one step with a fixed footer; only the step body scrolls. Below 640px it is a full-screen sheet with progress segments and a step menu instead of the rail. Each step asks for one decision, and paths and logs stay under Details. `styles/onboarding.css` owns this geometry. Provider names use the existing brand marks.
- Create layout follows the available workspace width, not the viewport. Create shows every column from 1120px, from 1380px when the workflow has its own editor, and from 1520px while Styles is open: a 320px main column, an optional Workflow or Styles panel (476 to 580px) and the canvas. From 2280px the columns grow. Below those widths and down to 720px, Prompt, Workflow and Styles share one 320px column (410 to 520px for Styles). Narrower workspaces use Configure and Preview navigation. A workflow with a dock keeps Prompt and Styles as tabs of one column, without Configure and Preview.
- A workflow with `composer.dock` in its module has no Workflow column. `components/recipes/dock/` gives it the picture, a dock under it with the main choice and its details, and one advanced panel. The panel opens beside the picture, or in place of the tiles on a narrow stage, so the picture it changes stays visible.
- The advanced panel groups settings by what they change in the picture. A value that Studio chooses shows the value and Auto. A setting that the provider ignores is off, with the reason in its tooltip, and a missing requirement has its fix in the same row. A dot on the panel's button shows that a value is not the default.
- The Create dock keeps its height in every state. Ratio, count, provider and model share one field look, and the line under Generate (`ToolbarFooterStatus` in `components/Toolbar.tsx`) shows one short state with its dot; the full text is its tooltip. Its fix button fits inside the line.
- The Create prompt grows from 192px to 320px and then scrolls. References do not add to its height.
- Workflow card art is 4:3 and loads lazily as 640 × 480 WebP. Each card reserves its image size while it loads.

## Motion

- GSAP is the standard. Typical durations are 150 to 250 ms.
- Animate state, reveal and feedback. Do not add motion for its own sake.
- Prefer `transform` and `opacity`. Press feedback does not scale whole cards or images.
- `lib/motionRuntime.ts` owns GSAP for the remaining product motion. `lib/gsapMotion.tsx` owns shared presence and route motion. Registry dialogs, menus, popovers, selects and sheets use customUI’s animation runtime and UI SDK for placement, focus, dismissal and exit. The overlay entry uses the Studio ease and lasts 220 ms; the overlay elevation contains the top highlight.
- Each surface has one entry owner: native route transitions, CSS panel transitions or GSAP. GSAP surfaces do not also use CSS opacity or geometry transitions. Presence keeps closing surfaces for the fast motion token (150 ms by default). `StudioTooltip` owns the shared 300 ms tooltip delay.
- `hooks/useTheme.ts` writes the accent custom properties and handles theme motion. CSS owns hover, press and focus paint, spinners and small disclosure transitions.
- Reduced motion has a CSS path and a JavaScript path. Keep their durations, easing, transform ownership and completion behavior together. Do not infer animation completion from screenshots.
- Registry modal scrims use the theme overlay tokens. A modal stack paints `--overlay-color` once; each nested modal applies `--overlay-blur` and the lighter `--overlay-nested-color`, so a dialog opened over Settings blurs and slightly darkens Settings too. Settings and other migrated dialogs let UI SDK own focus, scroll locking, nested Escape and inert background branches. Parent surfaces retain data until the close animation completes. Notifications use the active modal host.
- `CozyMascot` renders the supplied SVG in full and compact variants. The dark body and light features stay fixed; the steam, coffee, pencil and notebook follow the accent. GSAP pauses hidden mascots. `CozyEmblem` is the same drawing as print, without motion: every gift pack carries it as a seal, and Cozy accompanies the opening beside the pack. That opening (`components/gift/giftMotion.ts`) keeps one rhythm: every step lasts a multiple of one beat, the print develops over the plain wrapper, and any click or key finishes what moves. In onboarding, Cozy greets on the first step and celebrates on the last, and a step slides in from the direction of travel. System motion follows the OS; Reduced turns off decorative CSS and GSAP motion and leaves all content visible.

## Interaction

- Global drag and drop for references.
- Useful shortcuts: `Escape`, carousel navigation and comparison. `?` opens the keyboard shortcuts in Settings, ready to search (`components/settings/KeyboardShortcuts.tsx`); add a new shortcut to that list.
- Skip to content is the first Tab stop. It moves focus past the rail and header to the current view.
- When the live connection to the local server drops, the status bar says that the Studio server is offline and announces its return. The provider pills alone do not explain a server loss.
- The status bar never cuts a word. When it runs out of room it hides whole items in a fixed order (`FIT_STEPS` in `components/shell/StudioStatusBar.tsx`); a hidden label becomes the icon's tooltip. The workspace and the default provider show in Library and Create, where the view depends on them. Activity shows on every view except Jobs, which is the full list. Where they show, the workspace, the default provider and Activity with its running jobs stay at every width. Its panels share one header, rows and notice (`components/shell/widgetParts.tsx`).
- Numbers follow the UI language. Use `formatNumber` and `formatPercent` from `lib/i18n`, and `formatCredits` from `lib/chatgptUsageCopy.ts`; a `{percent}` in a message is formatted for you, so do not write the sign. Leave out a value that is not known: `0 B` is not "unknown".
- ChatGPT shows the OpenAI blossom and Codex the filled blossom with a terminal prompt, so each reads without its name (`components/ProviderBrandMark.tsx`). A provider dot is green when it can run, amber while it starts or misses something, and grey when it is off or not set up.
- Destructive confirmations explain the impact and the recovery.
- Demand-mounted surfaces show visible loading and error states. Do not leave silent gaps.
- Show a command only when it has real behavior or a blocked reason that the user can act on.
- Settings saves each change at once: text when its field loses the focus or on Enter, a slider when it is released. A notice names the change and offers **Undo**. When a save fails, the old value comes back and the notice says so. Full control for agents and spending ChatGPT credits ask first, in Settings and in the setup guide, and Undo never gives them back (`hooks/useSettingsChanges.ts`, `hooks/useSettingsConsent.ts`). Only a page that opens inside a section, such as a custom provider, has its own Save.
- The Create rail, its prompt, workflow controls and footer stay usable at narrow widths. Controls must not overlap the prompt or cause horizontal overflow.
- The shell owns the viewport and delegates scrolling to rails, dialogs and canvases. Check desktop and narrow mobile widths when you change overflow or fixed menus.
- A `:focus-within` wrapper can draw input focus. The Add styles search also has a forced-colors outline. Every focus ring uses `--focus-ring-color`, which the theme checks for contrast. Inspect the mounted control before you remove an `outline: none` declaration.

## Preserved exceptions

| ID        | Owner and reason                                             | Evidence and review trigger                                                                                                                                           |
| --------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSS-EX-01 | The react-scan development overlay must float above dialogs  | Now in `studio-foundation.css`; review by 2027-03-20 or when removing react-scan                                                                                      |
| CSS-EX-02 | Mobile workflow menu geometry must win over inline placement | Foundation/workspace rules; keep the earlier 390px evidence distinct from the 2026-09-26 audit. Review by 2027-03-20 or when dropdown positioning/mobile dock changes |
| CSS-EX-03 | Anchored style previews transition top/left for continuity   | `compact-style-selector.css`; layout cost not profiled. Review by 2027-03-20 or when profiling preview navigation                                                     |
| CSS-EX-04 | WebKit and Mozilla range pseudo elements need separate rules | `workbench-studio.css`; review by 2027-03-20 or when supported browsers change                                                                                        |
| CSS-EX-05 | Pixel-art rendering uses ordered compatibility values        | `studio-foundation.css`; review against explicit browser targets before removal                                                                                       |
| CSS-EX-06 | Workbench bridges preserve ambient and utility precedence    | `workbench-studio.css`; review when the imported Workbench contract changes                                                                                           |
| CSS-EX-07 | Reduced-motion rules shorten CSS animations and JS movement  | Foundation, workspace, GSAP adapters, theme hook; review with focus and completion behavior                                                                           |
| CSS-EX-08 | Some CSS and utility variants have unvisited consumers       | Audit inventory and host markers; absence in one browser session is not proof of disuse                                                                               |

The exceptions were reviewed on 2026-09-26. Review them again when the listed owner changes. Do not remove one only because a static audit reports a warning.
