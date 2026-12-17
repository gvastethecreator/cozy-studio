# Dependencies

Cozy Studio uses Bun as its package manager and backend runtime. `bun:sqlite` and Bun script APIs are runtime dependencies. Changing the package manager alone does not replace them.

## Version sources

- `package.json` declares dependency ranges, overrides, and the Bun baseline.
- `bun.lock` records resolved packages.
- `.github/workflows/ci.yml`, `pages.yml` and `release.yml` read the Bun version from `packageManager` (`bun-version-file: package.json`).
- `vitest.config.ts` owns tests. Tests import `vitest` directly; Vite+ supplies the build and check commands.

Read these files for current versions. A local run on another Bun release does not prove compatibility with the CI baseline.

## Compatibility constraints

- Keep the Bun baseline, CI runtime, and `@types/bun` aligned when changing the runtime.
- Review Vite, Vite+, the React plugin, Oxfmt, Oxlint, and matching overrides together. Vite+ pins its `vite` package (`@voidzero-dev/vite-plus-core`), Oxlint, Oxfmt and Vitest exactly; keep the root alias, overrides, `vitest` and `@vitest/coverage-v8` on the versions the installed Vite+ release declares. Vite+ 1.7 runs type-aware lint and the type check without `oxlint-tsgolint`; do not add it back as an override. Do not bump one pin solely to clear an outdated-package report.
- Before updating Sharp, verify `writePngFromSvg` through the Sprite Atlas fixture path. That path protects SVG rasterization used by atlas fixtures; a package install alone does not prove it works.
- Use a top-level override only for a demonstrated compatibility or security problem. Bun does not support nested overrides.

## Pinned packages

Effect is pinned to `4.2.1`. Keep domain cancellation separate from fiber interruption in tests: the Comfy executor must report unconfirmed cancellation, and the worker must retain `needs_review` when an interrupted job has no confirmed remote cancellation. A raw interrupted fiber does not promise to return the domain error from its cleanup.

JSDOM 31 uses `@napi-rs/canvas` for optional native canvas support; the old `canvas` package no longer enables it. Studio does not install either backend. Keep pixel and layout proof in a real browser; the DOM suite must also account for JSDOM's updated CSS handling, focus behavior and asynchronous document parsing. See the [JSDOM 31 release notes](https://github.com/jsdom/jsdom/releases/tag/v31.0.0).

Studio and the landing use Pretext `1.0.0`. The landing bundles its public entry instead of copying private implementation files. Its VGPU `0.6.0` shaders are prepared during the build with the matching `@vgpu/wgsl` version. Rebuild the tracked vendor output when updating these packages; do not retain stale output after a failed build. See the [Pretext release notes](https://github.com/chenglou/pretext/releases/tag/v1.0.0) and [VGPU migration guide](https://github.com/vercel-labs/vgpu/blob/v0.6.0/docs/migrations/0.6.0.docs.md).

The landing overrides `@modelcontextprotocol/server` to `2.4.0` because VGPU pins the vulnerable `2.0.0` release in its optional MCP CLI. The landing uses VGPU's browser entry and does not run that service. Remove the override when VGPU selects a patched version itself; review the CLI contract before using that optional service.

Vite+ stays on `1.10.0`. Vite+ `1.11.0` brings Rolldown `1.5`, which splits the page differently: the start page preloads about twice as many script files, and `bun run ui:chunks:verify` fails on the number of tiny chunks and on the size of the generation dock. Rolldown's `inlineChunks` option does not fix both, and merging the small chunks by hand breaks module execution order: the shell's import graph has circular dependencies (`packages/shared`, the icon catalog, the recipe routes), so the chunks cannot be repacked safely, and `strictExecutionOrder` wraps so much that it costs more bytes than the merge saves. Update the group when those circular imports are untangled and `bun run build` passes with the same budgets.

`bun audit` in `landing/` reports three moderate advisories for `css-what` 7, reached through `astro`, `svgo` and `css-select`. The fixed release is outside the range that `svgo` `4.1.0` accepts. It only runs during the build, on the repository's own files. Remove this note when a new `svgo` or `astro` brings the fix.

## Runtime and page packages

The portable ZIP installs with `--production`, so `dependencies` holds only what the local server and the portable scripts load. A package that only the built page uses belongs in `devDependencies`, also when its name sounds like a runtime library: Vite puts it into `dist/`. `react` and `react-dom` stay in `dependencies` because the extension host loads them to serve its module shims. `semver` is listed because the server requires it. `trayserve` is listed because the launchers spawn it for the Windows tray icon; it does nothing on other platforms.

An install from a checkout takes both groups, so `bun run studio` and the in-app updater can build the page. The licences of the page's packages travel in the ZIP, as [third-party licenses](../THIRD_PARTY_LICENSES.md#packages-inside-the-built-page) explains.

## Update workflow

1. Run `bun outdated` and `bun audit`. Review official release notes for the affected packages.
2. Identify the compatibility issue or feature that justifies each update. For an explicit full refresh, check both root and `landing/package.json` against the latest stable releases and review breaking changes. Otherwise keep unrelated versions unchanged.
3. Use `bun update` or explicit `bun add` commands. Do not edit `bun.lock` manually.
4. Run `bun install --frozen-lockfile`, then the affected migration check and `bun run validate` once at integration.
5. Record unresolved advisories and incompatible updates with their failing command. An outdated package is not, by itself, a failed gate.

See [Tooling](TOOLING.md) for the command and logging contracts.

Dependabot version proposals remain disabled by `open-pull-requests-limit: 0`. Alerts remain enabled. GitHub currently supports Bun version updates but not Bun security updates, so an automatic security job may fail in the npm updater despite the correct Bun configuration. Apply those fixes with Bun, then verify that GitHub closes the alert after the corrected lockfile reaches `main`. See [GitHub's ecosystem support](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories).

## Provider currency

`bun run providers:preflight` checks the configured routes, credentials and local model catalogs without generating an image. It does not prove account quota or successful generation. Codex and Grok use their local model catalogs; Antigravity also discovers models from its CLI. Keep saved job model choices intact when updating provider defaults.

For local CLI maintenance, compare `codex --version` with the [Codex changelog](https://learn.chatgpt.com/docs/changelog), use `grok update --check --json`, and use Antigravity's `agy update`. Update through the CLI's existing installation method. A running server or CLI process may need a restart before using its newly installed version.

Hosted contracts are documented by [Google](https://ai.google.dev/gemini-api/docs/image-generation), [xAI](https://docs.x.ai/developers/model-capabilities/images/generation), [fal.ai](https://fal.ai/models/fal-ai/flux/schnell/api), and [ComfyUI](https://docs.comfy.org/development/comfyui-server/comms_routes). API model availability does not establish entitlement on ChatGPT's subscription endpoint; verify that route independently before changing its chat-model contract.
