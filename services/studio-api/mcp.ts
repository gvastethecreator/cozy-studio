import { request, StudioApiError } from './http';

/** The client name the status bar shows for calls from browser agents. */
export const WEBMCP_CLIENT = 'webmcp';

/**
 * Calls one Studio MCP tool through the gateway the stdio bridge uses, so Agent access, module
 * checks and validation are the same. A Studio error comes back as data for the agent.
 */
export async function callStudioMcpTool(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  try {
    return await request<unknown>('/api/mcp/call', {
      method: 'POST',
      headers: { 'X-Cozy-Mcp-Client': WEBMCP_CLIENT },
      body: JSON.stringify({ name, arguments: args }),
      signal,
    });
  } catch (error) {
    if (!(error instanceof StudioApiError)) throw error;
    return { ...(error.payload ?? { error: error.message }), status: error.status };
  }
}

interface PageExtensionTool {
  name: string;
  description: string;
  inputSchema: object;
  access: 'read' | 'organize' | 'write';
  webMcp?: true;
  runAction?: string;
}
export async function listPageExtensionTools(signal: AbortSignal) {
  const { tools } = await request<{ tools: PageExtensionTool[] }>('/api/mcp/extension-tools', {
    signal,
  });
  return tools.filter(
    (tool) =>
      (tool.webMcp === true && tool.access !== 'write') ||
      (tool.runAction === 'outputs.capture' && tool.access === 'write'),
  );
}
