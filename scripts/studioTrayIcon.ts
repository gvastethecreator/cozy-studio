/**
 * Shows the Studio tray icon on Windows through the `trayserve` package: color is the health of
 * the local server, hover shows a short status, a click opens Studio in the browser. The menu gets
 * Start, Restart and Stop. Every launcher writes its own config because the port can drift, so a
 * committed tray.toml could point at the wrong server. On other platforms this is a no-op.
 */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

export interface StudioTrayIconOptions {
  /** Which launcher is calling; one icon per flavor per install folder. */
  flavor: 'dev' | 'studio' | 'portable';
  /** Where a click takes the user (the UI). */
  url: string;
  /** The server health endpoint the icon polls. */
  healthUrl: string;
  /** Project root: the repo checkout or the portable app folder. */
  cwd: string;
  /** Command that starts Studio again, as a trayserve list. Omit to hide Start/Stop. */
  start?: string[];
  /** Folder where `start` runs, when it differs from cwd. */
  startCwd?: string;
  /** Tooltip and menu name; the flavor suffix keeps parallel icons apart. */
  name?: string;
}

const tomlString = (value: string) => `"${value.replaceAll('\\', '/').replaceAll('"', '\\"')}"`;
const tomlList = (values: string[]) => `[${values.map((value) => tomlString(value)).join(', ')}]`;

/** One icon per install folder and flavor, stable across restarts, updates and port drift. */
export function studioTrayId(flavor: string, cwd: string) {
  const hash = createHash('sha256')
    .update(path.resolve(cwd).toLowerCase().replaceAll('\\', '/'))
    .digest('hex')
    .slice(0, 8);
  return `cozy-studio-${flavor}-${hash}`;
}

/**
 * Writes `.local/tray/tray-<flavor>.toml` and shows the icon. Errors never break a launch:
 * the icon is optional chrome. Running it again is fine; trayserve dedupes by id.
 * `STUDIO_TRAY_ICON=0` keeps the icon off: the icon stays red in the owner's tray after
 * a throwaway server dies, so proof and test servers must opt out.
 */
export function showStudioTrayIcon(options: StudioTrayIconOptions) {
  try {
    if (process.platform !== 'win32') return;
    if (process.env.STUDIO_TRAY_ICON === '0') return;
    const bin = path.join(options.cwd, 'node_modules', 'trayserve', 'bin', 'trayserve.js');
    const iconSource = path.join(options.cwd, 'tray', 'icon.png');
    if (!existsSync(bin) || !existsSync(iconSource)) return;
    const dir = path.join(options.cwd, '.local', 'tray');
    mkdirSync(dir, { recursive: true });
    // Paths in the config are relative to the config file, so the icon travels next to it.
    copyFileSync(iconSource, path.join(dir, 'icon.png'));
    const lines = [
      `url = ${tomlString(options.url)}`,
      `health = ${tomlString(options.healthUrl)}`,
      `icon = "icon.png"`,
      `name = ${tomlString(options.name ?? 'Cozy Studio')}`,
      `id = ${tomlString(studioTrayId(options.flavor, options.cwd))}`,
    ];
    if (options.start) {
      lines.push(`start = ${tomlList(options.start)}`);
      lines.push(`cwd = ${tomlString(options.startCwd ?? options.cwd)}`);
    }
    const file = path.join(dir, `tray-${options.flavor}.toml`);
    writeFileSync(file, `${lines.join('\n')}\n`);
    const child = spawn(process.execPath, [bin, file], {
      cwd: options.cwd,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', () => {});
    child.unref();
  } catch {
    // The tray icon is optional chrome: a launch never fails because of it.
  }
}
