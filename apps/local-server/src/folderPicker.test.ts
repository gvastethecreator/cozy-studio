import { describe, expect, it } from 'vitest';

import { createFolderPicker, type FolderDialogResult } from './folderPicker';
import { createSystemRoutes } from './systemRoutes';

const hostile = '"; calc.exe; $(rm -rf ~) \'';
const exit = (code: number, stdout = '', stderr = ''): FolderDialogResult => ({
  kind: 'exit',
  code,
  stdout,
  stderr,
});

function picker(platform: NodeJS.Platform, results: FolderDialogResult[], env = {}) {
  const calls: Array<{ command: string; args: string[]; env: Record<string, string | undefined> }> =
    [];
  const pick = createFolderPicker({
    platform,
    env,
    directoryExists: () => true,
    run: async (command, args, options) => {
      calls.push({ command, args, env: options.env });
      return results[calls.length - 1] ?? { kind: 'missing' };
    },
  });
  return { calls, pick };
}

describe('folder picker', () => {
  it('passes Windows input through the environment, never inside the script', async () => {
    const { calls, pick } = picker('win32', [{ kind: 'missing' }, exit(0, 'D:\\Imágenes')]);

    expect(await pick({ title: hostile, initialPath: 'C:\\Users\\a' })).toEqual({
      path: 'D:\\Imágenes',
    });
    expect(calls.map((call) => call.command)).toEqual(['pwsh.exe', 'powershell.exe']);
    expect(calls[1].args).toContain('-STA');
    expect(calls[1].args.join(' ')).not.toContain('calc.exe');
    expect(calls[1].env).toMatchObject({
      COZY_PICKER_TITLE: hostile,
      COZY_PICKER_INITIAL: 'C:\\Users\\a',
    });
  });

  it('passes macOS and Linux input as separate arguments', async () => {
    const mac = picker('darwin', [exit(0, '/Users/a/Pictures/\n')]);
    expect(await mac.pick({ title: hostile, initialPath: '/Users/a' })).toEqual({
      path: '/Users/a/Pictures',
    });
    expect(mac.calls[0].command).toBe('osascript');
    expect(mac.calls[0].args.slice(-2)).toEqual([hostile, '/Users/a']);
    expect(mac.calls[0].args.slice(0, -2).join(' ')).not.toContain('calc.exe');

    const linux = picker('linux', [{ kind: 'missing' }, exit(0, '/home/a/p\n')], {
      DISPLAY: ':0',
    });
    expect(await linux.pick({ title: hostile })).toEqual({ path: '/home/a/p' });
    expect(linux.calls.map((call) => call.command)).toEqual(['zenity', 'kdialog']);
    expect(linux.calls[0].args).toContain(`--title=${hostile}`);
    expect(linux.calls[1].args.at(-1)).toBe(hostile);
  });

  it.each([
    ['Windows, empty result', 'win32', exit(0, ''), {}],
    ['macOS, error -128', 'darwin', exit(1, '', 'execution error: User canceled. (-128)'), {}],
    ['zenity, exit 1', 'linux', exit(1), { DISPLAY: ':0' }],
    ['a dialog left open too long', 'win32', { kind: 'timeout' }, {}],
  ] as const)('reports a cancel: %s', async (_name, platform, result, env) => {
    expect(await picker(platform, [result], env).pick({ title: 't' })).toEqual({ cancelled: true });
  });

  it('is unavailable without a display or a dialog tool', async () => {
    expect(await picker('linux', []).pick({ title: 't' })).toMatchObject({ unavailable: true });
    expect(await picker('linux', [], { DISPLAY: ':0' }).pick({ title: 't' })).toMatchObject({
      unavailable: true,
    });
  });

  it('opens one dialog at a time and only for the Studio page', async () => {
    let close = (_result: FolderDialogResult) => {};
    const routes = createSystemRoutes({
      pickFolder: createFolderPicker({
        platform: 'win32',
        run: () => new Promise((resolve) => (close = resolve)),
      }),
    });
    const request = (headers: Record<string, string>) =>
      routes.request('http://127.0.0.1/pick-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ purpose: 'images' }),
      });
    const studio = { Origin: 'http://127.0.0.1:17222', 'X-Requested-With': 'CozyStudio' };

    expect((await request({})).status).toBe(403);
    const first = request(studio);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await request(studio);
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ code: 'picker_busy' });
    close(exit(0, 'D:\\x'));
    expect(await (await first).json()).toEqual({ path: 'D:\\x' });
  });
});
