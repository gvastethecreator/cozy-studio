import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import JSZip from 'jszip';
import {
  compareStudioVersions,
  followsBetas,
  isNewerStudioRelease,
  isStableStudioVersion,
  isStudioVersion,
  type ReleaseNote,
  type RepositoryUpdateStatus,
} from '../../../packages/shared/src/repositoryUpdates';
import { PORTABLE_ZIP_LIMITS } from '../../../packages/shared/src/portableLimits';
import {
  errorServerText,
  serverText,
  withServerText,
  type ServerText,
} from '../../../packages/shared/src/serverMessages';
import {
  allowsReleaseDownloadUrl,
  toReleaseAssets,
  type ReleaseShowcases,
  type ShowcaseSource,
} from './releaseShowcase';

export const studioAppRoot = resolve(import.meta.dirname, '../../..');
const busyMessage = 'Wait for active jobs and operations to finish before updating.';

/** What is in progress when an update is asked for: HTTP mutations and queued or running jobs. */
export interface UpdateWork {
  operations: number;
  jobs: number;
}

/**
 * Why an update must wait, or null. force lets it go ahead with jobs in progress: the restart
 * requeues running jobs and the next start recovers them with the queued ones. Operations such
 * as an import always block.
 */
export function updateBusyReason({ operations, jobs }: UpdateWork, force = false) {
  return operations > 0 || (jobs > 0 && !force) ? busyMessage : null;
}
const launcherMessage = 'Start Studio with the launcher in the main Cozy Studio folder to update.';
const dataMessage =
  'Move Studio data, output folders and user extension folders outside the app folder before updating.';
const offlineMessage =
  'Studio could not reach GitHub. Check your internet connection and try again.';
/** fetch rejects only when it cannot connect or runs out of time; an HTTP error still resolves. */
function unreachable(error: unknown): never {
  throw withServerText(new Error(offlineMessage, { cause: error }), serverText('update.offline'));
}
const blockerTexts: Record<string, ServerText> = {
  [busyMessage]: serverText('update.busy'),
  [launcherMessage]: serverText('update.launcher'),
  [dataMessage]: serverText('update.dataFolder'),
};
/** The code of an update blocker, or undefined for one that only has English text. */
export function updateBlockerText(message: string | null): ServerText | undefined {
  return message ? blockerTexts[message] : undefined;
}
const {
  downloadBytes: MAX_DOWNLOAD_BYTES,
  extractedBytes: MAX_EXTRACTED_BYTES,
  entries: MAX_ENTRIES,
} = PORTABLE_ZIP_LIMITS;
type FetchRelease = (url: string, init?: RequestInit) => Promise<Response>;
interface PortableManifest {
  version: string;
  target: string;
}
export interface PublishedStudioRelease {
  version: string;
  tag: string;
  assets: { name: string; browser_download_url: string; digest: string | null; size: number }[];
  /** Newest first: this release, then the ones between the installed version and it. */
  notes?: ReleaseNote[];
  /** The assets of this release and of each skipped one, newest first, for the scenes. */
  showcaseSources?: ShowcaseSource[];
}

const MAX_NOTES = 10;
const MAX_NOTE_CHARS = 20_000;

function toNote(value: unknown, version: string): ReleaseNote {
  const item = value as { body?: unknown; html_url?: unknown };
  const url = typeof item.html_url === 'string' ? item.html_url : null;
  return {
    version,
    url: url?.startsWith('https://') ? url : null,
    body: typeof item.body === 'string' ? item.body.slice(0, MAX_NOTE_CHARS) : '',
  };
}

function invalidRelease() {
  return withServerText(
    new Error('The latest published Studio release has an invalid version.'),
    serverText('update.invalidRelease'),
  );
}

async function readReleaseList(
  url: string,
  fetchImpl: FetchRelease,
  installed: string,
  before?: string,
) {
  const response = await fetchImpl(url + '?per_page=' + MAX_NOTES * 2, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Cozy-Studio' },
    signal: AbortSignal.timeout(10_000),
  }).catch(unreachable);
  const list = JSON.parse((await readResponse(response, 2 * 1024 * 1024)).toString('utf8'));
  if (!Array.isArray(list)) throw invalidRelease();
  return list
    .flatMap((item) => {
      const version = typeof item?.tag_name === 'string' ? item.tag_name.replace(/^v/, '') : null;
      if (
        item?.draft ||
        (item?.prerelease && !followsBetas(installed)) ||
        !isNewerStudioRelease(version, installed) ||
        (before && compareStudioVersions(version, before) >= 0)
      )
        return [];
      return [{ version, item }];
    })
    .sort((a, b) => compareStudioVersions(b.version, a.version));
}

function parseManifest(contents: string): PortableManifest {
  const value = JSON.parse(contents) as PortableManifest;
  if (!isStudioVersion(value.version) || !/^(windows|linux|macos)-(x64|arm64)$/.test(value.target))
    throw withServerText(
      new Error('The portable version or target is invalid.'),
      serverText('update.invalidPortable'),
    );
  return value;
}

async function readResponse(response: Response, limit: number) {
  if (!response.ok || !response.body)
    throw withServerText(
      new Error('Cannot download the Studio release. Check your connection and try again.'),
      serverText('update.releaseDownload'),
    );
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body.cancel();
    throw withServerText(
      new Error('The Studio release exceeds the download size limit.'),
      serverText('update.downloadLimit'),
    );
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit)
        throw withServerText(
          new Error('The Studio release exceeds the download size limit.'),
          serverText('update.downloadLimit'),
        );
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  return Buffer.concat(chunks, bytes);
}

export async function readPublishedStudioRelease(
  fetchImpl: FetchRelease = fetch,
  installed?: string | null,
  withNotes = true,
): Promise<PublishedStudioRelease | null> {
  const base = process.env.STUDIO_GITHUB_API_BASE ?? 'https://api.github.com';
  const url = base.replace(/\/$/, '') + '/repos/gvastethecreator/cozy-studio/releases';
  let releases: Awaited<ReturnType<typeof readReleaseList>>;
  if (installed && followsBetas(installed)) {
    // GitHub's latest endpoint omits prereleases. One list supplies the target and its history.
    releases = await readReleaseList(url, fetchImpl, installed);
    if (!releases.length) return null;
  } else {
    const response = await fetchImpl(url + '/latest', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Cozy-Studio' },
      signal: AbortSignal.timeout(30_000),
    }).catch(unreachable);
    const item = JSON.parse((await readResponse(response, 1024 * 1024)).toString('utf8'));
    const version = typeof item?.tag_name === 'string' ? item.tag_name.replace(/^v/, '') : null;
    if (item?.draft || item?.prerelease || !isStableStudioVersion(version)) throw invalidRelease();
    releases = [{ version, item }];
    if (withNotes && isStudioVersion(installed) && Array.isArray(item.assets)) {
      // Missing history must never prevent an update to the checked stable release.
      releases.push(...(await readReleaseList(url, fetchImpl, installed, version).catch(() => [])));
    }
  }
  const { version, item } = releases[0];
  if (!Array.isArray(item.assets)) throw invalidRelease();
  return {
    version,
    tag: item.tag_name,
    assets: item.assets,
    notes: releases.slice(0, MAX_NOTES).map(({ item, version }) => toNote(item, version)),
    showcaseSources: releases.map(({ item, version }) => ({
      version,
      assets: toReleaseAssets(item.assets),
    })),
  };
}

function contains(root: string, path: string) {
  const rel = relative(root, path);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`));
}

function physicalPath(path: string): string {
  const absolute = resolve(path);
  if (existsSync(absolute)) return realpathSync(absolute);
  const parent = dirname(absolute);
  return parent === absolute ? absolute : join(physicalPath(parent), relative(parent, absolute));
}

function overlapsData(path: string, libraryDir: string) {
  return (
    contains(resolve(path), resolve(libraryDir)) ||
    contains(resolve(libraryDir), resolve(path)) ||
    contains(physicalPath(path), physicalPath(libraryDir)) ||
    contains(physicalPath(libraryDir), physicalPath(path))
  );
}

function isStateName(name: string) {
  return (
    name.toLowerCase() === '.studio' || /^(library|studio)\.sqlite(?:-(?:wal|shm))?$/i.test(name)
  );
}

/** Recovery folders are disposable only after proving they contain app code, never Studio data. */
export function removeAppCopy(dir: string, appRoot: string, protectedRoots: string[]) {
  const installRoot = dirname(resolve(appRoot));
  if (
    !['app.next', 'app.next.tmp', 'app.previous', 'app.failed'].some(
      (name) => join(installRoot, name) === resolve(dir),
    )
  )
    throw withServerText(
      new Error('Refusing to remove a folder outside the portable app copies.'),
      serverText('update.unsafeRemoval'),
    );
  if (!existsSync(dir)) return;
  if (protectedRoots.some((root) => overlapsData(dir, root)))
    throw withServerText(
      new Error('A recovery folder overlaps a registered storage folder. It was preserved.'),
      serverText('update.recoveryOverlap'),
    );
  const inspect = (path: string) => {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink())
      throw withServerText(
        new Error('A recovery folder contains a symbolic link. It was preserved.'),
        serverText('update.recoveryLink'),
      );
    if (stat.isDirectory())
      for (const name of readdirSync(path)) {
        if (isStateName(name))
          throw withServerText(
            new Error('A recovery folder contains Studio data. It was preserved.'),
            serverText('update.recoveryData'),
          );
        inspect(join(path, name));
      }
    else if (!stat.isFile())
      throw withServerText(
        new Error('A recovery folder contains an unsupported file. It was preserved.'),
        serverText('update.recoveryFile'),
      );
  };
  inspect(dir);
  parseManifest(readFileSync(join(dir, 'portable.json'), 'utf8'));
  if (!contains(realpathSync(installRoot), realpathSync(dir)))
    throw withServerText(
      new Error('The recovery folder leaves the install folder.'),
      serverText('update.recoveryOutside'),
    );
  rmSync(dir, { recursive: true });
}

function safeArchiveName(name: string) {
  const parts = name.replace(/\/$/, '').split('/');
  return (
    !name.includes('\\') &&
    parts.every(
      (part) =>
        part !== '' &&
        part !== '.' &&
        part !== '..' &&
        !/[<>:"|?*\x00-\x1f]/.test(part) &&
        !/[. ]$/.test(part) &&
        !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
    )
  );
}

async function stageArchive(bytes: Buffer, dir: string, expected: PortableManifest) {
  const archive = await JSZip.loadAsync(bytes);
  const entries = Object.values(archive.files);
  if (entries.length > MAX_ENTRIES)
    throw withServerText(
      new Error('The Studio release contains too many files.'),
      serverText('update.fileCount'),
    );
  const names = new Set<string>();
  for (const entry of entries) {
    const original =
      (entry as JSZip.JSZipObject & { unsafeOriginalName?: string }).unsafeOriginalName ??
      entry.name;
    const permissions =
      typeof entry.unixPermissions === 'string'
        ? parseInt(entry.unixPermissions, 8)
        : (entry.unixPermissions ?? 0);
    if (
      !safeArchiveName(original) ||
      !safeArchiveName(entry.name) ||
      (permissions & 0xf000) === 0xa000
    )
      throw withServerText(
        new Error('The Studio release contains an unsafe archive entry.'),
        serverText('update.unsafeEntry'),
      );
    const key = entry.name.toLowerCase().replace(/\/$/, '');
    if (names.has(key))
      throw withServerText(
        new Error('The Studio release contains duplicate archive paths.'),
        serverText('update.duplicatePaths'),
      );
    names.add(key);
  }
  const prefix = 'Cozy Studio/app/';
  const files = entries.filter((entry) => entry.name.startsWith(prefix) && !entry.dir);
  if (files.some((entry) => entry.name.slice(prefix.length).split('/').some(isStateName)))
    throw withServerText(
      new Error('The Studio release contains Studio data.'),
      serverText('update.archiveData'),
    );
  const manifestEntry = archive.file(`${prefix}portable.json`);
  if (!manifestEntry)
    throw withServerText(
      new Error('The Studio release is missing portable.json.'),
      serverText('update.missingManifest'),
    );
  const manifestChunks: Buffer[] = [];
  let manifestBytes = 0;
  await pipeline(
    manifestEntry.nodeStream(),
    new Writable({
      write(chunk, _encoding, callback) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        manifestBytes += buffer.length;
        if (manifestBytes > 64 * 1024)
          callback(
            withServerText(
              new Error('The portable manifest is too large.'),
              serverText('update.manifestLimit'),
            ),
          );
        else {
          manifestChunks.push(buffer);
          callback();
        }
      },
    }),
  );
  const manifest = Buffer.concat(manifestChunks).toString('utf8');
  const parsed = parseManifest(manifest);
  if (parsed.target !== expected.target || parsed.version !== expected.version)
    throw withServerText(
      new Error('The staged Studio version or target does not match the checked release.'),
      serverText('update.stagedMismatch'),
    );
  mkdirSync(dir);
  const marker = join(dir, 'portable.json');
  try {
    writeFileSync(marker, manifest, { flag: 'wx' });
  } catch (error) {
    // A broken marker would make removeAppCopy reject every subsequent update.
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      rmSync(marker, { force: true });
      rmdirSync(dir);
    }
    throw error;
  }
  let totalBytes = manifestBytes;
  for (const entry of files) {
    const rel = entry.name.slice(prefix.length);
    if (rel === 'portable.json') continue;
    const destination = resolve(dir, rel);
    if (!contains(dir, destination))
      throw withServerText(
        new Error('The Studio release contains an unsafe archive entry.'),
        serverText('update.unsafeEntry'),
      );
    mkdirSync(dirname(destination), { recursive: true });
    let fileBytes = 0;
    const limit = new Transform({
      transform(chunk, _encoding, callback) {
        fileBytes += chunk.length;
        totalBytes += chunk.length;
        callback(
          fileBytes > MAX_DOWNLOAD_BYTES || totalBytes > MAX_EXTRACTED_BYTES
            ? withServerText(
                new Error('The extracted Studio release exceeds the size limit.'),
                serverText('update.extractionLimit'),
              )
            : null,
          chunk,
        );
      },
    });
    await pipeline(entry.nodeStream(), limit, createWriteStream(destination, { flags: 'wx' }));
    const permissions =
      typeof entry.unixPermissions === 'string'
        ? parseInt(entry.unixPermissions, 8)
        : (entry.unixPermissions ?? 0);
    if (permissions & 0o111) chmodSync(destination, 0o755);
  }
}

export function createReleaseUpdates({
  appRoot = studioAppRoot,
  getProtectedRoots,
  restart,
  activeWork,
  fetchImpl = fetch,
  showcases,
  onShowcase,
}: {
  appRoot?: string;
  getProtectedRoots: () => string[];
  restart?: () => void;
  activeWork: () => UpdateWork;
  fetchImpl?: FetchRelease;
  /** Downloads the scenes of an available release. Left out, no scenes are offered. */
  showcases?: ReleaseShowcases;
  /** Called when scenes arrive after a check, so the page can read the status again. */
  onShowcase?: () => void;
}) {
  appRoot = resolve(appRoot);
  const current = parseManifest(readFileSync(join(appRoot, 'portable.json'), 'utf8'));
  const state: RepositoryUpdateStatus = {
    source: 'release',
    channel: 'releases',
    currentVersion: current.version,
    followsBetas: followsBetas(current.version),
    // The launcher clears this ticket once the server listens. Keep the startup fact
    // for this process only. A failed swap never serves this status to the browser.
    installedOnStartup: existsSync(join(appRoot, '.update-pending')),
    latestVersion: null,
    instanceId: randomUUID(),
    phase: 'idle',
    checkedAt: null,
    currentCommit: null,
    latestCommit: null,
    behind: 0,
    commits: [],
    canUpdate: false,
    canForceUpdate: false,
    canRestart: false,
    managedRestart: !!restart,
    canForceRestart: false,
    activeJobs: 0,
    blocker: null,
    error: null,
  };
  let pending: Promise<void> | null = null;
  let download: { url: string; size: number } | null = null;
  // Each check starts a new generation, so a slow download never fills in a later check's status.
  let showcaseRun = 0;
  function blocker() {
    return getProtectedRoots().some((root) => overlapsData(appRoot, root))
      ? dataMessage
      : basename(appRoot) !== 'app' || lstatSync(appRoot).isSymbolicLink() || !restart
        ? launcherMessage
        : null;
  }
  function status(): RepositoryUpdateStatus {
    const locked = state.phase === 'updating' || state.phase === 'restarting';
    const work = activeWork();
    const busy = updateBusyReason(work);
    const blocked = blocker();
    const ready = state.canUpdate && !blocked && !pending && !locked;
    const restartable = !!restart && !pending && !locked;
    return {
      ...state,
      blocker: blocked ?? busy,
      blockerText: updateBlockerText(blocked ?? busy),
      canUpdate: ready && !busy,
      canForceUpdate: ready && !!busy && !updateBusyReason(work, true),
      canRestart: restartable && !busy,
      canForceRestart: restartable && !!busy && !updateBusyReason(work, true),
      activeJobs: work.jobs,
    };
  }
  function assertUnblocked(force: boolean) {
    const blocked = blocker() ?? updateBusyReason(activeWork(), force);
    if (blocked) throw withServerText(new Error(blocked), updateBlockerText(blocked)!);
  }
  /** Notes and scenes belong to the release a check found; a failed check must not keep them. */
  function dropTargetDetails() {
    state.releaseNotes = undefined;
    state.showcase = undefined;
    showcaseRun += 1;
    showcases?.reset();
  }
  async function inspect(withNotes = false) {
    state.canUpdate = false;
    state.latestCommit = null;
    state.latestVersion = null;
    state.behind = 0;
    if (withNotes) dropTargetDetails();
    download = null;
    const release = await readPublishedStudioRelease(fetchImpl, current.version, withNotes);
    if (!release) {
      state.checkedAt = new Date().toISOString();
      return;
    }
    const asset = release.assets.find((item) => item.name === `Cozy-Studio-${current.target}.zip`);
    if (
      !asset ||
      !/^sha256:[a-f0-9]{64}$/i.test(asset.digest ?? '') ||
      !Number.isSafeInteger(asset.size) ||
      asset.size <= 0 ||
      asset.size > MAX_DOWNLOAD_BYTES
    )
      throw withServerText(
        new Error(
          'The Studio release needs a matching ZIP with a SHA-256 digest and a valid size.',
        ),
        serverText('update.missingAsset'),
      );
    const url = new URL(asset.browser_download_url);
    if (!allowsReleaseDownloadUrl(url))
      throw withServerText(
        new Error('The Studio release download must use HTTPS.'),
        serverText('update.https'),
      );
    download = { url: url.href, size: asset.size };
    state.latestVersion = release.version;
    if (withNotes) {
      state.releaseNotes = release.notes;
      // In the background: the scenes never delay the check, the notes or the install.
      if (showcases) {
        const run = showcaseRun;
        void showcases
          .refresh(release.showcaseSources ?? [], current.version)
          .then((refs) => {
            if (run !== showcaseRun || !refs.length) return;
            state.showcase = refs;
            // The page stops polling once a check is done, so it is told that scenes arrived.
            onShowcase?.();
          })
          .catch(() => undefined);
      }
    }
    state.latestCommit = asset.digest!.slice(7).toLowerCase();
    state.behind = compareStudioVersions(release.version, current.version) > 0 ? 1 : 0;
    state.checkedAt = new Date().toISOString();
    state.canUpdate = state.behind > 0;
  }
  async function check() {
    if (pending || state.phase === 'restarting') return status();
    state.phase = 'checking';
    state.error = null;
    state.errorText = null;
    pending = inspect(true)
      .then(() => {
        state.phase = 'idle';
      })
      .catch((error: Error) => {
        state.phase = 'error';
        state.error = error.message;
        state.errorText = errorServerText(error);
        state.canUpdate = false;
        dropTargetDetails();
      });
    try {
      await pending;
    } finally {
      pending = null;
    }
    return status();
  }
  function scheduleRestart() {
    state.phase = 'restarting';
    state.error = null;
    state.errorText = null;
    setTimeout(() => restart?.(), 500);
  }
  function apply(token: string, force = false) {
    if (pending || state.phase === 'restarting')
      throw withServerText(
        new Error('An update operation is already running.'),
        serverText('update.running'),
      );
    assertUnblocked(force);
    if (!state.latestCommit || token !== state.latestCommit)
      throw withServerText(
        new Error('Check for updates again before updating.'),
        serverText('update.checkAgain'),
      );
    const version = state.latestVersion;
    state.phase = 'updating';
    state.error = null;
    state.errorText = null;
    pending = (async () => {
      await inspect().catch((error: unknown) => {
        dropTargetDetails();
        throw error;
      });
      if (token !== state.latestCommit || version !== state.latestVersion) {
        dropTargetDetails();
        throw withServerText(
          new Error('A new release arrived. Check and review the update again.'),
          serverText('update.newRelease'),
        );
      }
      if (!state.canUpdate)
        throw withServerText(
          new Error('Studio is already up to date.'),
          serverText('update.current'),
        );
      assertUnblocked(force);
      const { url, size } = download!;
      const bytes = await readResponse(
        await fetchImpl(url, { signal: AbortSignal.timeout(300_000) }).catch(unreachable),
        size,
      );
      if (bytes.length !== size)
        throw withServerText(
          new Error('The Studio release download ended early. Try again.'),
          serverText('update.releaseDownload'),
        );
      if (createHash('sha256').update(bytes).digest('hex') !== token)
        throw withServerText(
          new Error('The Studio release ZIP failed its SHA-256 check.'),
          serverText('update.checksum'),
        );
      assertUnblocked(force);
      const root = dirname(appRoot);
      for (const name of ['app.next', 'app.next.tmp', 'app.previous', 'app.failed'])
        removeAppCopy(join(root, name), appRoot, getProtectedRoots());
      const staging = join(root, 'app.next.tmp');
      try {
        await stageArchive(bytes, staging, { target: current.target, version: version! });
        assertUnblocked(force);
        renameSync(staging, join(root, 'app.next'));
      } catch (error) {
        removeAppCopy(staging, appRoot, getProtectedRoots());
        if ((error as NodeJS.ErrnoException)?.code === 'ENOSPC')
          throw withServerText(
            new Error('Not enough space. Free up space and retry.'),
            serverText('storage.full'),
          );
        throw error;
      }
      scheduleRestart();
    })()
      .catch((error: Error) => {
        state.phase = 'error';
        state.error = error.message;
        state.errorText = errorServerText(error);
        state.canUpdate = false;
      })
      .finally(() => {
        pending = null;
      });
    return status();
  }
  function restartNow(force = false) {
    const { canRestart, canForceRestart } = status();
    if (!canRestart && !(force && canForceRestart))
      throw withServerText(
        new Error('Restart is unavailable. Finish active jobs or retry the failed update first.'),
        serverText('update.restartUnavailable'),
      );
    scheduleRestart();
    return status();
  }
  return {
    status,
    check,
    apply,
    restart: restartNow,
    showcase: () => (state.showcase?.length && showcases ? showcases.content() : []),
    blocksMutations: () => state.phase === 'updating' || state.phase === 'restarting',
  };
}
