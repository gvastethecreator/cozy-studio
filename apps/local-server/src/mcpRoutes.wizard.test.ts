import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPromptWizardServer,
  type PromptWizardServer,
} from '../../../packages/prompt-wizard/server/index';
import { createDefaultEditableStudioSettings } from '../../../packages/shared/src/studioSettings';
import { createMcpRoutes } from './mcpRoutes';

vi.mock('bun:sqlite', async () => ({ Database: (await import('node:sqlite')).DatabaseSync }));

const directories: string[] = [];
const servers: PromptWizardServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  vi.unstubAllEnvs();
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('wizard_ MCP tools', () => {
  it('answer with the right access level over the library the UI shares', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'pw-mcp-'));
    directories.push(directory);
    vi.stubEnv('PROMPT_WIZARD_DATA_DIR', directory);
    const wizard = createPromptWizardServer({ codexExecutable: undefined });
    servers.push(wizard);
    const settings = createDefaultEditableStudioSettings();
    const app = createMcpRoutes({
      readSettings: () => settings,
      request: async () => Response.json({}),
      loadPromptWizardServer: async () => wizard,
    });
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const response = await app.request('/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, arguments: args }),
      });
      return { status: response.status, body: (await response.json()) as Record<string, any> };
    };

    settings.mcpAccess = 'read';
    const status = await call('wizard_status');
    expect(status.status).toBe(200);
    const { libraryId } = status.body;
    expect((await call('wizard_projects', { libraryId, action: 'list' })).body).toEqual({
      projects: [],
    });
    const denied = await call('wizard_create_project', { libraryId, name: 'Estudio' });
    expect(denied.status).toBe(403);
    expect(denied.body).toMatchObject({ access: 'read', required: 'organize' });
    expect((await call('wizard_projects', { libraryId, action: 'list' })).body.projects).toEqual(
      [],
    );

    settings.mcpAccess = 'organize';
    const created = await call('wizard_create_project', { libraryId, name: 'Estudio' });
    expect(created.status).toBe(200);
    const listed = await call('wizard_projects', { libraryId, action: 'list' });
    expect(listed.body.projects).toHaveLength(1);
    // A turned-off module refuses its tools as if they did not exist.
    settings.disabledWorkflowModules = ['prompt-wizard'];
    const off = await call('wizard_status');
    expect(off.status).toBe(404);
    expect(off.body).toMatchObject({ code: 'workflow_module_disabled', moduleId: 'prompt-wizard' });
    settings.disabledWorkflowModules = [];

    const wrong = await call('wizard_create_project', {
      libraryId: crypto.randomUUID(),
      name: 'Otra',
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toMatch(/libraryId/);
    expect((await call('wizard_projects', { action: 'list' })).status).toBe(400);
  });
});
