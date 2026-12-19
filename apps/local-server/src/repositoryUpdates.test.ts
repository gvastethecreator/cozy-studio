import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { createRepositoryUpdates } from './repositoryUpdates';
import { createReleaseUpdates, removeAppCopy } from './releaseUpdates';
import { createReleaseShowcases } from './releaseShowcase';
import type { RepositoryUpdateChannel } from '../../../packages/shared/src/repositoryUpdates';
import { createRepositoryUpdateRoutes } from './repositoryUpdateRoutes';
import { createLocalApiSecurityMiddleware } from './localApiSecurity';

// Each check or apply spawns several Git processes. On a loaded Windows machine one spawn can
// take a second, so Git-backed waits use the same limit as one Git call.
const GIT_TIMEOUT = 30_000;

const roots: string[] = [];
const activeUpdates: ReturnType<typeof createRepositoryUpdates>[] = [];
const finishPendingRequests: (() => void)[] = [];
afterEach(async () => {
  const testUpdates = activeUpdates.splice(0);
  const testRoots = roots.splice(0);
  for (const finish of finishPendingRequests.splice(0)) finish();
  // A timed-out assertion must not remove a checkout while Git still uses it.
  await vi.waitFor(
    () => {
      for (const updates of testUpdates)
        expect(['checking', 'updating']).not.toContain(updates.status().phase);
    },
    { timeout: GIT_TIMEOUT },
  );
  for (const root of testRoots) rmSync(root, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Studio Test',
      '-c',
      'user.email=studio@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'tag.gpgSign=false',
      '-c',
      'core.hooksPath=',
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      timeout: GIT_TIMEOUT,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  ).trim();

// Build the remote and its clone once; each test gets its own copy.
let template: string;
beforeAll(() => {
  template = mkdtempSync(join(tmpdir(), 'studio-update-template-'));
  const remote = join(template, 'remote');
  mkdirSync(remote);
  git(remote, 'init', '-b', 'main');
  // Repository maintenance is unrelated to the update behavior exercised by these fixtures.
  git(remote, 'config', '--local', 'maintenance.auto', 'false');
  writeFileSync(join(remote, 'app.txt'), 'v1');
  writeFileSync(join(remote, 'package.json'), JSON.stringify({ version: '0.1.0' }));
  git(remote, 'add', '.');
  git(remote, 'commit', '-m', 'initial');
  git(template, 'clone', remote, join(template, 'studio'));
  git(join(template, 'studio'), 'config', '--local', 'maintenance.auto', 'false');
  // A relative origin makes every copy fetch from its own remote.
  git(join(template, 'studio'), 'remote', 'set-url', 'origin', '../remote');
}, GIT_TIMEOUT);
afterAll(() => rmSync(template, { recursive: true, force: true }));

// Read a branch tip from its loose ref instead of spawning `git rev-parse`.
const headOf = (repo: string) =>
  readFileSync(join(repo, '.git', 'refs', 'heads', 'main'), 'utf8').trim();

function fixture(options: Partial<Parameters<typeof createRepositoryUpdates>[0]> = {}) {
  const base = mkdtempSync(join(tmpdir(), 'studio-update-'));
  roots.push(base);
  cpSync(template, base, { recursive: true });
  const remote = join(base, 'remote');
  const root = join(base, 'studio');
  function advance(contents = 'v2') {
    writeFileSync(join(remote, 'app.txt'), contents);
    git(remote, 'commit', '-am', 'update');
    return headOf(remote);
  }
  const install = vi.fn(async () => {});
  const restart = vi.fn();
  let work = { operations: 0, jobs: 0 };
  const updates = createRepositoryUpdates({
    root,
    install,
    restart,
    activeWork: () => work,
    ...options,
  });
  activeUpdates.push(updates);
  return {
    root,
    remote,
    git,
    advance,
    install,
    restart,
    updates,
    setWork: (value: Partial<typeof work>) => {
      work = { operations: 0, jobs: 0, ...value };
    },
  };
}

describe('repository updates', { timeout: GIT_TIMEOUT }, () => {
  let f: ReturnType<typeof fixture>;
  beforeEach(() => {
    f = fixture();
  });
  describe('with a checked update', () => {
    let target: string;
    let checked: Awaited<ReturnType<typeof f.updates.check>>;
    beforeEach(async () => {
      target = f.advance();
      checked = await f.updates.check();
    }, GIT_TIMEOUT);

    it('checks origin/main without changing HEAD, then fast-forwards, installs and restarts once', async () => {
      expect(checked).toMatchObject({
        behind: 1,
        commits: [{ commit: target, title: 'update' }],
        latestCommit: target,
        canUpdate: true,
      });
      expect(readFileSync(join(f.root, 'app.txt'), 'utf8')).toBe('v1');
      expect(f.updates.apply(target).phase).toBe('updating');
      expect(() => f.updates.apply(target)).toThrow('already running');
      await vi.waitFor(() => expect(f.restart).toHaveBeenCalledTimes(1), { timeout: GIT_TIMEOUT });
      expect(headOf(f.root)).toBe(target);
      expect(f.install).toHaveBeenCalledTimes(1);
    });

    it('rechecks active work when applying', async () => {
      f.setWork({ operations: 1 });
      expect(await f.updates.check()).toMatchObject({
        canUpdate: false,
        canForceUpdate: false,
        blocker: expect.stringContaining('active jobs'),
      });
      expect(() => f.updates.apply(target, true)).toThrow('active jobs');
      expect(() => f.updates.restart()).toThrow('unavailable');
      f.setWork({});
      expect(f.updates.status()).toMatchObject({ canUpdate: true, blocker: null });
    });

    it('updates with jobs in progress only when forced', async () => {
      f.setWork({ jobs: 3 });
      expect(f.updates.status()).toMatchObject({ canUpdate: false, canForceUpdate: true });
      expect(() => f.updates.apply(target)).toThrow('active jobs');
      expect(f.updates.status()).toMatchObject({
        canRestart: false,
        canForceRestart: true,
        activeJobs: 3,
      });
      expect(() => f.updates.restart()).toThrow('unavailable');
      const app = new Hono();
      app.route('/api/updates', createRepositoryUpdateRoutes(f.updates));
      const apply = await app.request('/api/updates/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commit: target, force: true }),
      });
      expect(apply.status).toBe(202);
      await vi.waitFor(() => expect(f.restart).toHaveBeenCalledTimes(1), { timeout: GIT_TIMEOUT });
      expect(headOf(f.root)).toBe(target);
    });

    it('rechecks local changes when applying', async () => {
      writeFileSync(join(f.root, 'app.txt'), 'my changes');
      f.updates.apply(target);
      await vi.waitFor(() => expect(f.updates.status().phase).toBe('error'), {
        timeout: GIT_TIMEOUT,
      });
      expect(f.updates.status().error).toContain('local changes');
      expect(readFileSync(join(f.root, 'app.txt'), 'utf8')).toBe('my changes');
      expect(f.install).not.toHaveBeenCalled();
      expect(f.restart).not.toHaveBeenCalled();
    });

    it('keeps the server alive and permits retry if dependency installation fails after the merge', async () => {
      f.install.mockRejectedValueOnce(new Error('install failed'));
      f.updates.apply(target);
      await vi.waitFor(
        () =>
          expect(f.updates.status()).toMatchObject({
            phase: 'error',
            canUpdate: true,
            canRestart: false,
          }),
        { timeout: GIT_TIMEOUT },
      );
      expect(f.restart).not.toHaveBeenCalled();
      expect(f.updates.blocksMutations()).toBe(true);
      expect(await f.updates.check()).toMatchObject({
        phase: 'error',
        error: 'install failed',
        canUpdate: true,
      });
      // Installation retries use the applied commit, even when Git goes offline.
      f.git(f.root, 'remote', 'set-url', 'origin', join(f.root, 'missing-remote'));
      f.updates.apply(target);
      await vi.waitFor(() => expect(f.restart).toHaveBeenCalledTimes(1), { timeout: GIT_TIMEOUT });
      expect(f.install).toHaveBeenCalledTimes(2);
    });

    it('rejects stale targets', async () => {
      const old = headOf(f.root);
      const accepted = target;
      target = f.advance('v3');
      f.updates.apply(accepted);
      await vi.waitFor(() => expect(f.updates.status().error).toContain('New commits arrived'), {
        timeout: GIT_TIMEOUT,
      });
      expect(headOf(f.root)).toBe(old);
      expect(f.updates.status().latestCommit).toBe(target);
    });

    it('reports remote failures without exposing Git credentials', async () => {
      f.git(f.root, 'remote', 'set-url', 'origin', join(f.root, 'secret-token-missing-remote'));
      const status = await f.updates.check();
      expect(status).toMatchObject({ phase: 'error', canUpdate: false, latestCommit: null });
      expect(status.error).not.toContain('secret-token');
    });
  });

  it.each(['untracked', 'Local commits', 'Switch to main'])(
    'blocks updates for %s without changing local files',
    async (blocker) => {
      f.advance();
      writeFileSync(join(f.root, 'notes.txt'), 'unique');
      if (blocker !== 'untracked') {
        f.git(f.root, 'add', '.');
        f.git(f.root, 'commit', '-m', 'local');
      }
      if (blocker === 'Switch to main') f.git(f.root, 'checkout', '-b', 'feature');
      expect(await f.updates.check()).toMatchObject({
        canUpdate: false,
        blocker: expect.stringContaining(blocker),
      });
      expect(readFileSync(join(f.root, 'notes.txt'), 'utf8')).toBe('unique');
    },
  );

  it('reports up to date without a blocker when only local commits differ', async () => {
    writeFileSync(join(f.root, 'notes.txt'), 'unique');
    f.git(f.root, 'add', '.');
    f.git(f.root, 'commit', '-m', 'local');
    expect(await f.updates.check()).toMatchObject({ behind: 0, canUpdate: false, blocker: null });
  });

  it('requires a managed launcher and protects mutation routes from foreign origins and simple form posts', async () => {
    f.advance();
    const unmanaged = createRepositoryUpdates({
      root: f.root,
      activeWork: () => ({ operations: 0, jobs: 0 }),
      install: f.install,
    });
    activeUpdates.push(unmanaged);
    expect(await unmanaged.check()).toMatchObject({
      canUpdate: false,
      canRestart: false,
      blocker: expect.stringContaining('bun run dev'),
    });
    const stop = vi.fn();
    const app = new Hono();
    app.use('*', createLocalApiSecurityMiddleware());
    app.route('/api/updates', createRepositoryUpdateRoutes(unmanaged, stop));
    expect((await app.request('/api/updates/stop', { method: 'POST', body: '' })).status).toBe(415);
    const stopped = await app.request('/api/updates/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(stopped.status).toBe(202);
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    expect(
      (
        await app.request('/api/updates/restart', {
          method: 'POST',
          headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
          body: '{}',
        })
      ).status,
    ).toBe(403);
    expect((await app.request('/api/updates/restart', { method: 'POST', body: '' })).status).toBe(
      415,
    );
    expect(
      (
        await app.request('/api/updates/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"commit":"--evil"}',
        })
      ).status,
    ).toBe(400);
  });
});

describe('release channel in a Git checkout', { timeout: GIT_TIMEOUT }, () => {
  it('fetches an annotated published tag and stops before later main commits', async () => {
    const readRelease = vi.fn(async () => ({ version: '0.1.1', tag: 'v0.1.1', assets: [] }));
    const f = fixture({ getChannel: () => 'releases', readRelease });
    writeFileSync(join(f.remote, 'package.json'), JSON.stringify({ version: '0.1.1' }));
    const releaseCommit = f.advance();
    f.git(f.remote, 'tag', '-a', 'v0.1.1', '-m', 'Release');
    f.advance('unreleased');
    expect(await f.updates.check()).toMatchObject({
      source: 'git',
      channel: 'releases',
      latestVersion: '0.1.1',
      latestCommit: releaseCommit,
      canUpdate: true,
    });
    f.updates.apply(releaseCommit);
    await vi.waitFor(() => expect(f.restart).toHaveBeenCalledTimes(1), { timeout: GIT_TIMEOUT });
    expect(headOf(f.root)).toBe(releaseCommit);
    expect(readFileSync(join(f.root, 'app.txt'), 'utf8')).toBe('v2');
    expect(f.updates.status().currentVersion).toBe('0.1.1');
    f.git(f.remote, 'tag', 'v0.1.2');
    readRelease.mockResolvedValue({ version: '0.1.2', tag: 'v0.1.2', assets: [] });
    const restarted = createRepositoryUpdates({
      root: f.root,
      restart: f.restart,
      install: f.install,
      activeWork: () => ({ operations: 0, jobs: 0 }),
      getChannel: () => 'releases',
      readRelease,
    });
    activeUpdates.push(restarted);
    expect(await restarted.check()).toMatchObject({
      currentVersion: '0.1.1',
      followsBetas: false,
      latestVersion: '0.1.2',
      canUpdate: true,
    });
  });

  it('invalidates a checked commit when the saved channel changes and rejects a change during apply', async () => {
    let channel: RepositoryUpdateChannel = 'commits';
    const release = { version: '0.1.1', tag: 'v0.1.1', assets: [] };
    let finishCheck!: () => void;
    const checkedRelease = new Promise<typeof release>((resolve) => {
      finishCheck = () => resolve(release);
    });
    let finishApply!: () => void;
    const appliedRelease = new Promise<typeof release>((resolve) => {
      finishApply = () => resolve(release);
    });
    finishPendingRequests.push(() => {
      finishCheck();
      finishApply();
    });
    const readRelease = vi
      .fn(async () => release)
      .mockReturnValueOnce(checkedRelease)
      .mockReturnValueOnce(appliedRelease);
    const f = fixture({ getChannel: () => channel, readRelease });
    const target = f.advance();
    f.git(f.remote, 'tag', 'v0.1.1');
    await f.updates.check();
    channel = 'releases';
    expect(f.updates.status()).toMatchObject({
      channel: 'releases',
      checkedAt: null,
      latestCommit: null,
      canUpdate: false,
    });
    expect(() => f.updates.apply(target)).toThrow('Check for updates');
    const checked = f.updates.check();
    await vi.waitFor(() => expect(readRelease).toHaveBeenCalledTimes(1), { timeout: GIT_TIMEOUT });
    finishCheck();
    await checked;
    f.updates.apply(target);
    await vi.waitFor(() => expect(readRelease).toHaveBeenCalledTimes(2), { timeout: GIT_TIMEOUT });
    channel = 'commits';
    finishApply();
    await vi.waitFor(() => expect(f.updates.status().phase).toBe('error'), {
      timeout: GIT_TIMEOUT,
    });
    expect(f.updates.status()).toMatchObject({
      latestCommit: null,
      canUpdate: false,
      channel: 'commits',
    });
    expect(readFileSync(join(f.root, 'app.txt'), 'utf8')).toBe('v1');
    expect(f.install).not.toHaveBeenCalled();
  });

  it('keeps a merged commit that still needs its install when the channel changes', async () => {
    let channel: RepositoryUpdateChannel = 'commits';
    const readRelease = vi.fn(async () => ({ version: '0.1.1', tag: 'v0.1.1', assets: [] }));
    const f = fixture({ getChannel: () => channel, readRelease });
    f.install.mockRejectedValueOnce(new Error('install failed'));
    const target = f.advance();
    await f.updates.check();
    f.updates.apply(target);
    await vi.waitFor(() => expect(f.updates.status().phase).toBe('error'), {
      timeout: GIT_TIMEOUT,
    });
    channel = 'releases';
    expect(f.updates.status()).toMatchObject({
      channel: 'releases',
      latestCommit: target,
      canUpdate: true,
    });
    f.updates.apply(target);
    await vi.waitFor(() => expect(f.restart).toHaveBeenCalledTimes(1), { timeout: GIT_TIMEOUT });
  });
});

async function releaseFixture(edit?: (zip: JSZip) => void) {
  const root = mkdtempSync(join(tmpdir(), 'studio-release-'));
  roots.push(root);
  const appRoot = join(root, 'app');
  const libraryDir = join(root, 'Cozy Studio Library');
  mkdirSync(appRoot);
  mkdirSync(libraryDir);
  writeFileSync(
    join(appRoot, 'portable.json'),
    JSON.stringify({ version: '0.1.1', target: 'windows-x64' }),
  );
  writeFileSync(join(libraryDir, 'unique.txt'), 'preserved');
  const zip = new JSZip();
  zip.file(
    'Cozy Studio/app/portable.json',
    JSON.stringify({ version: '0.1.2', target: 'windows-x64' }),
  );
  zip.file('Cozy Studio/app/app.txt', 'new app');
  zip.file('Cozy Studio/Cozy Studio.bat', 'must not replace launcher');
  edit?.(zip);
  const bytes = await zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
  const digest = createHash('sha256').update(bytes).digest('hex');
  const release = {
    tag_name: 'v0.1.2',
    body: '## Fixes\n- Newest',
    html_url: 'https://github.com/example/studio/releases/tag/v0.1.2',
    draft: false,
    prerelease: false,
    assets: [
      {
        name: 'Cozy-Studio-windows-x64.zip',
        browser_download_url: 'https://release.invalid/studio.zip',
        digest: `sha256:${digest}`,
        size: bytes.length,
      },
    ],
  };
  const listed = [
    { tag_name: 'v0.1.2', body: 'dup', draft: false, prerelease: false },
    { tag_name: 'v0.1.1', body: 'installed', draft: false, prerelease: false },
    { ...release, tag_name: 'v0.1.2-rc', prerelease: true },
    { ...release, tag_name: 'v0.1.3-rc', prerelease: true },
  ];
  const fetchImpl = vi.fn(async (url: string) =>
    url.endsWith('/releases/latest')
      ? Response.json(release)
      : url.includes('/releases?')
        ? Response.json(listed)
        : new Response(new Uint8Array(bytes)),
  );
  const restart = vi.fn();
  let jobs = 0;
  const protectedRoots = [libraryDir];
  const updates = createReleaseUpdates({
    appRoot,
    getProtectedRoots: () => protectedRoots,
    restart,
    activeWork: () => ({ operations: 0, jobs }),
    fetchImpl,
  });
  activeUpdates.push(updates);
  return {
    root,
    appRoot,
    libraryDir,
    protectedRoots,
    listed,
    release,
    digest,
    updates,
    restart,
    fetchImpl,
    setJobs: (value: number) => {
      jobs = value;
    },
  };
}

describe('portable release updates', () => {
  it('requires an upgrade, stages only app files, keeps the data folder and restarts once', async () => {
    const f = await releaseFixture();
    f.release.tag_name = 'v0.1.1';
    expect(await f.updates.check()).toMatchObject({ behind: 0, canUpdate: false });
    f.release.tag_name = 'v0.1.2';
    expect(await f.updates.check()).toMatchObject({
      source: 'release',
      channel: 'releases',
      currentVersion: '0.1.1',
      followsBetas: false,
      latestVersion: '0.1.2',
      latestCommit: f.digest,
      canUpdate: true,
      releaseNotes: [{ version: '0.1.2', body: '## Fixes\n- Newest' }],
    });
    f.setJobs(2);
    expect(() => f.updates.apply(f.digest)).toThrow('active jobs');
    f.setJobs(0);
    const app = new Hono();
    app.route('/api/updates', createRepositoryUpdateRoutes(f.updates));
    expect(
      (
        await app.request('/api/updates/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ commit: f.digest }),
        })
      ).status,
    ).toBe(202);
    expect(f.updates.blocksMutations()).toBe(true);
    expect(() => f.updates.apply(f.digest)).toThrow('already running');
    await vi.waitFor(() => expect(f.restart).toHaveBeenCalledTimes(1), { timeout: 5000 });
    expect(
      JSON.parse(readFileSync(join(f.root, 'app.next', 'portable.json'), 'utf8')).version,
    ).toBe('0.1.2');
    expect(readFileSync(join(f.root, 'app.next', 'app.txt'), 'utf8')).toBe('new app');
    expect(existsSync(join(f.root, 'Cozy Studio.bat'))).toBe(false);
    expect(readFileSync(join(f.libraryDir, 'unique.txt'), 'utf8')).toBe('preserved');
    const staged = join(f.root, 'app.next');
    const marker = join(staged, '.update-pending');
    writeFileSync(marker, '');
    const boot = createReleaseUpdates({
      appRoot: staged,
      getProtectedRoots: () => [f.libraryDir],
      activeWork: () => ({ operations: 0, jobs: 0 }),
    });
    rmSync(marker);
    expect(boot.status()).toMatchObject({ currentVersion: '0.1.2', installedOnStartup: true });
    expect(f.updates.status().installedOnStartup).toBe(false);
  });

  it('follows newer prereleases in version order until a stable release takes over', async () => {
    const f = await releaseFixture();
    writeFileSync(
      join(f.appRoot, 'portable.json'),
      JSON.stringify({ version: '0.1.2-beta.2', target: 'windows-x64' }),
    );
    const beta = createReleaseUpdates({
      appRoot: f.appRoot,
      getProtectedRoots: () => [f.libraryDir],
      restart: vi.fn(),
      activeWork: () => ({ operations: 0, jobs: 0 }),
      fetchImpl: f.fetchImpl,
    });
    const prerelease = (tag_name: string) => ({ ...f.release, tag_name, prerelease: true });
    f.listed.splice(0, f.listed.length, prerelease('v0.1.2-beta.1'), prerelease('v0.1.2-beta.2'), {
      ...prerelease('v0.1.3-beta.1'),
      draft: true,
    });
    expect(await beta.check()).toMatchObject({
      phase: 'idle',
      followsBetas: true,
      currentVersion: '0.1.2-beta.2',
      latestVersion: null,
      canUpdate: false,
    });
    f.listed.push(prerelease('v0.1.2-beta.3'), prerelease('v0.1.2-beta.10'));
    expect(await beta.check()).toMatchObject({
      latestVersion: '0.1.2-beta.10',
      canUpdate: true,
      releaseNotes: [{ version: '0.1.2-beta.10' }, { version: '0.1.2-beta.3' }],
    });
    f.listed.push(f.release);
    expect(await beta.check()).toMatchObject({
      latestVersion: '0.1.2',
      canUpdate: true,
      releaseNotes: [
        { version: '0.1.2' },
        { version: '0.1.2-beta.10' },
        { version: '0.1.2-beta.3' },
      ],
    });
    f.listed.push(prerelease('v0.1.3-beta.1'));
    beta.apply(f.digest);
    await vi.waitFor(() =>
      expect(beta.status()).toMatchObject({
        phase: 'error',
        latestVersion: '0.1.3-beta.1',
        canUpdate: false,
      }),
    );
    expect(f.fetchImpl.mock.calls.every(([url]) => url.includes('/releases?'))).toBe(true);
  });

  it('requires the asset digest, detects mismatches and rejects releases changed after checking', async () => {
    const f = await releaseFixture();
    f.release.assets[0].digest = '';
    expect(await f.updates.check()).toMatchObject({
      phase: 'error',
      canUpdate: false,
      latestCommit: null,
    });
    f.release.assets[0].digest = `sha256:${'0'.repeat(64)}`;
    await f.updates.check();
    f.updates.apply('0'.repeat(64));
    await vi.waitFor(() => expect(f.updates.status().error).toContain('SHA-256'));
    expect(existsSync(join(f.root, 'app.next.tmp'))).toBe(false);
    f.release.assets[0].digest = `sha256:${f.digest}`;
    await f.updates.check();
    f.fetchImpl.mockImplementationOnce(async () => Response.json(f.release));
    f.fetchImpl.mockImplementationOnce(
      async () =>
        new Response('oversized', { headers: { 'Content-Length': String(513 * 1024 * 1024) } }),
    );
    f.updates.apply(f.digest);
    await vi.waitFor(() => expect(f.updates.status().error).toContain('download size limit'));
    expect(existsSync(join(f.root, 'app.next.tmp'))).toBe(false);
    await f.updates.check();
    f.release.tag_name = 'v0.1.3';
    f.updates.apply(f.digest);
    await vi.waitFor(() => expect(f.updates.status().error).toContain('new release'));
    expect(f.restart).not.toHaveBeenCalled();
  });

  it('refuses to stop during an update and drops old notes when the re-check fails', async () => {
    const f = await releaseFixture();
    expect(await f.updates.check()).toMatchObject({ releaseNotes: [expect.anything()] });
    const gate = Promise.withResolvers<Response>();
    f.fetchImpl.mockImplementationOnce(() => gate.promise);
    f.updates.apply(f.digest);
    const stop = vi.fn();
    const app = new Hono();
    app.route('/api/updates', createRepositoryUpdateRoutes(f.updates, stop));
    const refused = await app.request('/api/updates/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(refused.status).toBe(409);
    expect(stop).not.toHaveBeenCalled();
    gate.reject(new Error('offline'));
    await vi.waitFor(() => expect(f.updates.status().phase).toBe('error'));
    const failed = f.updates.status();
    expect(failed.errorText).toEqual({ code: 'update.offline' });
    expect(failed.releaseNotes).toBeUndefined();
    expect(failed.showcase).toBeUndefined();
    // Restarting is a new state: the old error does not travel with it.
    expect(f.updates.restart()).toMatchObject({ phase: 'restarting', error: null });
  });

  it.each(['unsafe path', 'symlink', 'wrong target', 'wrong version'])(
    'rejects %s in a downloaded archive',
    async (problem) => {
      const f = await releaseFixture((zip) => {
        if (problem === 'unsafe path') zip.file('Cozy Studio/app/../escape.txt', 'unsafe');
        if (problem === 'symlink')
          zip.file('Cozy Studio/app/link', '../../data', { unixPermissions: 0o120777 });
        if (problem.startsWith('wrong'))
          zip.file(
            'Cozy Studio/app/portable.json',
            JSON.stringify({
              version: problem === 'wrong version' ? '0.1.3' : '0.1.2',
              target: problem === 'wrong target' ? 'linux-x64' : 'windows-x64',
            }),
          );
      });
      await f.updates.check();
      f.updates.apply(f.digest);
      await vi.waitFor(() => expect(f.updates.status().phase).toBe('error'));
      expect(existsSync(join(f.root, 'app.next'))).toBe(false);
      expect(existsSync(join(f.root, 'escape.txt'))).toBe(false);
      expect(f.restart).not.toHaveBeenCalled();
    },
  );

  it('blocks registered storage inside the app, including junction aliases and output folders registered after check', async () => {
    const f = await releaseFixture();
    const inner = join(f.appRoot, 'data');
    mkdirSync(inner);
    const alias = join(f.root, 'alias');
    symlinkSync(inner, alias, 'junction');
    for (const libraryDir of [inner, alias]) {
      const updates = createReleaseUpdates({
        appRoot: f.appRoot,
        getProtectedRoots: () => [libraryDir],
        restart: f.restart,
        activeWork: () => ({ operations: 0, jobs: 0 }),
        fetchImpl: f.fetchImpl,
      });
      expect(await updates.check()).toMatchObject({
        canUpdate: false,
        blocker: expect.stringContaining('outside the app folder'),
      });
      expect(() => updates.apply(f.digest)).toThrow('outside the app folder');
    }
    expect(await f.updates.check()).toMatchObject({ canUpdate: true });
    const output = join(f.appRoot, 'my-images');
    mkdirSync(output);
    writeFileSync(join(output, 'original.png'), 'original');
    f.protectedRoots.push(output);
    expect(() => f.updates.apply(f.digest)).toThrow('outside the app folder');
    expect(readFileSync(join(output, 'original.png'), 'utf8')).toBe('original');
  });

  it('cleans only proven app copies and preserves physical SQLite state, legacy state and symlinks', async () => {
    const f = await releaseFixture();
    const copy = join(f.root, 'app.previous');
    for (const statePath of [
      '.studio/studio.sqlite',
      '.studio/studio.sqlite-wal',
      '.studio/studio.sqlite-shm',
      'library.sqlite',
      'library.sqlite-wal',
      'library.sqlite-shm',
      '.studio/other.json',
    ]) {
      mkdirSync(join(copy, statePath, '..'), { recursive: true });
      writeFileSync(
        join(copy, 'portable.json'),
        JSON.stringify({ version: '0.1.1', target: 'windows-x64' }),
      );
      writeFileSync(join(copy, statePath), 'unique state');
      expect(() => removeAppCopy(copy, f.appRoot, [f.libraryDir])).toThrow('Studio data');
      expect(readFileSync(join(copy, statePath), 'utf8')).toBe('unique state');
      rmSync(copy, { recursive: true });
    }
    mkdirSync(copy);
    writeFileSync(
      join(copy, 'portable.json'),
      JSON.stringify({ version: '0.1.1', target: 'windows-x64' }),
    );
    symlinkSync(f.libraryDir, join(copy, 'data'), 'junction');
    expect(() => removeAppCopy(copy, f.appRoot, [f.libraryDir])).toThrow('symbolic link');
    rmSync(join(copy, 'data'));
    expect(() => removeAppCopy(copy, f.appRoot, [copy])).toThrow('registered storage folder');
    const output = join(copy, 'my-images');
    mkdirSync(output);
    writeFileSync(join(output, 'original.png'), 'original');
    expect(() => removeAppCopy(copy, f.appRoot, [f.libraryDir, output])).toThrow(
      'registered storage folder',
    );
    expect(readFileSync(join(output, 'original.png'), 'utf8')).toBe('original');
    rmSync(output, { recursive: true });
    removeAppCopy(copy, f.appRoot, [f.libraryDir]);
    expect(existsSync(copy)).toBe(false);
    expect(readFileSync(join(f.libraryDir, 'unique.txt'), 'utf8')).toBe('preserved');
  });
});

describe('release scenes', () => {
  // One scene from the shared sample art. The file is built for the version it is published with.
  const art = readFileSync(
    new URL('../../../packages/shared/src/updateShowcase.fixtures/wildcards.svg', import.meta.url),
    'utf8',
  );
  const showcaseFile = (version: string) =>
    JSON.stringify({
      schema: 1,
      version,
      scenes: [
        {
          id: `scene-${version.replaceAll('.', '-').replace(/^/, 'v')}`,
          icon: 'dice',
          title: { en: 'A title' },
          text: { en: 'One sentence.' },
          alt: { en: 'Alternative text' },
          seconds: 8,
          svg: art,
        },
      ],
    });
  const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');

  /** A release server: `releases` newest first; each may carry a scenes file or a fault. */
  function scenesFixture(
    releases: { version: string; showcase?: (version: string) => Record<string, unknown> }[],
    options: { timeoutMs?: number } = {},
  ) {
    const root = mkdtempSync(join(tmpdir(), 'studio-scenes-'));
    roots.push(root);
    const appRoot = join(root, 'app');
    mkdirSync(appRoot);
    writeFileSync(
      join(appRoot, 'portable.json'),
      JSON.stringify({ version: '0.1.1', target: 'windows-x64' }),
    );
    const cacheDir = join(root, 'cache', 'update-showcase');
    const bodies = new Map<string, () => Response | Promise<Response>>();
    const asset = (version: string) => {
      const entry = releases.find((item) => item.version === version)!;
      const zip = `zip ${version}`;
      const assets: Record<string, unknown>[] = [
        {
          name: 'Cozy-Studio-windows-x64.zip',
          browser_download_url: `https://release.invalid/${version}/studio.zip`,
          digest: `sha256:${sha(zip)}`,
          size: zip.length,
        },
      ];
      const extra = entry.showcase?.(version);
      if (extra) assets.push(extra);
      return assets;
    };
    const asJson = (version: string) => ({
      tag_name: `v${version}`,
      body: `Notes ${version}`,
      draft: false,
      prerelease: false,
      assets: asset(version),
    });
    const fetchImpl = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.endsWith('/releases/latest')) return Response.json(asJson(releases[0]!.version));
      if (url.includes('/releases?'))
        return Response.json(releases.slice(1).map((r) => asJson(r.version)));
      const body = bodies.get(url);
      if (!body) return new Response('missing', { status: 404 });
      return body();
    });
    const log = vi.fn();
    const onShowcase = vi.fn();
    const showcases = createReleaseShowcases({
      cacheDir,
      fetchImpl,
      timeoutMs: options.timeoutMs ?? 2_000,
      log,
    });
    const updates = createReleaseUpdates({
      appRoot,
      getProtectedRoots: () => [],
      restart: vi.fn(),
      activeWork: () => ({ operations: 0, jobs: 0 }),
      fetchImpl,
      showcases,
      onShowcase,
    });
    return { root, cacheDir, bodies, fetchImpl, log, onShowcase, showcases, updates };
  }

  /** A showcase asset for `version` that serves `text`, declared with the digest of `declared`. */
  const served =
    (
      f: () => ReturnType<typeof scenesFixture>,
      text: (v: string) => string,
      over: Record<string, unknown> = {},
      declared?: (v: string) => string,
    ) =>
    (version: string) => {
      const url = `https://release.invalid/${version}/Cozy-Studio-Showcase.json`;
      const body = text(version);
      f().bodies.set(url, () => new Response(body));
      return {
        name: 'Cozy-Studio-Showcase.json',
        browser_download_url: url,
        digest: `sha256:${sha(declared ? declared(version) : body)}`,
        size: Buffer.byteLength(declared ? declared(version) : body),
        ...over,
      };
    };

  it.each([
    ['a good file', 'ok', (f: () => ReturnType<typeof scenesFixture>) => served(f, showcaseFile)],
    ['a missing asset', null, () => () => undefined],
    [
      'a missing digest',
      'SHA-256 digest',
      (f: () => ReturnType<typeof scenesFixture>) => served(f, showcaseFile, { digest: null }),
    ],
    [
      'altered content',
      'does not match its SHA-256',
      (f: () => ReturnType<typeof scenesFixture>) =>
        served(f, (v) => showcaseFile(v).replace('A title', 'A tilte'), {}, showcaseFile),
    ],
    [
      'a declared size over the limit',
      'over the limit',
      (f: () => ReturnType<typeof scenesFixture>) => served(f, showcaseFile, { size: 300 * 1024 }),
    ],
    [
      'a real size over the limit',
      'larger than the limit',
      (f: () => ReturnType<typeof scenesFixture>) =>
        served(f, () => 'x'.repeat(300 * 1024), { size: 100 }),
    ],
    [
      'an invalid file',
      'scenes',
      (f: () => ReturnType<typeof scenesFixture>) =>
        served(f, () => JSON.stringify({ schema: 1, version: '0.1.2', scenes: 'no' })),
    ],
    [
      'the wrong version',
      'is for 0.1.9',
      (f: () => ReturnType<typeof scenesFixture>) => served(f, () => showcaseFile('0.1.9')),
    ],
    [
      'a plain HTTP address',
      'HTTPS',
      (f: () => ReturnType<typeof scenesFixture>) =>
        served(f, showcaseFile, {
          browser_download_url: 'http://release.invalid/Cozy-Studio-Showcase.json',
        }),
    ],
  ])('shows scenes for %s only when the file is fit', async (_name, expected, make) => {
    let f!: ReturnType<typeof scenesFixture>;
    f = scenesFixture([
      {
        version: '0.1.2',
        showcase: (v) => (make(() => f) as (v: string) => Record<string, unknown>)(v),
      },
    ]);
    const status = await f.updates.check();
    expect(status).toMatchObject({
      phase: 'idle',
      canUpdate: true,
      releaseNotes: [{ version: '0.1.2' }],
    });
    if (expected === 'ok') {
      await vi.waitFor(() =>
        expect(f.updates.status().showcase).toEqual([
          { version: '0.1.2', digest: expect.stringMatching(/^[a-f0-9]{64}$/) },
        ]),
      );
      const [ref] = f.updates.status().showcase!;
      expect(existsSync(join(f.cacheDir, `${ref!.digest}.json`))).toBe(true);
      // The page is told, and each entry carries the digest that the status lists.
      expect(f.onShowcase).toHaveBeenCalledTimes(1);
      expect(f.updates.showcase()).toMatchObject([{ version: '0.1.2', digest: ref!.digest }]);
      expect(f.log).not.toHaveBeenCalled();
    } else if (expected) {
      await vi.waitFor(() => expect(f.log).toHaveBeenCalledWith(expect.stringContaining(expected)));
      expect(f.log).toHaveBeenCalledTimes(1);
      expect(f.updates.status().showcase).toBeUndefined();
      expect(readdirSyncSafe(f.cacheDir)).toEqual([]);
    } else {
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(f.log).not.toHaveBeenCalled();
      expect(f.updates.status().showcase).toBeUndefined();
    }
  });

  it('gives up on a slow server and on a redirect to another host', async () => {
    let f!: ReturnType<typeof scenesFixture>;
    f = scenesFixture(
      [
        {
          version: '0.1.2',
          showcase: (v) =>
            served(() => f, showcaseFile, {
              browser_download_url: `https://release.invalid/${v}/slow.json`,
            })(v),
        },
      ],
      { timeoutMs: 80 },
    );
    f.fetchImpl.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/releases/latest'))
        return Response.json({
          tag_name: 'v0.1.2',
          body: '',
          draft: false,
          prerelease: false,
          assets: [
            {
              name: 'Cozy-Studio-windows-x64.zip',
              browser_download_url: 'https://release.invalid/z.zip',
              digest: `sha256:${sha('z')}`,
              size: 1,
            },
            {
              name: 'Cozy-Studio-Showcase.json',
              browser_download_url: 'https://release.invalid/0.1.2/slow.json',
              digest: `sha256:${sha('x')}`,
              size: 1,
            },
          ],
        });
      if (url.includes('/releases?')) return Response.json([]);
      // Never answers, but stops when the signal aborts.
      return new Promise<Response>((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    });
    await f.updates.check();
    await vi.waitFor(() => expect(f.log).toHaveBeenCalledWith(expect.stringContaining('aborted')));
    expect(f.updates.status().showcase).toBeUndefined();

    // A redirect to another host ends the download; one to GitHub's storage is followed.
    for (const [target, followed] of [
      ['https://evil.invalid/x', false],
      ['https://objects.githubusercontent.com/x', true],
    ] as const) {
      const g = scenesFixture([
        {
          version: '0.1.2',
          showcase: (v) => ({
            name: 'Cozy-Studio-Showcase.json',
            browser_download_url: `https://release.invalid/${v}/r.json`,
            digest: `sha256:${sha(showcaseFile(v))}`,
            size: showcaseFile(v).length,
          }),
        },
      ]);
      g.bodies.set(
        'https://release.invalid/0.1.2/r.json',
        () => new Response(null, { status: 302, headers: { location: target } }),
      );
      g.bodies.set(target, () => new Response(showcaseFile('0.1.2')));
      await g.updates.check();
      if (followed) await vi.waitFor(() => expect(g.updates.status().showcase).toHaveLength(1));
      else {
        await vi.waitFor(() =>
          expect(g.log).toHaveBeenCalledWith(expect.stringContaining('redirect to evil.invalid')),
        );
        expect(g.fetchImpl).not.toHaveBeenCalledWith(target, expect.anything());
      }
    }
  });

  it('shows prerelease scenes only to earlier prereleases', async () => {
    const f = scenesFixture([]);
    const version = '0.1.2-beta.10';
    const sources = [{ version, assets: [served(() => f, showcaseFile)(version)] }];
    expect(await f.showcases.refresh(sources, '0.1.1')).toEqual([]);
    expect(await f.showcases.refresh(sources, '0.1.2-beta.3')).toMatchObject([{ version }]);
    expect(f.showcases.content()[0]?.version).toBe(version);
  });

  it('reads at most the three newest showcases, reuses the cache and cleans old files', async () => {
    let f!: ReturnType<typeof scenesFixture>;
    const make = (v: string) => served(() => f, showcaseFile)(v);
    f = scenesFixture(
      ['0.1.6', '0.1.5', '0.1.4', '0.1.3', '0.1.2'].map((version) => ({ version, showcase: make })),
    );
    // Files that this feature owns and files that it does not.
    mkdirSync(f.cacheDir, { recursive: true });
    const installed = showcaseFile('0.1.1');
    writeFileSync(join(f.cacheDir, `${sha(installed)}.json`), installed);
    writeFileSync(join(f.cacheDir, `${'a'.repeat(64)}.json`), 'damaged');
    writeFileSync(join(f.cacheDir, 'keep-me.txt'), 'not ours');
    writeFileSync(join(f.cacheDir, 'keep-me.tmp'), 'not ours either');
    writeFileSync(join(f.cacheDir, `${'b'.repeat(64)}.json.123.tmp`), 'left by a crash');
    const status = await f.updates.check();
    expect(status.releaseNotes?.map((note) => note.version)).toEqual([
      '0.1.6',
      '0.1.5',
      '0.1.4',
      '0.1.3',
      '0.1.2',
    ]);
    await vi.waitFor(() =>
      expect(f.updates.status().showcase?.map((ref) => ref.version)).toEqual([
        '0.1.6',
        '0.1.5',
        '0.1.4',
      ]),
    );
    const downloads = f.fetchImpl.mock.calls.filter(([url]) =>
      url.endsWith('Cozy-Studio-Showcase.json'),
    );
    expect(downloads).toHaveLength(3);
    expect(readdirSyncSafe(f.cacheDir).sort()).toEqual(
      [
        ...f.updates.status().showcase!.map((ref) => `${ref.digest}.json`),
        'keep-me.tmp',
        'keep-me.txt',
      ].sort(),
    );
    expect(f.updates.showcase().map((item) => item.version)).toEqual(['0.1.6', '0.1.5', '0.1.4']);
    expect(f.updates.showcase().map((item) => item.digest)).toEqual(
      f.updates.status().showcase!.map((ref) => ref.digest),
    );

    // A second check with the file server gone: the cache answers, after its digest is checked again.
    // The fixture refills its bodies on every listing, so stop it first.
    f.bodies.set = () => f.bodies;
    f.bodies.clear();
    const [first] = f.updates.status().showcase!;
    writeFileSync(join(f.cacheDir, `${first!.digest}.json`), 'tampered');
    await f.updates.check();
    await vi.waitFor(() =>
      expect(f.updates.status().showcase?.map((ref) => ref.version)).toEqual(['0.1.5', '0.1.4']),
    );
    expect(f.log).toHaveBeenCalledWith(expect.stringContaining('scenes for 0.1.6 skipped'));
    expect(readFileSync(join(f.root, 'app', 'portable.json'), 'utf8')).toContain('0.1.1');
  });

  it('survives a logger that fails and a cache that cannot be written, and caches the real bytes', async () => {
    // A title with a byte that is not UTF-8: decoded text would no longer match its digest.
    const [head, tail] = showcaseFile('0.1.2').split('A title');
    const body = Buffer.concat([
      Buffer.from(`${head}A ti`),
      Buffer.from([0xff]),
      Buffer.from(tail!),
    ]);
    const asset = (digest: string) => ({
      name: 'Cozy-Studio-Showcase.json',
      browser_download_url: 'https://release.invalid/0.1.2/Cozy-Studio-Showcase.json',
      digest: `sha256:${digest}`,
      size: body.length,
    });
    const fetchImpl = async () => new Response(body);
    const root = mkdtempSync(join(tmpdir(), 'studio-scenes-'));
    roots.push(root);
    const sources = (digest: string) => [{ version: '0.1.2', assets: [asset(digest)] }];

    // The cache folder sits under a file, so it cannot be created: the scenes are still used.
    writeFileSync(join(root, 'blocked'), 'a file');
    const log = vi.fn();
    const blocked = createReleaseShowcases({
      cacheDir: join(root, 'blocked', 'c'),
      fetchImpl,
      log,
    });
    await expect(blocked.refresh(sources(sha(body)), '0.1.1')).resolves.toHaveLength(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('not cached'));

    // The original bytes are what the cache holds, so a second read still matches the digest.
    const cacheDir = join(root, 'cache');
    const cached = createReleaseShowcases({ cacheDir, fetchImpl });
    await cached.refresh(sources(sha(body)), '0.1.1');
    expect(readFileSync(join(cacheDir, `${sha(body)}.json`)).equals(body)).toBe(true);
    const offline = vi.fn(async () => new Response('gone', { status: 500 }));
    const again = createReleaseShowcases({ cacheDir, fetchImpl: offline });
    await expect(again.refresh(sources(sha(body)), '0.1.1')).resolves.toHaveLength(1);
    expect(offline).not.toHaveBeenCalled();

    // A logger that throws never turns a bad file into a rejection.
    const broken = createReleaseShowcases({
      cacheDir: join(root, 'other'),
      fetchImpl,
      log: () => {
        throw new Error('disk full');
      },
    });
    await expect(broken.refresh(sources('0'.repeat(64)), '0.1.1')).resolves.toEqual([]);
  });
});

function readdirSyncSafe(dir: string) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}
