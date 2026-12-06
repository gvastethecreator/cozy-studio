import path from 'node:path';
import os from 'node:os';
import { LibraryError } from './errors';

export const libraryFileName = 'library.sqlite';

/** Per-user app data, or PROMPT_WIZARD_DATA_DIR when a test isolates the file. */
export function resolveLibraryDirectory(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home = os.homedir(),
): string {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const override = env.PROMPT_WIZARD_DATA_DIR;
  if (override !== undefined) {
    if (!override || override.includes('\0') || !paths.isAbsolute(override)) {
      throw new LibraryError('invalid', 'payload', {
        detail: 'PROMPT_WIZARD_DATA_DIR must be an absolute path.',
      });
    }
    return override;
  }
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA || paths.join(env.USERPROFILE || home, 'AppData', 'Local');
    if (!base)
      throw new LibraryError('invalid', 'payload', {
        detail: 'LOCALAPPDATA was not found for the library.',
      });
    return paths.join(base, 'Prompt Wizard');
  }
  const userHome = env.HOME || env.USERPROFILE || home;
  if (!userHome)
    throw new LibraryError('invalid', 'payload', {
      detail: 'The home directory was not found for the library.',
    });
  if (platform === 'darwin')
    return paths.join(userHome, 'Library', 'Application Support', 'Prompt Wizard');
  const xdg =
    env.XDG_DATA_HOME && paths.isAbsolute(env.XDG_DATA_HOME)
      ? env.XDG_DATA_HOME
      : paths.join(userHome, '.local', 'share');
  return paths.join(xdg, 'prompt-wizard');
}

export function resolveLibraryFile(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  return path.join(resolveLibraryDirectory(env, platform), libraryFileName);
}
