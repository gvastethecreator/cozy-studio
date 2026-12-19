import type { ServerText } from './serverMessages';
export const STUDIO_RESTART_EXIT_CODE = 75;
export type RepositoryUpdateChannel = 'commits' | 'releases';

/** Studio versions have three numeric parts and an optional prerelease suffix. */
export function isStudioVersion(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?$/.test(value) &&
    !/[-.]0\d+(?:\.|$)/.test(value) &&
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
  const core = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  if (core || !aPre || !bPre) return core || Number(!aPre) - Number(!bPre);
  const leftIds = aPre.split('.');
  const rightIds = bPre.split('.');
  for (let i = 0; i < Math.min(leftIds.length, rightIds.length); i++) {
    const x = leftIds[i];
    const y = rightIds[i];
    if (x === y) continue;
    const numeric = /^\d+$/.test(x);
    if (numeric !== /^\d+$/.test(y)) return numeric ? -1 : 1;
    // Numeric identifiers have no leading zeroes and may exceed Number.MAX_SAFE_INTEGER.
    if (numeric && x.length !== y.length) return x.length - y.length;
    return x < y ? -1 : 1;
  }
  return leftIds.length - rightIds.length;
}

export function followsBetas(version: string | null | undefined) {
  return isStudioVersion(version) && version.includes('-');
}

export function isNewerStudioRelease(version: unknown, installed: string): version is string {
  return (
    isStudioVersion(version) &&
    (followsBetas(installed) || isStableStudioVersion(version)) &&
    compareStudioVersions(version, installed) > 0
  );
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
  followsBetas?: boolean;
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
