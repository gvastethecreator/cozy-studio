import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isCustomAcpId } from '../../domain/analysis/providers';
import { parseStrictJson } from '../companion/strictJson';
import { assertVisualExecutable } from './processRunner';
import { resolveLibraryDirectory } from '../local/paths';

export interface AcpAgentConfig {
  id: `acp:${string}`;
  label: string;
  executable: string;
  args: string[];
}

const SHELL_BASENAME =
  /^(?:cmd|command|powershell|pwsh|bash|sh|wsl|cscript|wscript|mshta)(?:\.exe)?$/i;
const MAX_CONFIG_BYTES = 32 * 1024;
const MAX_AGENTS = 8;

export class AcpConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AcpConfigError';
  }
}

const pathFor = (platform: NodeJS.Platform) => (platform === 'win32' ? path.win32 : path.posix);

/** Absolute override, or agents.json under the local data root. A relative override is rejected. */
export const resolveAgentsConfigPath = (
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home = os.homedir(),
): string => {
  const api = pathFor(platform);
  const override = env.PROMPT_WIZARD_AGENTS_FILE;
  if (typeof override === 'string' && override.length > 0) {
    if (override.length > 1024 || override.includes('\0') || !api.isAbsolute(override)) {
      throw new AcpConfigError('PROMPT_WIZARD_AGENTS_FILE debe ser una ruta absoluta válida.');
    }
    return override;
  }
  return api.join(resolveLibraryDirectory(env, platform, home), 'agents.json');
};

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const basename = (executable: string, platform: NodeJS.Platform): string => {
  const parts = (platform === 'win32' ? executable.replaceAll('\\', '/') : executable).split('/');
  return parts.at(-1) ?? '';
};

const assertArg = (value: unknown): string => {
  if (
    typeof value !== 'string' ||
    value.length < 1 ||
    value.length > 120 ||
    /\p{Cc}/u.test(value)
  ) {
    throw new AcpConfigError(
      'Los argumentos del cliente ACP tienen que ser textos explícitos y acotados.',
    );
  }
  const name = value.split(/[\\/]/).at(-1) ?? value;
  if (/\.(?:bat|cmd)$/i.test(name) || SHELL_BASENAME.test(name)) {
    throw new AcpConfigError('Los argumentos del cliente ACP no pueden invocar un shell.');
  }
  return value;
};

export const parseAcpAgentConfig = (
  text: string,
  platform: NodeJS.Platform = process.platform,
): AcpAgentConfig[] => {
  if (Buffer.byteLength(text, 'utf8') > MAX_CONFIG_BYTES)
    throw new AcpConfigError('El archivo de clientes ACP supera el límite.');
  let parsed: unknown;
  try {
    parsed = parseStrictJson(text);
  } catch {
    throw new AcpConfigError('El archivo de clientes ACP no es JSON válido.');
  }
  if (!Array.isArray(parsed) || parsed.length > MAX_AGENTS)
    throw new AcpConfigError('El archivo de clientes ACP debe ser una lista de hasta 8 clientes.');
  const seen = new Set<string>();
  return parsed.map((entry) => {
    if (
      !record(entry) ||
      Object.keys(entry).some((key) => !['id', 'label', 'executable', 'args'].includes(key))
    ) {
      throw new AcpConfigError('Cada cliente ACP admite sólo id, label, executable y args.');
    }
    if (!isCustomAcpId(entry.id) || seen.has(entry.id))
      throw new AcpConfigError('El id ACP debe ser acp:<slug> y no repetirse.');
    seen.add(entry.id);
    if (
      typeof entry.label !== 'string' ||
      !entry.label.trim() ||
      entry.label.length > 80 ||
      /\p{Cc}/u.test(entry.label)
    ) {
      throw new AcpConfigError('La etiqueta del cliente ACP no es válida.');
    }
    if (
      typeof entry.executable !== 'string' ||
      entry.executable.length > 260 ||
      SHELL_BASENAME.test(basename(entry.executable, platform))
    ) {
      throw new AcpConfigError('El ejecutable del cliente ACP tiene que ser nativo, sin shell.');
    }
    try {
      assertVisualExecutable(entry.executable, platform);
    } catch {
      throw new AcpConfigError('El ejecutable del cliente ACP tiene que ser nativo, sin shell.');
    }
    if (!Array.isArray(entry.args) || entry.args.length < 1 || entry.args.length > 8) {
      throw new AcpConfigError(
        'Los argumentos del cliente ACP tienen que ser textos explícitos y acotados.',
      );
    }
    return {
      id: entry.id,
      label: entry.label.trim(),
      executable: entry.executable,
      args: entry.args.map(assertArg),
    };
  });
};

export const loadAcpAgents = async (
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Promise<AcpAgentConfig[]> => {
  const file = resolveAgentsConfigPath(env, platform);
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new AcpConfigError('No se pudo leer el archivo de clientes ACP.');
  }
  return parseAcpAgentConfig(text, platform);
};
