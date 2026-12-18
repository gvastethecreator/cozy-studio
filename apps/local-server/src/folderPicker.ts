/**
 * Opens the operating system's folder dialog on the computer that runs Studio. The browser cannot
 * return a real folder path, so the local server asks for it.
 *
 * The title and the start folder are user-controlled text: they travel as environment variables or
 * as separate arguments, never inside script text or a shell command line.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

import { serverText, type ServerText } from '../../../packages/shared/src/serverMessages';
import type { PickFolderResponse } from '../../../packages/shared/src/systemContracts';

export const FOLDER_PICKER_TIMEOUT_MS = 5 * 60_000;

export type FolderDialogResult =
  | { kind: 'exit'; code: number | null; stdout: string; stderr: string }
  | { kind: 'missing' }
  | { kind: 'timeout' };

export type FolderDialogRunner = (
  command: string,
  args: string[],
  options: { env: Record<string, string | undefined>; timeoutMs: number },
) => Promise<FolderDialogResult>;

export class FolderPickerBusyError extends Error {
  constructor() {
    super('A folder dialog is already open.');
  }
}

// Constant script: it reads its two inputs from the environment. The invisible top-most form owns
// the dialog, so it opens in front of the browser.
const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.FormBorderStyle = 'None'
$owner.StartPosition = 'CenterScreen'
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.Opacity = 0
$owner.Show()
# The hidden console makes Windows ignore TopMost on the first show, so set it again.
$owner.TopMost = $false
$owner.TopMost = $true
$owner.Activate()
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = $env:COZY_PICKER_TITLE
if ($dialog.PSObject.Properties['UseDescriptionForTitle']) { $dialog.UseDescriptionForTitle = $true }
$dialog.ShowNewFolderButton = $true
if ($env:COZY_PICKER_INITIAL) { $dialog.SelectedPath = $env:COZY_PICKER_INITIAL }
$result = $dialog.ShowDialog($owner)
$owner.Dispose()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.SelectedPath) }
`;

const MAC_SCRIPT = [
  'on run argv',
  'set promptText to item 1 of argv',
  'set startPath to item 2 of argv',
  'activate',
  'if startPath is "" then',
  'set picked to choose folder with prompt promptText',
  'else',
  'set picked to choose folder with prompt promptText default location (POSIX file startPath)',
  'end if',
  'return POSIX path of picked',
  'end run',
];

const runDialogProcess: FolderDialogRunner = (command, args, { env, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: env as NodeJS.ProcessEnv,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (error.code === 'ENOENT') resolve({ kind: 'missing' });
      else reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      resolve(timedOut ? { kind: 'timeout' } : { kind: 'exit', code, stdout, stderr });
    });
  });

interface DialogAttempt {
  command: string;
  args: string[];
  env?: Record<string, string>;
  read: (result: Extract<FolderDialogResult, { kind: 'exit' }>) => PickFolderResponse;
}

const unavailable = (reason: string, reasonText: ServerText): PickFolderResponse => ({
  unavailable: true,
  reason,
  reasonText,
});

function pickedOrCancelled(stdout: string): PickFolderResponse {
  const picked = stdout.replace(/[\r\n]+$/, '');
  return picked ? { path: picked } : { cancelled: true };
}

function dialogAttempts(
  platform: NodeJS.Platform,
  env: Record<string, string | undefined>,
  title: string,
  initialPath: string,
): DialogAttempt[] | PickFolderResponse {
  if (platform === 'win32') {
    const attempt = (command: string): DialogAttempt => ({
      command,
      args: ['-NoProfile', '-NonInteractive', '-STA', '-Command', WINDOWS_SCRIPT],
      env: { COZY_PICKER_TITLE: title, COZY_PICKER_INITIAL: initialPath },
      read: ({ code, stdout }) =>
        code === 0
          ? pickedOrCancelled(stdout)
          : unavailable(
              'Windows could not open the dialog.',
              serverText('maintenance.dialogPlatform', { platform: 'Windows' }),
            ),
    });
    // PowerShell 7 draws the current Windows folder dialog; Windows PowerShell is always there.
    return [attempt('pwsh.exe'), attempt('powershell.exe')];
  }
  if (platform === 'darwin') {
    return [
      {
        command: 'osascript',
        args: [...MAC_SCRIPT.flatMap((line) => ['-e', line]), title, initialPath],
        read: ({ code, stdout, stderr }) =>
          code === 0
            ? pickedOrCancelled(stdout.replace(/\/\s*$/, '') || stdout)
            : stderr.includes('-128')
              ? { cancelled: true }
              : unavailable(
                  'macOS could not open the dialog.',
                  serverText('maintenance.dialogPlatform', { platform: 'macOS' }),
                ),
      },
    ];
  }
  if (platform !== 'linux')
    return unavailable(
      'This system has no supported folder dialog.',
      serverText('maintenance.dialogUnsupported'),
    );
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY)
    return unavailable('No graphical display.', serverText('maintenance.dialogDisplay'));
  const read: DialogAttempt['read'] = ({ code, stdout }) =>
    code === 0
      ? pickedOrCancelled(stdout)
      : code === 1
        ? { cancelled: true }
        : unavailable('The folder dialog failed to open.', serverText('maintenance.dialogFailed'));
  return [
    {
      command: 'zenity',
      args: [
        '--file-selection',
        '--directory',
        `--title=${title}`,
        ...(initialPath ? [`--filename=${initialPath.replace(/\/?$/, '/')}`] : []),
      ],
      read,
    },
    {
      command: 'kdialog',
      args: ['--getexistingdirectory', initialPath || env.HOME || '/', '--title', title],
      read,
    },
  ];
}

export function createFolderPicker({
  platform = process.platform,
  env = process.env,
  run = runDialogProcess,
  directoryExists = existsSync,
  timeoutMs = FOLDER_PICKER_TIMEOUT_MS,
}: {
  platform?: NodeJS.Platform;
  env?: Record<string, string | undefined>;
  run?: FolderDialogRunner;
  directoryExists?: (path: string) => boolean;
  timeoutMs?: number;
} = {}) {
  let open = false;
  return async (input: { title: string; initialPath?: string }): Promise<PickFolderResponse> => {
    if (open) throw new FolderPickerBusyError();
    open = true;
    try {
      const title = input.title.replace(/[\0\r\n]+/g, ' ').slice(0, 200);
      const requested = input.initialPath?.trim() ?? '';
      const pathApi = platform === 'win32' ? path.win32 : path.posix;
      const initialPath =
        requested &&
        !requested.includes('\0') &&
        pathApi.isAbsolute(requested) &&
        directoryExists(requested)
          ? requested
          : '';
      const attempts = dialogAttempts(platform, env, title, initialPath);
      if (!Array.isArray(attempts)) return attempts;
      for (const attempt of attempts) {
        const result = await run(attempt.command, attempt.args, {
          env: { ...env, ...attempt.env },
          timeoutMs,
        });
        if (result.kind === 'missing') continue;
        // A dialog left open too long closes like a cancel.
        if (result.kind === 'timeout') return { cancelled: true };
        return attempt.read(result);
      }
      return unavailable(
        'No folder dialog tool is installed.',
        serverText('maintenance.dialogMissing'),
      );
    } finally {
      open = false;
    }
  };
}

export type FolderPicker = ReturnType<typeof createFolderPicker>;
