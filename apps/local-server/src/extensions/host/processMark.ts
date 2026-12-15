import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * When the OS started a live process, or null when there is none or the time cannot be read.
 * A pid and this mark name one process, so a pid that another process got later never matches.
 */
export function processMark(pid: number): string | null {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null;
  try {
    if (process.platform === 'linux') {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      // `starttime`, counted after the name in parentheses, which may contain spaces.
      const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
      return ticks
        ? `${readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()} ${ticks}`
        : null;
    }
    if (process.platform === 'win32') {
      const powershell = path.join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe',
      );
      const result = spawnSync(
        powershell,
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToFileTimeUtc()`,
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 5_000 },
      );
      const mark = result.status === 0 ? (result.stdout ?? '').trim() : '';
      return /^\d+$/.test(mark) ? mark : null;
    }
    const result = spawnSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf8',
      env: { LC_ALL: 'C', TZ: 'UTC' },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return result.status === 0 ? result.stdout.trim() || null : null;
  } catch {
    return null;
  }
}
