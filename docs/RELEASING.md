# Releasing

This page is the release process for Cozy Studio. It covers the two repositories, the rules that protect the public one, the audit that every commit passes before it becomes public, and the steps from a frozen branch to a published release. [Tooling](TOOLING.md#releases) describes the release workflow and the portable ZIPs it builds.

## Two repositories

Day-to-day work and public releases live in separate repositories. Both are remotes of the same working checkout.

| Remote   | Repository                         | Visibility | Receives                                     |
| -------- | ---------------------------------- | ---------- | -------------------------------------------- |
| `origin` | `gvastethecreator/cozy-studio-dev` | Private    | All daily work: branches, commits, CI runs   |
| `public` | `gvastethecreator/cozy-studio`     | Public     | Releases and approved hotfixes, nothing else |

`main` tracks `origin/main`, so a plain `git push` always goes to the private repository. Touching `public` requires naming it on purpose.

The public repository receives the **full commit history** of each release. A release is a plain fast-forward push of `release/vX.Y.Z` to `public/main`. Once a commit is public it cannot be changed without a force push, so every commit passes the [pre-publish audit](#pre-publish-audit) first, and leaks are fixed by rewriting commits that are not public yet.

Until the [one-time history replacement](#first-release-one-time-history-replacement), the two histories are unrelated and `public` stays as it is.

## Hard rules

1. **Never force-push to `public`.** The only exception is the [one-time history replacement](#first-release-one-time-history-replacement), with the owner's explicit approval at that moment. After it, a push to `public` that is rejected as non-fast-forward means something is wrong: stop and investigate.
2. **Nothing reaches `public` without the owner's explicit approval at each step.** Pushing the branch, pushing the tag and publishing the draft release are three separate approvals. Approval for one step does not cover the next. An agent never infers approval from a task description or a plan.
3. **Daily work goes only to `origin`.** Feature branches, fixes, docs, plans and experiments stay private until a release.
4. **`public` receives only releases**, plus hotfixes that the owner approves, through the same flow.
5. **Every new commit passes the pre-publish audit.** Messages and diffs, every commit in the range, not only the final tree. A secret or a private file that a later commit deleted is still in history.
6. **Never publish private or generated material.** That includes `.local/`, `.scratch/`, `.env.local`, credentials, Provider Secret values, tokens, SQLite databases, logs, transcripts, generated images, build output and any file over 100 MB, in any commit.
7. **Do not push `v*` tags to `origin`.** A pushed `v*.*.*` tag starts `release.yml` in whichever repository receives it. Never run `git push --tags` or `git push --follow-tags` to `origin`. Mark the private source of a release with its `release/vX.Y.Z` branch.
8. **Do not merge changes on `public`.** Pull requests, Dependabot updates and web edits on the public repository are ported to `origin` and ship with the next release. A commit merged directly on `public` makes the next release push non-fast-forward.
9. **Until the history replacement, fetch `public` without tags:** `git fetch public --no-tags`. The public `v0.*` tags point to different commits than the local tags with the same names.

## Pre-publish audit

Run the audit on every commit that is not public yet, before each push to `public`. Commit messages follow the rules in `AGENTS.md`, and the audit checks that they did.

```powershell
git fetch public --no-tags
$range = "public/main..release/vX.Y.Z"   # first release: the whole branch, see below
git log --reverse --format="%h %an <%ae>%n%s%n%b" $range   # messages and identities
git log --reverse -p $range                                # every diff
```

Look for:

- **Third-party projects.** Mentions of other projects or products as inspiration or comparison in messages, comments or docs, such as "make it work like X", "copied from Y" or "same as Z". Credited dependencies and license notices are fine.
- **Private content.** Unreleased style packs, pack IDs, collections and curation data from the private `cozy-styles-dev` repository (see ADR 0011 in `AGENTS.md`); private plans and their ticket IDs; internal codenames; personal paths; personal data.
- **Secrets.** Keys, tokens, cookies, passwords, Provider Secret values and credential files.
- **Unwanted files.** Ignored paths, databases, logs, generated images and large binaries.

Searches that help, on top of reading the diff:

```powershell
# Messages
git log --format="%h %s%n%b" $range | Select-String -Pattern 'like |inspired|copied|clone of|same as|pack_|cozy\.pack-|\bW\d{2,}\b|cozy-styles-dev|\.local/'
# Added or removed text in any commit
git log --format="%h %s" -G 'pack_[0-9]|cozy\.pack-|\.local/plan|C:\\Users\\|X:\\|api[_-]?key|secret|token' $range
# Paths that must never be tracked
git log --format="" --name-only $range | Sort-Object -Unique | Select-String '^(\.local|\.scratch)/|\.env\.local$|\.(db|sqlite)$|\.log$'
# Blobs over 50 MB in any commit (GitHub rejects files over 100 MB)
git rev-list --objects $range | git cat-file --batch-check="%(objecttype) %(objectsize) %(objectname) %(rest)" | Where-Object { $p = $_ -split ' ', 4; $p[0] -eq 'blob' -and [int64]$p[1] -gt 50MB }
bun run repo:hygiene:verify
```

The secret scan in CI reads the full history on both repositories, so it also catches a secret that a later commit removed.

### Fixing a leak

Fix leaks only in commits that are not public yet. Rewriting changes their hashes, so do it before the push and tell other agents working in the checkout first.

1. Back up the current state: `git bundle create <outside-the-repo>\cozy-studio-pre-rewrite.bundle --all`.
2. For one or two recent commits, `git rebase -i public/main` and reword or edit them.
3. For more, use `git filter-repo` limited to the unpublished range, so public commits keep their hashes:

   ```powershell
   # replacements.txt lines: literal text==>replacement, or regex:pattern==>replacement
   git filter-repo --force --refs public/main..main public/main..release/vX.Y.Z --replace-message replacements.txt --replace-text replacements.txt
   ```

   Use `--message-callback` or `--blob-callback` for changes that a replacement list cannot express, and `--path <file> --invert-paths` to remove a file from every commit.

4. Restore the remotes if `filter-repo` removed them, rerun the audit, then push the rewritten branches to `origin` with `git push --force-with-lease origin main release/vX.Y.Z`. That force push goes only to the private repository and still needs the owner's approval.

## Workflow release checks

1. Check the candidate workflow archives against the release build of Studio. Verify the minimum API version, manifest, permissions, hashes and starter flags in the official index. Publish only approved archives. Confirm the compatible downloads are available before publishing Studio.
2. Inspect the UI build and portable ZIP. Default and Styles must work without extensions. Check that named editors and their assets are absent. Use an isolated profile, Library and extension folder for each installation test.
3. Test a first start online and offline. Confirm verified starters install disabled, deselection and **Skip** leave them off, and a failed download can be retried. Test **Add workflows**, re-enabling an installed copy offline and removal across a restart. A changed archive must require review again.
4. Upgrade a copy of an earlier installation. Check opt-outs, deferral, dismissal and partial completion. Load old recipes and drafts with the owner present and missing. Verify both [run copies and rollback](UPGRADING.md#recover-earlier-runs) against the backup. Stop the release on missing data, an unverified copy or an unexpected grant.
5. Check `studio_recipes` and the free `studio_plan_generation` path. Disabled or UI-only workflows must not generate. Verify that only the user can enable code. Include download requirements, review and the rollback link in the release notes.

## Release steps

Commands are PowerShell, run from the checkout root. Replace `X.Y.Z` with the release version.

### 1. Freeze

On the Releases channel, stable installs check GitHub’s latest stable release. Prerelease installs select the highest newer SemVer among recent published releases, including prereleases. Drafts never qualify. Installing a stable version ends beta updates. Version 1.0.0-beta.1 predates this rule. It needs one manual beta download or can detect 1.0.0 automatically.

Choose the version with SemVer, as [Tooling](TOOLING.md#releases) describes. Before 1.0, a release with features or database migrations increases the minor number.

```powershell
git switch main
git pull --ff-only
git switch -c release/vX.Y.Z
git push -u origin release/vX.Y.Z
```

From now on the branch takes only fixes, docs and release preparation. Features keep landing on `main` for the next release.

### 2. Validate

All of the following must pass on the release branch:

- `bun run validate` and `bun run validate:release` are green. `validate:release` includes the format check that public CI runs; fix formatting with `bun run fmt` before tagging. It also runs `bun run release:showcase:check`, which stops a broken [update showcase](#update-showcase) (wrong version, missing language, a scene that makes a request, a blank scene, or a last frame that differs from its still by more than 0.1% of the pixels). Review its film strips in `.scratch/showcase-film/` in light and dark.
- CI on `origin` is green for the branch head.
- **Upgrade test.** Install the latest public release ZIP, create a Library with a few images, jobs and settings, and back up its data folder. Start the new build on that data. Confirm that every database migration runs, that images, settings and credentials survive, and that the app starts cleanly. Restore the backup and repeat once to prove the backup works.
- **Clean install smoke test** of the Windows x64 ZIP built by `bun run portable:build windows-x64`: extract it to a new folder, launch it, finish onboarding and generate one image.
- **Manual checks:** the Spanish UI, including toasts and error messages; the ComfyUI launcher; and any area named in the release notes.

### 3. Docs

On the release branch:

- Set `version` in `package.json` to `X.Y.Z`. `release.yml` stops if the tag does not match it.
- Add a `CHANGELOG.md` entry: highlights, breaking changes, migrations and known limits. It becomes the release notes.
- Create the [update showcase](#update-showcase) from the finished entry.
- Update `README.md` and the screenshots when the UI changed.
- Write an upgrade guide for users and agents when the release changes setup, settings, data layout or the MCP surface.
- Rerun `bun run validate:release` after these commits.

### 4. Audit

Run the [pre-publish audit](#pre-publish-audit) on `public/main..release/vX.Y.Z` and fix every finding. Then check that nothing changed on `public` since the last release and that the push will be a fast-forward:

```powershell
git fetch public --no-tags
git merge-base --is-ancestor public/main release/vX.Y.Z   # exit code 0: fast-forward
```

### 5. Publish

Each push needs its own approval from the owner.

```powershell
# Approval 1: update public main (plain push, must be a fast-forward)
git push public release/vX.Y.Z:main

# Approval 2: tag the release; this starts release.yml on public
git tag -a vX.Y.Z release/vX.Y.Z -m "vX.Y.Z"
git push public vX.Y.Z
```

Push the tag only to `public`.

### 6. Release

`release.yml` runs `bun run validate:release`, builds the six portable ZIPs and `SHA256SUMS`, and creates a draft release.

- Check that the draft has all six ZIPs and `SHA256SUMS`, plus `Cozy-Studio-Showcase.json` when the release has scenes: seven files, or eight with scenes. Each asset must show a `sha256:` digest. Portable auto-update rejects a ZIP without one, and Studio ignores a scenes file without one. A prerelease tag, a release with no scenes and a patch release that keeps the older showcase attach no scenes file, and that is correct. `SHA256SUMS` lists only the ZIPs.
- Replace the generated notes with the changelog entry. Include the unsigned-ZIP [first-run steps](PLATFORMS.md#releases-and-updates) and which ZIPs are runtime-verified.
- Write every link in the notes, and in the changelog entry they come from, as a full `https://github.com/gvastethecreator/cozy-studio/blob/main/...` link. Studio's update window shows only `https://` links, and GitHub resolves a relative link against the release page.
- Approval 3: publish the draft.

If the run fails for a network error, rerun the job. If the tagged commit is wrong, do not move the tag: delete the draft, fix the release branch and release the next patch version.

### 7. After the release

- Update the landing page when it describes features or versions.
- Publish the required releases before Studio. Update `index-api-1.38.json` in `cozy-extensions` and keep its legacy `index.json` unchanged ([catalog compatibility](adr/0016-code-extensions.md)). Update `index.json` in `cozy-styles` for style packs. Check that each extension and pack declares an API version that the release supports.
- Close the issues the release fixed, with a link to the release.
- Announce the release.

### 8. Sync back

- Merge `release/vX.Y.Z` into `main` so its fixes and version bump are not lost, then push `main` to `origin`.
- Keep the release branch for hotfixes until the next minor release.

## Update showcase

The update showcase is the set of animated scenes that Studio shows with the release notes before an update, and in the update guide after it. Its source is `release/showcase/`: `manifest.json` and one SVG file for each scene. `bun run release:showcase` builds `showcase.json` from it, and `release.yml` attaches that file as `Cozy-Studio-Showcase.json`.

A small release may have no scenes. For a fix release (same major and minor version as the manifest) the manifest may keep its older version; the workflow then attaches nothing and the guide does not open. A minor or major release needs a manifest for its own version, with scenes or an explicit `"scenes": []`. The workflow skips the asset for prerelease tags, so a prerelease manifest may keep an older version or name the stable version that the prerelease leads to.

To create the scenes, after the changelog entry is final:

1. Read the `CHANGELOG.md` entry. Choose 2 to 4 changes that a user can _see_. Skip internal work.
2. For each, write one sentence of at most 90 characters and one action that tells it: cards dealt, a cable that lights up, pictures that move together. Write every title, sentence and alternative text in English and Spanish.
3. Draw the final pose first. Then animate towards it with `from` keyframes.
4. Run `bun run release:showcase` and `bun run release:showcase:check`, then review the film strips in light and dark.
5. The owner approves the film strips together with the release notes.

Quality limits: original art; one idea per scene; 5 to 8 seconds; at most 12 words in the art and no emoji; readable at 360 px wide; both themes; no product or pack names; the picture must not promise something the release does not do.

## First release: one-time history replacement

The local history was rewritten on 2026-12-09 to remove authoring material and other data. The current public history still contains that data, and it shares no commit with the private history. At the next release, the public history is replaced **once** by the cleaned private history. Until then, `public` stays as it is.

This is the only planned force push to `public`. It needs the owner's explicit approval at the moment of the push, even if the release was approved earlier. The old public history is not kept on `public`: no archive branch, no archive tag.

1. **Final audit of the whole history.** Run the [pre-publish audit](#pre-publish-audit) with `$range = "release/vX.Y.Z"`: every commit since the first one, messages and diffs, for secrets, third-party mentions, private packs and unwanted files. Fix findings with [Fixing a leak](#fixing-a-leak), using the whole branch as the range, and push the result to `origin`.
2. **Private backup of the old public history.** Record the current public hash, then keep a copy outside `public`: a local bundle outside the repository, and optionally a branch in the private repository.

   ```powershell
   git fetch public --no-tags
   $old = git rev-parse public/main
   git bundle create <outside-the-repo>\cozy-studio-public-before-rewrite.bundle public/main
   git push origin "$($old):refs/heads/archive/public-before-rewrite"   # private only, optional
   ```

3. **Replace the history.** With approval, push with a lease on the recorded hash, so the push fails if `public` changed since the audit:

   ```powershell
   git push public release/vX.Y.Z:main --force-with-lease="main:$old"
   ```

4. **Old tags and releases.** The public `v0.1.1`, `v0.2.0` and `v0.3.0` tags still point to the old commits and keep them reachable. Replace them with the local tags of the same names, which point to the rewritten commits. Each tag push needs approval; a tag push can start `release.yml`, and that run fails harmlessly because the release already exists. Check the existing GitHub releases still show their tags and assets. Old commits can stay reachable by hash on GitHub for a while; removing them completely needs a request to GitHub Support.
5. **Push the new tag** as in [Publish](#5-publish), approval 2.
6. **Verify the workflows.** Check that CI, `release.yml` and `pages.yml` run on `public` as expected, that the draft release is complete, and that the landing page still deploys.
7. **Tell contributors.** Existing clones and forks need a fresh clone or `git reset --hard public/main`. Open pull requests on `public` must be recreated.

After this push, rule 9 no longer applies: tags match on both sides, and every later release is a normal fast-forward push of the full history, gated by the audit.

## Hotfix

1. Branch from the released source: `git switch -c hotfix/vX.Y.Z+1 release/vX.Y.Z`, or continue on `release/vX.Y.Z`.
2. Commit the fix and bump the patch version in `package.json`. Add a short `CHANGELOG.md` entry.
3. Run step 2 at the scope of the fix, at least `bun run validate:release` and the Windows smoke test.
4. Audit and publish with steps 4 and 5. Each push needs approval.
5. Finish steps 6 to 8, and merge or cherry-pick the fix into `main`.

A hotfix must start from the release source, not from `main`, so that unreleased work does not ship.
