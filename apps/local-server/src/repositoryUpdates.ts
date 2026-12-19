import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { version as runningVersion } from '../../../package.json';
import {
  followsBetas,
  isStudioVersion,
  type RepositoryUpdateChannel,
  type RepositoryUpdateStatus,
} from '../../../packages/shared/src/repositoryUpdates';
import {
  readPublishedStudioRelease,
  updateBlockerText,
  updateBusyReason,
  type UpdateWork,
} from './releaseUpdates';
import {
  type ServerMessageCode,
  errorServerText,
  serverText,
  withServerText,
} from '../../../packages/shared/src/serverMessages';
import type { ReleaseShowcases } from './releaseShowcase';

const exec = promisify(execFile);
const repoRoot = resolve(import.meta.dirname, '../../..');
// Only the dev launcher restarts Studio after an update; other launches update by hand.
const launcherMessage =
  'In-app updates need Studio started with bun run dev. Otherwise run git pull and bun install, then restart Studio.';

interface RepositoryUpdateOptions {
  root?: string;
  restart?: () => void;
  activeWork: () => UpdateWork;
  install?: () => Promise<void>;
  getChannel?: () => RepositoryUpdateChannel;
  readRelease?: typeof readPublishedStudioRelease;
  /** Downloads the scenes of a published release. Only the Releases channel offers them. */
  showcases?: ReleaseShowcases;
  /** Called when scenes arrive after a check, so the page can read the status again. */
  onShowcase?: () => void;
}

export function createRepositoryUpdates({
  root = repoRoot,
  restart,
  activeWork,
  getChannel = () => 'commits',
  readRelease = readPublishedStudioRelease,
  showcases,
  onShowcase,
  install = async () => {
    await exec(process.execPath, ['install', '--frozen-lockfile'], {
      cwd: root,
      windowsHide: true,
      timeout: 300_000,
      maxBuffer: 1024 * 1024,
    }).catch(() => {
      throw withServerText(
        new Error(
          'Dependency installation failed. Retry the update, or run bun install --frozen-lockfile in the repository.',
        ),
        serverText('update.dependencies'),
      );
    });
  },
}: RepositoryUpdateOptions) {
  const state: RepositoryUpdateStatus = {
    source: 'git',
    channel: getChannel(),
    currentVersion: root === repoRoot ? runningVersion : null,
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
  let needsInstall = false;
  let pending: Promise<void> | null = null;
  let showcaseRun = 0;

  function clearShowcase() {
    state.showcase = undefined;
    showcaseRun += 1;
    showcases?.reset();
  }
  /** After a failed check, notes and scenes of an older target must not stay on screen. */
  function dropTargetDetails() {
    state.releaseNotes = undefined;
    state.behind = 0;
    state.commits = [];
    clearShowcase();
  }
  function invalidateCheckedResult() {
    state.latestCommit = null;
    state.latestVersion = null;
    state.checkedAt = null;
    state.behind = 0;
    state.commits = [];
    state.releaseNotes = undefined;
    clearShowcase();
    state.canUpdate = false;
    state.blocker = null;
    state.blockerText = null;
    state.error = null;
    state.errorText = null;
  }
  function syncChannel() {
    const channel = getChannel();
    if (state.channel !== channel) {
      state.channel = channel;
      // A merged commit that still needs its install stays the target: with no target, check,
      // apply and restart would all refuse and the install could never finish.
      if (!needsInstall) invalidateCheckedResult();
    }
    return channel;
  }
  function assertChannel(channel: RepositoryUpdateChannel) {
    if (channel !== getChannel()) {
      syncChannel();
      invalidateCheckedResult();
      throw withServerText(
        new Error('The update channel changed. Check for updates again before updating.'),
        serverText('update.channelChanged'),
      );
    }
  }

  async function git(args: string[], failure: string, code?: ServerMessageCode) {
    try {
      const { stdout } = await exec(
        'git',
        ['-c', 'core.hooksPath=', '-c', 'merge.autoStash=false', ...args],
        {
          cwd: root,
          windowsHide: true,
          timeout: 30_000,
          maxBuffer: 1024 * 1024,
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
        },
      );
      return stdout.trim();
    } catch {
      // Git diagnostics may contain remote URLs with credentials.
      const error = new Error(failure);
      throw code ? withServerText(error, serverText(code)) : error;
    }
  }

  async function readCommitVersion(commit: string) {
    try {
      const version: unknown = JSON.parse(
        await git(['show', `${commit}:package.json`], 'Cannot read the installed version.'),
      ).version;
      return isStudioVersion(version) ? version : null;
    } catch {
      return null;
    }
  }

  async function inspect(channel: RepositoryUpdateChannel) {
    state.canUpdate = false;
    state.blocker = null;
    state.blockerText = null;
    const top = await git(
      ['rev-parse', '--show-toplevel'],
      'Updates require a Git checkout with an origin remote.',
      'update.noGit',
    );
    if (resolve(top) !== resolve(root))
      throw withServerText(
        new Error('Updates require the Studio repository root.'),
        serverText('update.root'),
      );
    state.currentCommit = await git(
      ['rev-parse', 'HEAD'],
      'Cannot read the installed commit.',
      'update.commit',
    );
    state.currentVersion = await readCommitVersion(state.currentCommit);
    state.latestCommit = null;
    state.latestVersion = null;
    state.behind = 0;
    state.commits = [];
    state.releaseNotes = undefined;
    clearShowcase();
    if (channel === 'releases') {
      const release = await readRelease(undefined, state.currentVersion);
      if (!release) {
        assertChannel(channel);
        state.checkedAt = new Date().toISOString();
        return;
      }
      await git(
        ['check-ref-format', `refs/tags/${release.tag}`],
        'The published Studio release has an invalid Git tag.',
        'update.invalidTag',
      );
      await git(
        [
          'fetch',
          '--no-tags',
          '--no-recurse-submodules',
          'origin',
          `+refs/tags/${release.tag}:refs/studio/latest-release`,
        ],
        'Cannot fetch the published release tag from origin. Check your connection and Git access, then try again.',
        'update.fetchTag',
      );
      state.latestCommit = await git(
        ['rev-parse', 'refs/studio/latest-release^{commit}'],
        'The release tag does not point to a commit.',
        'update.tagCommit',
      );
      state.latestVersion = release.version;
      state.releaseNotes = release.notes;
      if (showcases && state.currentVersion) {
        // In the background: the scenes never delay the check, the notes or the update.
        const run = showcaseRun;
        void showcases
          .refresh(release.showcaseSources ?? [], state.currentVersion)
          .then((refs) => {
            if (run !== showcaseRun || !refs.length) return;
            state.showcase = refs;
            // The page stops polling once a check is done, so it is told that scenes arrived.
            onShowcase?.();
          })
          .catch(() => undefined);
      }
    } else {
      await git(
        [
          'fetch',
          '--no-tags',
          '--no-recurse-submodules',
          'origin',
          '+refs/heads/main:refs/remotes/origin/main',
        ],
        'Cannot check origin/main. Check your connection and Git access, then try again.',
        'update.fetchMain',
      );
      state.latestCommit = await git(
        ['rev-parse', 'refs/remotes/origin/main'],
        'The origin remote has no fetched main branch.',
        'update.missingMain',
      );
    }
    assertChannel(channel);
    state.checkedAt = new Date().toISOString();
    const [branch, dirty, counts] = await Promise.all([
      git(['branch', '--show-current'], 'Cannot read the current branch.', 'update.branch'),
      git(
        ['status', '--porcelain', '--untracked-files=normal'],
        'Cannot inspect local changes.',
        'update.inspectChanges',
      ),
      git(
        ['rev-list', '--left-right', '--count', `HEAD...${state.latestCommit}`],
        'Cannot compare commits with the update target.',
        'update.compare',
      ),
    ]);
    const [ahead, behind] = counts.split(/\s+/).map(Number);
    const log = behind
      ? await git(
          ['log', '--no-merges', '-n', '20', '--format=%H%x1f%s', `HEAD..${state.latestCommit}`],
          'Cannot list the new commits.',
          'update.list',
        )
      : '';
    assertChannel(channel);
    state.behind = behind;
    state.commits = log
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [commit = '', title = ''] = line.split('\x1f');
        return { commit, title };
      });
    // A blocker only matters when there is something to apply.
    if (behind !== 0 || needsInstall) {
      if (branch !== 'main') {
        state.blocker = 'Switch to main before updating.';
        state.blockerText = serverText('update.switchBranch');
      } else if (dirty) {
        state.blocker = 'Save or commit local changes and untracked files before updating.';
        state.blockerText = serverText('update.dirty');
      } else if (ahead > 0) {
        state.blocker = `Local commits differ from the update target: ${ahead} commit${ahead === 1 ? ' is' : 's are'} not in it. Review the repository before updating.`;
        state.blockerText =
          ahead === 1
            ? serverText('update.aheadOne')
            : serverText('update.aheadMany', { count: ahead });
      } else if (!restart) {
        state.blocker = launcherMessage;
        state.blockerText = serverText('update.devLauncher');
      }
    }
    state.canUpdate = !state.blocker && (behind > 0 || needsInstall);
  }

  function status(): RepositoryUpdateStatus {
    syncChannel();
    const locked = state.phase === 'updating' || state.phase === 'restarting';
    const work = activeWork();
    const busy = updateBusyReason(work);
    const ready = state.canUpdate && !locked && !pending;
    const restartable = !!restart && !locked && !pending && !needsInstall;
    return {
      ...state,
      followsBetas: state.channel === 'releases' && followsBetas(state.currentVersion),
      blocker: state.blocker ?? busy,
      blockerText: state.blockerText ?? updateBlockerText(busy),
      canRestart: restartable && !busy,
      canForceRestart: restartable && !!busy && !updateBusyReason(work, true),
      activeJobs: work.jobs,
      canUpdate: ready && !busy,
      canForceUpdate: ready && !!busy && !updateBusyReason(work, true),
    };
  }

  async function check() {
    if (pending || state.phase === 'restarting' || needsInstall) return status();
    state.phase = 'checking';
    state.error = null;
    state.errorText = null;
    const channel = syncChannel();
    pending = inspect(channel)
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
    // Allow the accepted response to reach the browser before closing HTTP.
    setTimeout(() => restart?.(), 500);
  }

  /** force: true goes ahead with jobs in progress; see updateBusyReason. */
  function apply(expectedCommit: string, force = false) {
    if (pending || state.phase === 'restarting')
      throw withServerText(
        new Error('An update operation is already running.'),
        serverText('update.running'),
      );
    if (!restart)
      throw withServerText(new Error(launcherMessage), serverText('update.devLauncher'));
    const busy = updateBusyReason(activeWork(), force);
    if (busy) throw withServerText(new Error(busy), updateBlockerText(busy)!);
    const channel = syncChannel();
    if (!state.latestCommit || expectedCommit !== state.latestCommit)
      throw withServerText(
        new Error('Check for updates again before updating.'),
        serverText('update.checkAgain'),
      );
    state.phase = 'updating';
    state.error = null;
    state.errorText = null;
    pending = (async () => {
      if (needsInstall) {
        const head = await git(
          ['rev-parse', 'HEAD'],
          'Cannot read the installed commit.',
          'update.commit',
        );
        if (head !== state.currentCommit || head !== expectedCommit)
          throw withServerText(
            new Error(
              'The repository changed after the update. Restore the applied commit before retrying installation.',
            ),
            serverText('update.repositoryChanged'),
          );
      } else {
        await inspect(channel).catch((error: unknown) => {
          dropTargetDetails();
          throw error;
        });
        if (state.latestCommit !== expectedCommit)
          throw withServerText(
            new Error('New commits arrived. Check and review the update again.'),
            serverText('update.newCommits'),
          );
        const blocked = state.blocker ?? updateBusyReason(activeWork(), force);
        if (blocked) {
          const text = state.blockerText ?? updateBlockerText(blocked);
          throw text ? withServerText(new Error(blocked), text) : new Error(blocked);
        }
        if (!state.canUpdate)
          throw withServerText(
            new Error('Studio is already up to date.'),
            serverText('update.current'),
          );
        assertChannel(channel);
        await git(
          ['merge', '--ff-only', '--no-edit', expectedCommit],
          'Update could not fast-forward safely. Local work was preserved; check the repository manually.',
          'update.fastForward',
        );
        needsInstall = true;
        state.currentCommit = expectedCommit;
        state.currentVersion = await readCommitVersion(expectedCommit);
        state.behind = 0;
        state.commits = [];
      }
      await install();
      needsInstall = false;
      scheduleRestart();
    })()
      .catch((error: Error) => {
        state.phase = 'error';
        state.error = error.message;
        state.errorText = errorServerText(error);
        state.canUpdate = needsInstall;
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
    blocksMutations: () =>
      needsInstall || state.phase === 'updating' || state.phase === 'restarting',
  };
}

export type RepositoryUpdates = ReturnType<typeof createRepositoryUpdates>;
