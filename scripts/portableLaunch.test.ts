import { spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  ONBOARDING_BUN_INSTALL_URL,
  ONBOARDING_CODEX_INSTALL_URL,
  PORTABLE_STUDIO_LIBRARY_FOLDER_NAME,
} from '../packages/shared/src';
import {
  missingBunMessage,
  missingCodexCliMessage,
  parseListeningUrl,
  PORTABLE_LOGIN_DISCLAIMER,
  portableServerArgv,
  portableStudioUrl,
  resolvePortableLibraryDir,
} from './portableLaunch';
import { answeringServer, claimLibrary, publishPortablePort } from './portableLinux';
import { runPortableStart } from './portable-start';
import JSZip from 'jszip';
import { assertPortableZipInstallable, buildPortable } from './build-portable';

const repoRoot = path.resolve(import.meta.dirname, '..');
const windowsLauncher = path.join(repoRoot, 'scripts', 'Cozy Studio.bat');
const macLauncher = path.join(repoRoot, 'scripts', 'Cozy Studio.command');
const linuxLauncher = path.join(repoRoot, 'scripts', 'Cozy Studio.sh');
const unixLauncher = path.join(repoRoot, 'scripts', 'portable-launch.sh');
const portableNote = path.join(repoRoot, 'PORTABLE.txt');

// The real Bun binary, resolved once per file: each Bun spawn is slow on a loaded Windows machine.
let bunExecutablePath: string | undefined;
function resolveBunExecutable() {
  if (bunExecutablePath === undefined) {
    const discovery = spawnSync('bun', ['--print', 'process.execPath'], { encoding: 'utf8' });
    expect(discovery.status).toBe(0);
    bunExecutablePath = discovery.stdout.trim();
  }
  return bunExecutablePath;
}

describe('portable launchers', () => {
  it('rejects an unsupported build target before downloading or creating an artifact', async () => {
    await expect(buildPortable('../foreign-target')).rejects.toThrow('Unknown portable target');
  });
  it('checks the finished download against the runtime list without disclosing matches', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'studio-zip-'));
    try {
      const zip = path.join(dir, 'release.zip');
      const file = 'Cozy Studio/app/dist/index.html';
      const expected = new Set([file]);
      const archive = new JSZip();
      async function check() {
        writeFileSync(
          zip,
          await archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
        );
        return assertPortableZipInstallable(zip, expected);
      }
      await expect(check()).rejects.toThrow('Missing portable file');
      archive.file(file, '<main></main>');
      await expect(check()).resolves.toContain('extracted');
      const extra = 'Cozy Studio/app/notes.md';
      archive.file(extra, 'draft');
      await expect(check()).rejects.toThrow('Unexpected file');
      archive.remove(extra);
      archive.file(file, '/home/example/work/file');
      await expect(check()).rejects.toThrow('Local path');
      archive.file(file, 'cozy-' + 'example-dev');
      await expect(check()).rejects.toThrow('Private repository');
      archive.file(file, 'sk-' + 'x'.repeat(35));
      await expect(check()).rejects.toThrow(new Error('Possible credential in ' + file));

      archive.file(file, '<main></main>');
      const pkg = '@img/sharp-libvips-darwin-x64';
      const base = 'Cozy Studio/app/node_modules/' + pkg;
      const library = base + '/lib/libvips-cpp.8.18.8.dylib';
      expected.add(base + '/package.json').add(library);
      archive.file(base + '/package.json', JSON.stringify({ name: pkg, version: '1.3.5' }));
      const upstream = '/Users/runner/work/sharp-libvips/sharp-libvips/target\0';
      archive.file(library, upstream);
      await expect(check()).rejects.toThrow(new Error('Local path in ' + library));
      archive.file(library, upstream + '/home/example/work/file');
      await expect(check()).rejects.toThrow(new Error('Local path in ' + library));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('uses Cozy Studio Library beside the unpack root when portable and env is unset', () => {
    expect(
      resolvePortableLibraryDir({
        studioLibraryDir: undefined,
        portable: true,
        unpackRoot: 'D:/unzipped/cozy-studio',
        homeDefault: 'C:/Users/a/Cozy Studio',
      }),
    ).toBe(path.join('D:/unzipped/cozy-studio', PORTABLE_STUDIO_LIBRARY_FOLDER_NAME));
    expect(
      resolvePortableLibraryDir({
        studioLibraryDir: 'E:/custom-library',
        portable: true,
        unpackRoot: 'D:/unzipped/cozy-studio',
        homeDefault: 'C:/Users/a/Cozy Studio',
      }),
    ).toBe('E:/custom-library');
    expect(
      resolvePortableLibraryDir({
        studioLibraryDir: undefined,
        portable: false,
        unpackRoot: 'D:/unzipped/cozy-studio',
        homeDefault: 'C:/Users/a/Cozy Studio',
      }),
    ).toBe('C:/Users/a/Cozy Studio');
  });

  it('starts local-server in production mode and opens the browser', async () => {
    let opened = '';
    const env: NodeJS.ProcessEnv = { STUDIO_PORTABLE: '1' };
    const showTrayIcon = vi.fn();
    const started = await runPortableStart({
      env,
      cwd: 'D:/unzipped/cozy-studio',
      distReady: () => true,
      waitMs: async () => undefined,
      forwardOutput: () => undefined,
      showTrayIcon,
      openBrowser: (url) => {
        opened = url;
      },
      spawnServer: (_argv, options) => {
        expect(_argv).toEqual(portableServerArgv());
        expect(options.env.STUDIO_LIBRARY_DIR).toBe(
          path.join('D:/unzipped/cozy-studio', PORTABLE_STUDIO_LIBRARY_FOLDER_NAME),
        );
        return {
          stdout: {
            on(_event: string, callback: (chunk: string) => void) {
              callback('Cozy Studio local-server listening on http://127.0.0.1:17');
              callback('229\r\nCozy Studio local-server ready\n' + 'x'.repeat(5000));
            },
          },
          stderr: { on() {} },
          exitCode: null,
          once() {},
        } as never;
      },
    });

    expect(started.url).toBe('http://127.0.0.1:17229');
    expect(opened).toBe('http://127.0.0.1:17229');

    const root = mkdtempSync(path.join(tmpdir(), 'studio-reopen-'));
    try {
      for (const key of ['LOCALAPPDATA', 'HOME', 'XDG_DATA_HOME']) vi.stubEnv(key, root);
      const library = path.join(root, 'library');
      const release = claimLibrary(library);
      expect(release).toBeTypeOf('function');
      expect(claimLibrary(library)).toBeNull();
      release!();
      publishPortablePort(library, process.pid, opened);
      const health = (libraryDir: string) =>
        Response.json({ ok: true, runtime: { cwd: root }, libraryDir });
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValueOnce(health(root))
          .mockResolvedValueOnce(health(library))
          .mockResolvedValueOnce(Response.json({ instanceId: 'old', phase: 'restarting' }))
          .mockResolvedValueOnce(health(library))
          .mockResolvedValueOnce(Response.json({ instanceId: 'new', phase: 'idle' })),
      );
      expect(await answeringServer(library)).toBeUndefined();
      const openBrowser = vi.fn();
      const again = await runPortableStart({
        env: { STUDIO_LIBRARY_DIR: library },
        cwd: root,
        openBrowser,
      });
      expect(fetch).toHaveBeenCalledTimes(5);
      expect(again.child).toBeNull();
      expect(openBrowser).toHaveBeenCalledWith(opened);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
    // Without portable.json the checkout is not an unpacked portable, so Start is the plain script.
    expect(showTrayIcon).toHaveBeenCalledWith({
      flavor: 'portable',
      url: 'http://127.0.0.1:17229/',
      healthUrl: 'http://127.0.0.1:17229/api/health',
      cwd: 'D:/unzipped/cozy-studio',
      start: ['bun', 'run', 'start'],
      startCwd: 'D:/unzipped/cozy-studio',
    });
    expect(parseListeningUrl('ready on http://127.0.0.1:17223 today')).toBeNull();
  });

  it('only reads the listening URL from the server listening line', () => {
    expect(parseListeningUrl('a library log mentions http://127.0.0.1:39999 first')).toBeNull();
    expect(
      parseListeningUrl('Cozy Studio local-server listening on http://127.0.0.1:17223\r'),
    ).toBe(portableStudioUrl(17223));
  });

  it('kills the spawned server when confirming the update fails', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'cozy-portable-pending-'));
    const app = path.join(root, 'app');
    mkdirSync(app);
    // A directory at the marker path makes unlinkSync fail on every platform.
    mkdirSync(path.join(app, '.update-pending'));
    const kill = vi.fn();
    try {
      await expect(
        runPortableStart({
          env: { STUDIO_PORTABLE: '1' },
          cwd: app,
          distReady: () => true,
          waitMs: async () => undefined,
          openBrowser: () => undefined,
          showTrayIcon: () => undefined,
          forwardOutput: () => undefined,
          spawnServer: () =>
            ({
              once() {},
              stdout: {
                on(_event: string, receive: (chunk: string) => void) {
                  receive(
                    'Cozy Studio local-server listening on http://127.0.0.1:17229\nCozy Studio local-server ready\n',
                  );
                },
              },
              stderr: { on() {} },
              exitCode: null,
              kill,
            }) as never,
        }),
      ).rejects.toThrow();
      expect(kill).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('forwards a termination signal to the spawned server', async () => {
    const kill = vi.fn(() => true);
    let exited!: () => void;
    const before = new Set(process.listeners('SIGTERM'));
    const started = await runPortableStart({
      env: { STUDIO_PORTABLE: '1' },
      cwd: 'D:/unzipped/cozy-studio',
      distReady: () => true,
      waitMs: async () => undefined,
      forwardOutput: () => undefined,
      openBrowser: () => undefined,
      showTrayIcon: () => undefined,
      spawnServer: () =>
        ({
          once(event: string, callback: () => void) {
            if (event === 'exit') exited = callback;
          },
          stdout: {
            on(_event: string, receive: (chunk: string) => void) {
              receive(
                'Cozy Studio local-server listening on http://127.0.0.1:17229\nCozy Studio local-server ready\n',
              );
            },
          },
          stderr: { on() {} },
          exitCode: null,
          kill,
        }) as never,
    });
    expect(started.url).toBe(portableStudioUrl(17229));
    const added = process.listeners('SIGTERM').find((listener) => !before.has(listener));
    try {
      expect(added).toBeTypeOf('function');
      added?.('SIGTERM');
      added?.('SIGTERM');
      expect(kill).toHaveBeenCalledWith('SIGTERM');
      expect(kill).toHaveBeenCalledTimes(1);
    } finally {
      exited();
    }
  });

  it('refuses to start when the production UI dist is missing', async () => {
    await expect(
      runPortableStart({
        env: { STUDIO_PORTABLE: '1' },
        cwd: 'D:/unzipped/cozy-studio',
        distReady: () => false,
        spawnServer: () => {
          throw new Error('should not spawn');
        },
      }),
    ).rejects.toThrow(/bun run build/);
  });

  it('keeps portable data beside app and only confirms the update after listening, without another browser', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'cozy-portable-restart-'));
    const app = path.join(root, 'app');
    mkdirSync(app);
    writeFileSync(path.join(app, 'portable.json'), '{}');
    const pending = path.join(app, '.update-pending');
    writeFileSync(pending, '');
    const openBrowser = vi.fn();
    const showTrayIcon = vi.fn();
    try {
      const dependencies = {
        cwd: app,
        env: { STUDIO_PORTABLE: '1', STUDIO_PORTABLE_RESTART: '1' },
        distReady: () => true,
        forwardOutput: () => undefined,
        openBrowser,
        showTrayIcon,
      };
      await expect(
        runPortableStart({
          ...dependencies,
          spawnServer: () =>
            ({
              once() {},
              stdout: { on() {} },
              stderr: { on() {} },
              exitCode: 1,
            }) as never,
        }),
      ).rejects.toThrow('exited before it started listening');
      expect(existsSync(pending)).toBe(true);
      const started = await runPortableStart({
        ...dependencies,
        spawnServer: () =>
          ({
            once() {},
            stdout: {
              on(_event: string, receive: (chunk: string) => void) {
                expect(existsSync(pending)).toBe(true);
                receive(
                  'Cozy Studio local-server listening on http://127.0.0.1:17229\nCozy Studio local-server ready\n',
                );
              },
            },
            stderr: { on() {} },
            exitCode: null,
          }) as never,
      });
      expect(started.libraryDir).toBe(path.join(root, PORTABLE_STUDIO_LIBRARY_FOLDER_NAME));
      expect(existsSync(pending)).toBe(false);
      expect(openBrowser).not.toHaveBeenCalled();
      // An unpacked portable starts through the root launcher, so updates keep applying.
      expect(showTrayIcon).toHaveBeenCalledWith(
        expect.objectContaining({
          start: ['cmd.exe', '/d', '/c', 'Cozy Studio.bat'],
          startCwd: root,
        }),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps missing-runtime copy and the ChatGPT login disclaimer in both launchers', () => {
    const bat = readFileSync(windowsLauncher, 'utf8');
    const command = readFileSync(unixLauncher, 'utf8');
    expect(readFileSync(macLauncher, 'utf8')).toContain('portable-launch.sh');
    expect(readFileSync(linuxLauncher, 'utf8')).toContain('portable-launch.sh');
    const note = readFileSync(portableNote, 'utf8');
    for (const source of [bat, command]) {
      expect(source).toContain(ONBOARDING_BUN_INSTALL_URL);
      expect(source).not.toContain(ONBOARDING_CODEX_INSTALL_URL);
      expect(source).not.toMatch(/needs Codex CLI/i);
      expect(source).toContain('does not bundle ChatGPT login');
      expect(source).toContain('STUDIO_PORTABLE=1');
      expect(source).toContain('scripts/portable-start.ts');
      expect(source).toMatch(/STUDIO_PORTABLE_NONINTERACTIVE/);
      expect(source).not.toMatch(/electron/i);
    }
    expect(note).toMatch(/Linux/i);
    expect(note).toContain('macOS: Cozy Studio.command');
    expect(note).toContain('Linux: Cozy Studio.sh');
    expect(note).toContain('Only\napp/ is replaced');
    expect(note).toContain('does not bundle ChatGPT login');
    expect(missingBunMessage()).toContain(ONBOARDING_BUN_INSTALL_URL);
    expect(missingCodexCliMessage()).toContain(ONBOARDING_CODEX_INSTALL_URL);
    expect(PORTABLE_LOGIN_DISCLAIMER).toMatch(/does not bundle ChatGPT login/);
    expect(PORTABLE_LOGIN_DISCLAIMER).not.toMatch(/codex login/i);
  });

  it('does not open a browser when the server never reports a listening URL', async () => {
    let opened = false;
    let clock = 0;
    const kill = () => undefined;
    await expect(
      runPortableStart({
        env: { STUDIO_PORTABLE: '1' },
        cwd: 'D:/unzipped/cozy-studio',
        distReady: () => true,
        now: () => clock,
        listenDeadlineMs: 30_000,
        waitMs: async () => {
          clock += 30_000;
        },
        openBrowser: () => {
          opened = true;
        },
        spawnServer: () =>
          ({
            stdout: { on() {} },
            stderr: { on() {} },
            exitCode: null,
            kill,
            once() {},
          }) as never,
      }),
    ).rejects.toThrow(/listening URL.*Reopen Studio/);
    expect(opened).toBe(false);
  });

  it('resolves the UI beside the launcher even when invoked from another working directory', async () => {
    const cwd = vi.spyOn(process, 'cwd').mockReturnValue(path.parse(repoRoot).root);
    try {
      await expect(
        runPortableStart({
          env: { STUDIO_PORTABLE: '1' },
          distReady: (dir) => {
            expect(dir).toBe(path.join(repoRoot, 'dist'));
            return false;
          },
        }),
      ).rejects.toThrow('Build the UI first');
    } finally {
      cwd.mockRestore();
    }
  });

  it('preserves bootstrap Library paths when launched outside the app directory', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'cozy-portable-config-'));
    const library = path.join(root, 'Existing Library');
    writeFileSync(path.join(root, '.env.local'), `STUDIO_LIBRARY_DIR=${library}\n`);
    vi.stubEnv('STUDIO_LIBRARY_DIR', undefined);
    vi.stubEnv('STUDIO_PORTABLE', '1');
    try {
      const started = await runPortableStart({
        cwd: root,
        distReady: () => true,
        forwardOutput: () => undefined,
        openBrowser: () => undefined,
        showTrayIcon: () => undefined,
        spawnServer: (_argv, options) => {
          expect(options.env.STUDIO_LIBRARY_DIR).toBe(library);
          return {
            once() {},
            stdout: {
              on: (_event: string, receive: (chunk: string) => void) =>
                receive(
                  'Cozy Studio local-server listening on http://127.0.0.1:17229\nCozy Studio local-server ready\n',
                ),
            },
            stderr: { on() {} },
            exitCode: null,
          } as never;
        },
      });
      expect(started.libraryDir).toBe(library);
    } finally {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports a server spawn error without waiting for the listening deadline', async () => {
    const error = Object.assign(new Error('Bun executable unavailable'), { code: 'ENOENT' });
    const waitMs = vi.fn();
    await expect(
      runPortableStart({
        env: { STUDIO_PORTABLE: '1' },
        distReady: () => true,
        waitMs,
        spawnServer: () =>
          ({
            once: (_event: string, callback: (error: Error) => void) => callback(error),
            stdout: { on() {} },
            stderr: { on() {} },
            exitCode: null,
          }) as never,
      }),
    ).rejects.toThrow(error);
    expect(waitMs).not.toHaveBeenCalled();
  });
});

// Launcher tests run real shells and Bun with 20 s child deadlines; one test may run two in a row.
const LAUNCHER_TEST_TIMEOUT = 45_000;

describe('portable root update loop', { timeout: LAUNCHER_TEST_TIMEOUT }, () => {
  const platforms = process.platform === 'win32' ? ['unix', 'windows'] : ['unix'];
  it.each(
    platforms
      .flatMap((platform) => [
        { platform, fail: false, missingLauncher: false },
        { platform, fail: true, missingLauncher: false },
      ])
      .concat(
        process.platform === 'win32'
          ? [{ platform: 'windows', fail: true, missingLauncher: true }]
          : [],
      ),
  )(
    '$platform restarts on 75 and preserves settings and data (rollback: $fail, missing launcher: $missingLauncher)',
    async ({ platform, fail, missingLauncher }) => {
      const root = mkdtempSync(path.join(tmpdir(), 'cozy portable updates '));
      const bash =
        process.platform === 'win32'
          ? path.join(process.env.ProgramFiles ?? 'C:/Program Files', 'Git/bin/bash.exe')
          : '/bin/bash';
      const runtime = platform === 'windows' ? resolveBunExecutable() : '';
      try {
        const portableRoot = path.join(root, `${platform}-${fail ? 'rollback' : 'success'}`);
        mkdirSync(portableRoot);
        const data = path.join(portableRoot, PORTABLE_STUDIO_LIBRARY_FOLDER_NAME);
        mkdirSync(data);
        writeFileSync(path.join(data, 'user-data'), 'untouched');
        for (const [folder, version] of [
          ['app', 'old'],
          ['app.staged', 'new'],
        ]) {
          const app = path.join(portableRoot, folder!);
          mkdirSync(path.join(app, 'scripts'), { recursive: true });
          mkdirSync(path.join(app, 'runtime'));
          writeFileSync(path.join(app, 'portable.json'), JSON.stringify({ version }));
          writeFileSync(
            path.join(app, '.env.local'),
            version === 'old' ? 'keep-bootstrap' : 'replace-me',
          );
          if (platform === 'windows') {
            if (version === 'old' || !missingLauncher) {
              copyFileSync(windowsLauncher, path.join(app, 'scripts', 'Cozy Studio.bat'));
            }
            writeFileSync(
              path.join(app, 'scripts', 'portable-start.ts'),
              [
                "import { appendFileSync, existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';",
                `const version = ${JSON.stringify(version)};`,
                "appendFileSync('../events', [version, process.env.STUDIO_MANAGED_RESTART, process.env.STUDIO_PORTABLE_RESTART ?? '', readFileSync('.env.local', 'utf8')].join('|') + '\\n');",
                "if (version === 'old' && !existsSync('../restarted')) { writeFileSync('../restarted', ''); renameSync('../app.staged', '../app.next'); process.exit(75); }",
                `if (version === 'new' && ${fail}) process.exit(1);`,
                "if (existsSync('.update-pending')) unlinkSync('.update-pending');",
              ].join('\n'),
            );
          } else {
            copyFileSync(unixLauncher, path.join(app, 'scripts', 'portable-launch.sh'));
            writeFileSync(
              path.join(app, 'runtime', 'bun'),
              [
                '#!/bin/bash',
                `version=${version}`,
                'printf "%s|%s|%s|%s\\n" "$version" "$STUDIO_MANAGED_RESTART" "${STUDIO_PORTABLE_RESTART:-}" "$(< .env.local)" >> ../events',
                'if [ "$version" = old ] && [ ! -f ../restarted ]; then : > ../restarted; mv ../app.staged ../app.next; exit 75; fi',
                `if [ "$version" = new ] && [ "${fail}" = true ]; then exit 1; fi`,
                'if [ -f .update-pending ]; then rm .update-pending; fi',
              ].join('\n'),
            );
          }
        }
        const launcher = path.join(
          portableRoot,
          platform === 'windows' ? 'Cozy Studio.bat' : 'Cozy Studio.sh',
        );
        writeFileSync(
          launcher,
          readFileSync(
            path.join(
              repoRoot,
              'scripts',
              platform === 'windows' ? 'portable-root.bat' : 'portable-root.sh',
            ),
            'utf8',
          ).replaceAll('\r\n', '\n'),
        );
        const child = spawn(
          platform === 'windows' ? 'cmd.exe' : bash,
          platform === 'windows'
            ? ['/d', '/c', `"${launcher}"`]
            : [
                '--noprofile',
                '--norc',
                '-c',
                'chmod +x "$1"/app/runtime/bun "$1"/app.staged/runtime/bun; exec /bin/bash "$2"',
                'portable-test',
                portableRoot,
                launcher,
              ],
          {
            cwd: tmpdir(),
            windowsVerbatimArguments: platform === 'windows',
            env: {
              ...process.env,
              PATH:
                platform === 'windows'
                  ? `${path.dirname(runtime)};C:\\Windows\\System32`
                  : '/usr/bin:/bin',
              STUDIO_PORTABLE_NONINTERACTIVE: '',
              STUDIO_PORTABLE_RESTART: '',
            },
          },
        );
        let output = '';
        child.stdout.on('data', (chunk) => {
          output += String(chunk);
        });
        child.stderr.on('data', (chunk) => {
          output += String(chunk);
        });
        // Keep stdin open: an accidental inner pause would prevent automatic recovery.
        const deadline = setTimeout(() => {
          child.stdin.end();
          child.kill();
        }, 20_000);
        let status: number | null;
        try {
          status = await new Promise<number | null>((resolve, reject) => {
            child.once('close', resolve);
            child.once('error', reject);
          });
        } finally {
          clearTimeout(deadline);
          child.stdin.destroy();
        }
        expect(status, `${platform}: ${output}`).toBe(0);
        expect(readFileSync(path.join(portableRoot, 'events'), 'utf8').trim().split('\n')).toEqual([
          'old|1||keep-bootstrap',
          ...(missingLauncher ? [] : ['new|1|1|keep-bootstrap']),
          ...(fail ? ['old|1|1|keep-bootstrap'] : []),
        ]);
        expect(existsSync(path.join(portableRoot, 'app.next'))).toBe(false);
        expect(existsSync(path.join(portableRoot, 'app', '.update-pending'))).toBe(false);
        expect(existsSync(path.join(portableRoot, fail ? 'app.failed' : 'app.previous'))).toBe(
          true,
        );
        expect(
          readFileSync(
            path.join(portableRoot, fail ? 'app.failed' : 'app.previous', '.env.local'),
            'utf8',
          ),
        ).toBe('keep-bootstrap');
        expect(readFileSync(path.join(data, 'user-data'), 'utf8')).toBe('untouched');
        expect(
          JSON.parse(readFileSync(path.join(portableRoot, 'app', 'portable.json'), 'utf8')).version,
        ).toBe(fail ? 'old' : 'new');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
});

describe('Unix portable launchers', { timeout: LAUNCHER_TEST_TIMEOUT }, () => {
  it('starts from another directory using bundled Bun for both Linux and macOS launchers', () => {
    const bash =
      process.platform === 'win32'
        ? path.join(process.env.ProgramFiles ?? 'C:/Program Files', 'Git/bin/bash.exe')
        : '/bin/bash';
    const root = mkdtempSync(path.join(tmpdir(), 'cozy unix portable '));
    try {
      mkdirSync(path.join(root, 'runtime'));
      mkdirSync(path.join(root, 'scripts'));
      const bundledBun = path.join(root, 'runtime', 'bun');
      writeFileSync(
        bundledBun,
        '#!/bin/bash\nprintf "PROBE|%s|%s|%s|%s\\n" "$STUDIO_PORTABLE" "$PWD" "$(command -v bun)" "$*"\n',
      );
      for (const source of [unixLauncher, macLauncher, linuxLauncher]) {
        writeFileSync(
          path.join(root, 'scripts', path.basename(source)),
          readFileSync(source, 'utf8').replaceAll('\r\n', '\n'),
        );
      }
      for (const launcherName of ['Cozy Studio.command', 'Cozy Studio.sh']) {
        const result = spawnSync(
          bash,
          [
            '--noprofile',
            '--norc',
            '-c',
            'chmod +x "$1"; exec /bin/bash "$2"',
            'portable-test',
            bundledBun,
            path.join(root, 'scripts', launcherName),
          ],
          {
            cwd: tmpdir(),
            encoding: 'utf8',
            timeout: 20_000,
            env: { ...process.env, PATH: '/usr/bin:/bin', STUDIO_PORTABLE_NONINTERACTIVE: '1' },
          },
        );
        expect(result.status, result.stderr).toBe(0);
        const probe = result.stdout
          .split('\n')
          .find((line) => line.startsWith('PROBE|'))!
          .split('|');
        expect(probe[1]).toBe('1');
        expect(probe[2]).toContain(path.basename(root));
        expect(probe[3]).toBe(`${probe[2]}/runtime/bun`);
        expect(probe[4]).toBe('run scripts/portable-start.ts');
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Windows portable dry-run', { timeout: LAUNCHER_TEST_TIMEOUT }, () => {
  it.runIf(process.platform === 'win32')(
    'prefers bundled Bun and passes its PATH to child commands, including without global Bun',
    () => {
      const root = mkdtempSync(path.join(tmpdir(), 'cozy portable runtime '));
      try {
        const runtimeDir = path.join(root, 'runtime');
        const scriptDir = path.join(root, 'scripts');
        mkdirSync(runtimeDir);
        mkdirSync(scriptDir);
        const bundledBun = path.join(runtimeDir, 'bun.exe');
        copyFileSync(resolveBunExecutable(), bundledBun);
        const launcher = path.join(scriptDir, 'Cozy Studio.bat');
        copyFileSync(windowsLauncher, launcher);
        writeFileSync(
          path.join(scriptDir, 'portable-start.ts'),
          [
            'const child = Bun.spawnSync(["bun", "--print", "process.execPath"]);',
            'console.log(JSON.stringify({',
            'runtime: process.execPath, cwd: process.cwd(),',
            'childRuntime: child.stdout.toString().trim(), portable: process.env.STUDIO_PORTABLE',
            '}));',
          ].join('\n'),
        );
        for (const initialPath of [process.env.PATH, 'C:\\Windows\\System32']) {
          const result = spawnSync('cmd.exe', ['/c', `"${launcher}"`], {
            cwd: tmpdir(),
            encoding: 'utf8',
            timeout: 20_000,
            windowsVerbatimArguments: true,
            env: { ...process.env, PATH: initialPath, STUDIO_PORTABLE_NONINTERACTIVE: '1' },
          });
          expect(result.status, result.stderr).toBe(0);
          const output = JSON.parse(result.stdout.trim().split('\n').at(-1)!);
          // CI's temp dir can come back as an 8.3 short path (RUNNER~1), so compare canonical paths.
          const canonical = (value: string) => realpathSync.native(value).toLowerCase();
          expect(canonical(output.runtime)).toBe(canonical(bundledBun));
          expect(canonical(output.cwd)).toBe(canonical(root));
          expect(canonical(output.childRuntime)).toBe(canonical(bundledBun));
          expect(output.portable).toBe('1');
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );

  it.runIf(process.platform === 'win32')(
    'prints a readable Bun message and pauses when bun is missing from PATH',
    () => {
      const result = spawnSync('cmd.exe', ['/c', `"${windowsLauncher}"`], {
        cwd: repoRoot,
        encoding: 'utf8',
        input: '\n',
        timeout: 20_000,
        windowsVerbatimArguments: true,
        env: {
          ...process.env,
          PATH: 'C:\\Windows\\System32',
          PATHEXT: '.COM;.EXE;.BAT;.CMD',
          STUDIO_PORTABLE_NONINTERACTIVE: '1',
        },
      });
      const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
      expect(result.status).not.toBe(0);
      expect(output).toMatch(/needs Bun/i);
      expect(output).toContain(ONBOARDING_BUN_INSTALL_URL);
      expect(output).toMatch(/does not bundle ChatGPT login/i);
    },
  );
});
