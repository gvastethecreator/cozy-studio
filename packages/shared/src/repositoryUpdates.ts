import type { ServerText } from './serverMessages';
export const STUDIO_RESTART_EXIT_CODE = 75;
export type RepositoryUpdateChannel = 'commits' | 'releases';

/**
 * A version that Studio can run: `X.Y.Z`, or a prerelease such as `1.0.0-beta.1`. An installed
 * prerelease still updates to later stable versions; Studio only ever offers stable ones.
 */
export function isStudioVersion(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?$/.test(value) &&
    value
      .split('-')[0]
      .split('.')
      .every((part) => Number.isSafeInteger(Number(part)))
  );
}

export function isStableStudioVersion(value: unknown): value is string {
  return isStudioVersion(value) && !value.includes('-');
}

/** A stable version follows its own prereleases: 1.0.0-beta.1 < 1.0.0 < 1.0.1. */
export function compareStudioVersions(left: string, right: string) {
  const [aCore, aPre] = left.split('-');
  const [bCore, bPre] = right.split('-');
  const a = aCore.split('.').map(Number);
  const b = bCore.split('.').map(Number);
  // Two prereleases of one version compare equal: Studio never offers a prerelease.
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || Number(!aPre) - Number(!bPre);
}

/** One published release's notes, as GitHub holds them. `body` is Markdown. */
export interface ReleaseNote {
  version: string;
  url: string | null;
  body: string;
}

/** The animated scenes of one release that the server downloaded and checked. */
export interface UpdateShowcaseRef {
  version: string;
  /** SHA-256 of the showcase file, in lower-case hex. */
  digest: string;
}

export interface RepositoryUpdateStatus {
  source: 'git' | 'release';
  channel: RepositoryUpdateChannel;
  currentVersion: string | null;
  /** The portable launcher swapped the app before starting this server. */
  installedOnStartup?: boolean;
  latestVersion: string | null;
  instanceId: string;
  phase: 'idle' | 'checking' | 'updating' | 'restarting' | 'error';
  checkedAt: string | null;
  currentCommit: string | null;
  latestCommit: string | null;
  behind: number;
  /** The newest commits an update would apply, newest first, at most 20. Empty for releases. */
  commits: Array<{ commit: string; title: string }>;
  /**
   * Notes of the release an update would install and of each newer release you skipped, newest
   * first. Set on a release check; absent when the notes could not be read or for commits.
   */
  releaseNotes?: ReleaseNote[];
  /**
   * Releases whose scenes are ready to read from `GET /api/updates/showcase`, newest first. Absent
   * while they download, when a release has none, and for the Commits channel.
   */
  showcase?: UpdateShowcaseRef[];
  canUpdate: boolean;
  /**
   * True when queued or running jobs are the only reason canUpdate is false. Applying with
   * force: true then goes ahead: the restart requeues running jobs and keeps queued ones.
   */
  canForceUpdate: boolean;
  canRestart: boolean;
  /** True when a launcher started Studio and can start it again after it exits. */
  managedRestart: boolean;
  /**
   * True when queued or running jobs are the only reason canRestart is false. Restarting with
   * force: true then goes ahead, as canForceUpdate does for updates.
   */
  canForceRestart: boolean;
  /** Queued and running jobs, which a restart interrupts and then resumes. */
  activeJobs: number;
  blocker: string | null;
  /** The code of `blocker`, when the client has a text for it in the UI language. */
  blockerText?: ServerText | null;
  error: string | null;
  errorText?: ServerText | null;
}
