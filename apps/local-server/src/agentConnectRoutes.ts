import { Hono } from 'hono';
import path from 'node:path';

import { COMFY_START_TIMEOUT_SECONDS } from '../../../packages/shared/src/extensionApi/comfyLauncher';
import type { AgentConnectResponse } from '../../../packages/shared/src/systemContracts';

const SERVER_NAME = 'cozy-studio-mcp';

/**
 * How each agent's own documentation says to add an MCP server, with this installation's paths. No
 * secrets. docs/mcp/contract.md lists the same clients.
 */
export function buildAgentConnect({
  appRoot,
  bunPath,
  platform = process.platform,
}: {
  appRoot: string;
  bunPath: string;
  platform?: NodeJS.Platform;
}): AgentConnectResponse {
  // Forward slashes work in every client on Windows and need no JSON or TOML escaping.
  const portable = (value: string) => value.replaceAll('\\', '/');
  const script = portable(path.join(appRoot, 'scripts', 'studio-mcp.ts'));
  const bun = portable(bunPath);
  const shellWord = (value: string) =>
    /^[\w./:-]+$/.test(value) ? value : `"${value.replace(/(["$`])/g, '\\$1')}"`;
  const json = (value: string) => JSON.stringify(value);
  const command = `${shellWord(bun)} ${shellWord(script)}`;
  const mcpServers = (...extra: string[]) =>
    [
      '{',
      '  "mcpServers": {',
      `    "${SERVER_NAME}": {`,
      [`"type": "stdio"`, `"command": ${json(bun)}`, `"args": [${json(script)}]`, ...extra]
        .map((line) => `      ${line}`)
        .join(',\n'),
      '    }',
      '  }',
      '}',
    ].join('\n');
  // Explorer opens %USERPROFILE%, not ~.
  const home = (file: string) =>
    platform === 'win32' ? `%USERPROFILE%\\${file.replaceAll('/', '\\')}` : `~/${file}`;
  return {
    scriptPath: script,
    bunPath: bun,
    snippets: {
      claude: `claude mcp add --scope user ${SERVER_NAME} -- ${command}`,
      // Its command cannot set the timeout. It must outlast the bridge's longest wait, a ComfyUI start.
      codex: [
        `[mcp_servers.${SERVER_NAME}]`,
        `command = ${json(bun)}`,
        `args = [${json(script)}]`,
        `tool_timeout_sec = ${COMFY_START_TIMEOUT_SECONDS + 30}`,
      ].join('\n'),
      grok: `grok mcp add ${SERVER_NAME} -- ${command}`,
      antigravity: `agy mcp add ${SERVER_NAME} ${command}`,
      cursor: mcpServers(),
      copilot: mcpServers('"tools": ["*"]'),
      opencode: `opencode mcp add ${SERVER_NAME} --global -- ${command}`,
      'claude-desktop': mcpServers(),
      other: mcpServers(),
    },
    files: {
      codex: home('.codex/config.toml'),
      cursor: home('.cursor/mcp.json'),
      copilot: home('.copilot/mcp-config.json'),
      'claude-desktop':
        platform === 'win32'
          ? '%APPDATA%\\Claude\\claude_desktop_config.json'
          : platform === 'darwin'
            ? '~/Library/Application Support/Claude/claude_desktop_config.json'
            : '~/.config/Claude/claude_desktop_config.json',
      other: null,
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
