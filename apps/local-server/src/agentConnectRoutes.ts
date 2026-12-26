import { Hono } from 'hono';
import path from 'node:path';

import type { AgentConnectResponse } from '../../../packages/shared/src/systemContracts';

const SERVER_NAME = 'cozy-studio-mcp';

/** Registration snippets from docs/mcp/contract.md, with this installation's paths. No secrets. */
export function buildAgentConnect({
  appRoot,
  bunPath,
}: {
  appRoot: string;
  bunPath: string;
}): AgentConnectResponse {
  // Forward slashes work in every client on Windows and need no JSON or TOML escaping.
  const portable = (value: string) => value.replaceAll('\\', '/');
  const script = portable(path.join(appRoot, 'scripts', 'studio-mcp.ts'));
  const bun = portable(bunPath);
  const shellWord = (value: string) =>
    /^[\w./:-]+$/.test(value) ? value : `"${value.replace(/(["$`])/g, '\\$1')}"`;
  const json = (value: string) => JSON.stringify(value);
  return {
    scriptPath: script,
    bunPath: bun,
    snippets: {
      claude: `claude mcp add --scope user ${SERVER_NAME} -- ${shellWord(bun)} ${shellWord(script)}`,
      codex: [
        '# ~/.codex/config.toml',
        `[mcp_servers.${SERVER_NAME}]`,
        `command = ${json(bun)}`,
        `args = [${json(script)}]`,
        'tool_timeout_sec = 150',
      ].join('\n'),
      cursor: JSON.stringify(
        { mcpServers: { [SERVER_NAME]: { type: 'stdio', command: bun, args: [script] } } },
        null,
        2,
      ),
      antigravity: `agy mcp add ${SERVER_NAME} ${shellWord(bun)} ${shellWord(script)}`,
    },
  };
}

export function createAgentConnectRoutes({
  appRoot = path.resolve(import.meta.dirname, '../../..'),
  bunPath = process.execPath,
}: { appRoot?: string; bunPath?: string } = {}) {
  const routes = new Hono();
  routes.get('/connect', (c) => c.json(buildAgentConnect({ appRoot, bunPath })));
  return routes;
}
