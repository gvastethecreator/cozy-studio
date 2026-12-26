# Tooling

## Package manager and runtime

Cozy Studio uses **Bun** as package manager and backend runtime. Use `bun` or `bunx` for operational scripts. Do not use `npm`, `npx`, `pnpm`, or `yarn` for those scripts.

The repository pins Bun `1.5.0` through `packageManager`; the workflow setup steps read it from `package.json`, and `bun run validate` warns when the running Bun differs. Use `bun install` for a local dependency refresh. Use `bun install --frozen-lockfile` for reproducible validation and CI. `bun install` does not remove packages that `bun.lock` no longer lists, so `bun run validate` starts by listing them (`scripts/verify-installed-deps.ts`) without failing the gate. Follow [Clean dependency install](#clean-dependency-install) to repair that drift.

VS Code tasks run `bun` from the editor's `PATH`; `packageManager` does not switch that executable. Check `bun --version` in the editor's terminal before validation. Put the intended Bun installation directory, including `bunx`, first on `PATH` before starting the editor, then reopen it after changing `PATH`. Keep machine-specific executable paths in local editor settings.

`bun run portable:build [target]` builds a portable ZIP from the UI prepared by `bun run validate:release`. Targets are `windows-x64`, `windows-arm64`, `linux-x64`, `linux-arm64`, `macos-x64` and `macos-arm64`; the default matches the build host. It verifies the official pinned Bun release SHA-256, includes that target's unmodified executable and notices, and installs production dependencies with explicit OS/CPU options into an isolated folder under `.scratch/portable/`. Native install scripts are disabled for cross-platform safety; the required prebuilt Sharp binary must be present. Each archive has its own launcher, executable permissions, target record and SHA-256. The ZIP includes only the launchers, runtime imports and workers, starter lists, offline guides, UI assets in the Vite manifest, production dependencies and notices. Add new entry points and files read by path to [the portable inventory](../scripts/portableFiles.ts). When updating dependencies, check for licence notices that ship only in a README and include those files explicitly. Run `bun run portable:build <target> --list` to inspect the target's inventory without downloading Bun or writing a ZIP. Before writing a checksum, the builder reopens the ZIP, compares every file with the inventory, checks updater limits and scans names and contents for private repositories, local paths and credentials.

The release gate sets `VITE_STUDIO_API_BASE` to an empty string for its validation and UI build. This makes the UI use the portable server's selected port and prevents `.env.local` from baking a development API address into the ZIP. `portable:build` uses the existing UI manifest in `dist`; setting the variable only when packaging is too late. Build the UI once, then reuse it for all targets. Normal `build` and `build:ui` commands still support a separate API address for development and preview.

```bash
bun run validate:release
bun run portable:build windows-x64
```

These ZIPs are local artifacts. The command does not publish a release, and it does not include user Library data, credentials or `.env.local`. A cross-built ZIP needs a native startup check on its target OS and CPU. [Platform support](PLATFORMS.md) lists the OS requirements, and `PORTABLE.txt` inside the ZIP explains how to launch it.

Each ZIP has a `Cozy Studio/` root with a launcher and `app/`. The version in `app/portable.json` comes from `package.json`; it must match the release tag without the `v` prefix. The default Studio data folder is created beside `app/`, outside the update swap. Do not put user data in `app.next`, `app.next.tmp`, `app.previous` or `app.failed`.

Release preparation builds and verifies the target ZIPs before creating the version tag. With owner approval, push that tag to run `.github/workflows/release.yml`; it builds all six targets and creates a draft release. Inspect the assets and checksums, then publish the draft only with separate owner approval. The ZIPs are unsigned; include the [first-run steps](PLATFORMS.md#releases-and-updates) and native verification limits in the notes. GitHub must expose a `sha256:` asset digest for portable auto-update; an asset without it is rejected.

The Studio application is one Bun package. Nested `apps/*` and `packages/*` folders are source boundaries, not separate package manifests, until real `package.json` files exist.

`tsconfig.json` is the aggregate compatibility config that `vp check` uses. Environment truth lives in `tsconfig.web.json`, `apps/local-server/tsconfig.json`, `packages/shared/tsconfig.json`, `tsconfig.scripts.json`, and `tsconfig.browser-scripts.json`.

Tooling logs stay in `logs/tooling/`. The incremental server typecheck cache stays in `.cache/`; neither belongs in the source tree.

## When terminal output is too short

If `check`, `lint`, `test` or `build` fails and the terminal output is cut off:

1. Run `bun run tooling:logs`.
2. Open the matching `*.latest.log`.
3. Put the failed command and a relevant, sanitized excerpt in the issue or pull request. Remove credentials, private prompts and personal paths.

Each task keeps one `.latest.log`, and timestamped runs are pruned automatically. To clean them by hand, run `bun run tooling:logs:prune`.

## Canonical scripts

For documentation-only changes, run `bun run docs:check` and validate changed skill packages. For bounded code changes, select the affected existing checks. For broad product changes, run `bun run validate` once. `validate:fast` is a fixed subset, not diff-based selection.

Use one validation level per integration. Each broader gate includes the narrower checks it needs; do not rerun its components separately. For one test file, use `bun run test -- path/to/test.ts`.

`scripts/check-i18n.ts` is a step of `check` and `validate`. It parses the interface code and fails on fixed text that skips `t()`: JSX text, text props such as `aria-label`, `title`, `placeholder` or any prop ending in `Label` or `Title`, toasts, confirm dialogs and template strings with words. It also fails when the English and Spanish dictionaries differ in keys or `{variables}`, and when CSS or code finds a control by a fixed `aria-label`. Product names, units, key names and code stay allowed, and each exception in the script carries its reason. Put new text in `lib/i18n/{en,es}.ts`; `--count` prints the findings for each folder.

The check cannot see text in object properties, constants and helper functions (for example the labels in `lib/`), or text a function builds. It does not know whether a string goes to a model, a file or the database. Review those by hand, and never use translated text as a selector: use a `data-*` attribute.

Run `bun run check` or `bun run validate` after staging to see warnings for new or changed binaries over 1 MB (1,000,000 bytes). The warning checks staged content and local edits separately, including untracked files that Git does not ignore. It identifies binaries by Git's `binary` attribute or a NUL byte in the first 8,000 bytes. It does not block the gate or run a commit hook.

In VS Code, **Test file** runs the active `.test.ts` or `.test.tsx` file. **Test** runs the full Vitest suite; **Bun tests** runs the native cases.

| Script                               | Purpose                                                                                                              |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `bun run check`                      | Format, lint, typecheck, architecture source rules, agent surface and fixed interface text                           |
| `bun run architecture:source:verify` | Enforce architecture and ADR 0011 catalog-agnostic rules                                                             |
| `bun run theme:contrast`             | Verify WCAG contrast across surface themes, appearances, accents and workspace colors (`--verbose` prints all pairs) |
| `bun run validate:fast`              | Fixed unit subset + server typecheck                                                                                 |
| `bun run validate`                   | Main PR gate                                                                                                         |
| `bun run validate:release`           | Release gate                                                                                                         |
| `bun run typecheck:environments`     | Web, server, shared, and script boundaries                                                                           |
| `bun run docs:check`                 | Broken local doc links                                                                                               |
| `bun run release:showcase`           | Build `release/showcase/showcase.json` from the manifest and the scene SVGs                                          |
| `bun run release:showcase:check`     | Check the release's animated scenes; part of `validate:release`; writes a film strip to `.scratch/showcase-film/`    |
| `bun run repo:hygiene:verify`        | Reject tracked secrets, DBs, and scratch                                                                             |
| `bun run repo:assets:audit`          | Core budget and optional pack hashes                                                                                 |
| `bun run repo:assets:lock`           | Refresh optional pack integrity lock                                                                                 |
| `bun run core-assets:smoke`          | Isolated build and route smoke, no packs                                                                             |
| `bun run portability:smoke`          | Isolated local API health smoke                                                                                      |

## Workflow checks

Run `bun run build` to check Studio's UI, chunk budgets and server types. The build contains Default and Styles. Named workflow editors come from installed extensions. Use **Create → Workflow → Add workflows** to inspect available releases. A local build folder in `STUDIO_EXTENSION_SOURCES` is a development source and requires user review in **Settings → Extensions**.

For host changes, run the affected Vitest cases and the native extension host tests with `bun test apps/local-server/src/extensions/host/extensionHost.bun.test.ts`. For a release, follow [Workflow release checks](RELEASING.md#workflow-release-checks). Keep test profiles, Libraries, extension folders and ports separate from a running installation.

## Release scenes

`release/showcase/` holds the animated "what's new" scenes of the next release: `manifest.json` (version, scenes, translated change list) and one `<scene id>.svg` per scene. `bun run release:showcase` builds `showcase.json` from that folder; the app bundles it and a release publishes it. `bun run release:showcase:check` reads the same files with the validator that the app uses and prints one line for each fault. It fails when `showcase.json` is stale, the version does not follow the release (a fix release may keep an older manifest; a minor or major release needs scenes or an explicit `"scenes": []`), an English or Spanish text is missing, a limit is broken, a scene makes a request or is blank, or its last frame differs from its still version by more than 0.1 % of the picture. The last-frame comparison averages 8 x 8 pixel blocks, because the engine smooths text edges differently once an animation has run. The check uses the Chromium that Playwright already installs for CI. With scenes it also writes a film strip for human review, light and dark, English and Spanish, to `.scratch/showcase-film/`. With no scenes it runs no browser.

## Complete test pass

`bun run test` runs the complete Vitest suite. `vitest.config.ts` pins `VITE_STUDIO_API_BASE` to empty, so a custom port in `.env.local` does not change test results; a new `VITE_` variable that tests read needs the same pin. Native Bun cases use `bun:sqlite` and `Bun.Image` and are excluded from Vitest; `bun run test:bun` runs them. `validate` runs both.

`bun run test:coverage -- path/to/test.ts` adds V8 coverage through the pinned `@vitest/coverage-v8` package. It runs under Node through Vitest and is separate from the normal validation gate.

The full test task limits Vitest to eight workers, to avoid Windows filesystem and process contention. Set `VITEST_MAX_WORKERS` to a positive integer only when you need a different local limit.

The UI build checks chunk budgets. Keep optional surfaces demand-loaded and preserve the 500,000-byte main-entry limit; a smaller entry alone does not prove faster startup.

## Dependency maintenance

Follow the scoped update workflow in [Dependencies](DEPENDENCIES.md). It also lists the pinned packages. Keep unrelated packages unchanged.

If `bun install` stalls on Windows, see [Troubleshooting](TROUBLESHOOTING.md).

### Clean dependency install

Use this repair when installed packages no longer match `bun.lock`. Stop the dev server and other commands using this checkout first. Confirm that your current directory is the checkout root and that `node_modules` is its own dependency folder, not a link to a shared install. Removing that folder requires the owner's approval when an agent performs the repair. Keep `bun.lock` unchanged.

In PowerShell:

```powershell
Remove-Item -LiteralPath .\node_modules -Recurse -Force -ErrorAction Stop
bun install --frozen-lockfile
```

In a POSIX shell:

```sh
rm -rf -- node_modules && bun install --frozen-lockfile
```

Then run `bun run scripts/verify-installed-deps.ts` to check the new install. It reports drift without changing files or failing the gate.

## CI

CI must call these named scripts. Do not fork gate step lists inside workflow YAML.

The **Validate** job runs `validate:release` and the secret scan. The scan uses the full Git history and runs even when validation fails. Separate jobs check native initialization, migrations (`apps/local-server/src/dbMigration.bun.test.ts`) and API health on Windows and macOS; the macOS job runs on pushes to `main`. The Windows job also runs the Windows-only launcher and path tests, which the Linux Validate job reports as skipped.

## Releases

Releases use SemVer. The `version` field in `package.json` is the version, and the tag is `v` plus that version, for example `v0.1.0`. A tag with a `-` suffix, for example `v0.2.0-rc.1`, makes a prerelease. On the Releases channel, stable installations and 1.0.0-beta.1 see only stable releases. From beta 2, prerelease installations also see newer prereleases. Before 1.0, increase the patch number for fixes and the minor number for features or database migrations. Each portable ZIP records the version in its `portable.json`.

To make a release, follow [Releasing](RELEASING.md). It covers the private and public repositories, the pre-publish audit and each approval. In short:

1. On the `release/vX.Y.Z` branch, commit the new `version` in `package.json`.
2. Pass the [release gate](RELEASING.md#2-validate) for that commit, and finish a clean pre-publish audit.
3. Follow [Releasing](RELEASING.md#second-history-replacement) for the beta 2 branch replacement. Each public push needs separate approval. After the branch push, tag only the approved release commit, for example `git tag -a v0.4.0 release/v0.4.0 -m "v0.4.0"`, then `git push --no-follow-tags public v0.4.0`. Never push a `v*` tag to `origin`.
4. The `Release` workflow (`.github/workflows/release.yml`) starts. It stops if the tag does not match `package.json`. Then it runs `bun run validate:release`, builds the ZIPs for all six targets with `bun run portable:build`, and creates a draft GitHub Release with the ZIPs and a `SHA256SUMS` file.
5. Read the draft and edit its notes. Then publish it by hand. The workflow never publishes a release.

`bun run portable:build` fails when a ZIP is over the limits that the in-app updater enforces: 30,000 entries, 512 MiB for the ZIP or one file, and 1,536 MiB extracted (`packages/shared/src/portableLimits.ts`). Published versions keep those limits, so make the ZIP smaller instead of raising them.

The workflow runs only for pushed `v*.*.*` tags, not for branch pushes. Only its single job can write repository contents. If a run fails because of a network error, run the job again. If the tagged commit is wrong, do not move the tag: delete any draft that the run left, fix the release branch, and release the next patch version.
