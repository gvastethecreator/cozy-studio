import { existsSync } from 'node:fs';
import path from 'node:path';
import { resolveUserHome } from '../../platformHome';

export interface GrokExecutableCandidate {
  path: string;
  source: string;
}

const GROK_EXECUTABLE = process.platform === 'win32' ? 'grok.exe' : 'grok';

function pathCandidates(command: string, source: string, env: NodeJS.ProcessEnv, cwd: string) {
  const pathKey = Object.keys(env).find((key) =>
    process.platform === 'win32' ? key.toUpperCase() === 'PATH' : key === 'PATH',
  );
  const executable =
    process.platform === 'win32' && !path.extname(command) ? `${command}.exe` : command;
  return (pathKey ? (env[pathKey] ?? '') : '')
    .split(path.delimiter)
    .filter(Boolean)
    .map((entry) => {
      const directory = process.platform === 'win32' ? entry.replace(/^"(.*)"$/, '$1') : entry;
      return { path: path.resolve(cwd, directory, executable), source };
    })
    .filter((candidate) => existsSync(candidate.path));
}

export function listGrokExecutableCandidates(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
): GrokExecutableCandidate[] {
  const home = resolveUserHome({ env });
  const configured =
    env.STUDIO_GROK_CLI_PATH?.trim() || env.GROK_CLI_PATH?.trim() || env.GROK_BIN?.trim();
  const source = env.STUDIO_GROK_CLI_PATH?.trim()
    ? 'STUDIO_GROK_CLI_PATH'
    : env.GROK_CLI_PATH?.trim()
      ? 'GROK_CLI_PATH'
      : 'GROK_BIN';
  const candidates: GrokExecutableCandidate[] = [
    ...(configured
      ? path.isAbsolute(configured) || /[\\/]/.test(configured)
        ? [{ path: path.resolve(cwd, configured), source }]
        : pathCandidates(configured, source, env, cwd)
      : []),
    {
      path: path.join(home, '.grok', 'bin', GROK_EXECUTABLE),
      source: 'Grok Build install',
    },
    ...pathCandidates(GROK_EXECUTABLE, 'PATH executable', env, cwd),
  ];
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = process.platform === 'win32' ? candidate.path.toLowerCase() : candidate.path;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function resolveGrokHome(env: NodeJS.ProcessEnv = process.env) {
  const configured = env.GROK_HOME?.trim();
  return configured ? path.resolve(configured) : path.join(resolveUserHome({ env }), '.grok');
}
