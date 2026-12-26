import { projectAntigravityUsage } from '../../../packages/shared/src/providerUsage';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { parseCodeExtensionManifest } from '../../../packages/shared/src/extensionApi/manifest';
import { compileWorkflowParamsSchema } from '../../../packages/shared/src/extensionApi/workflows';
import fixture from '../test-fixtures/extensions/example.fixture-workflow/extension.json';
import posterSchema from '../test-fixtures/extensions/example.fixture-workflow/schemas/poster.params.json';
import type { ExtensionWorkflowListing } from './extensions/host/extensionHost';
import { ExtensionHostError } from './extensions/host/supervisor';
import { Hono } from 'hono';
import catalog from '../../../packages/shared/src/styles/intentional-v1/catalog.fixture.json';
import { createGenerationTaskSpec } from '../../../packages/shared/src/generationContracts';
import { summarizeJobBatch } from '../../../packages/shared/src/jobBatches';
import { createDefaultEditableStudioSettings } from '../../../packages/shared/src/studioSettings';
import type { CreateJobRequest, Job, JobStatus } from '../../../packages/shared/src/types';
import { countCombinations } from '../../../packages/shared/src/wildcards/resolve';
import { createMcpRoutes } from './mcpRoutes';
import { applyWildcards } from './wildcards/applyWildcards';

const headshot = catalog.find(({ id }) => id === 'SPXA-001')!;
const runtimePack = {
  id: headshot.packId,
  name: headshot.packName,
  description: '',
  presets: [
    {
      id: headshot.id,
      name: headshot.name,
      category: 'Portrait',
      style: headshot.snapshot.dna,
      intentional: { policy: headshot.snapshot.policy, presetVersion: headshot.snapshot.version },
    },
  ],
};
const chatgptUsage = { state: 'window', windowPercentLeft: 62, creditPolicy: 'ask' };
const measuredCost = {
  imageModel: 'gpt-image-2',
  jobs: 42,
  lastMeasuredAt: '2026-12-01T10:00:00.000Z',
  credits: 48.4,
  images: 40,
  perImage: 1.21,
  exactJobs: 30,
  sharedJobs: 12,
  unknownJobs: 0,
};
const chatgptUsageStatus = {
  providerId: 'chatgpt',
  state: 'window',
  percentLeft: 62,
  detail: { ...chatgptUsage, creditCost: [measuredCost] },
};
const styleExtension = {
  id: 'cozy.fixture',
  kind: 'style-pack',
  files: { runtime: 'runtime pack.json' },
  stylePack: { id: headshot.packId },
};

describe('Studio MCP boundary', () => {
  it('captures Nano Banana 3 model, output options and a distinct mask through normal intake', async () => {
    const settings = createDefaultEditableStudioSettings();
    settings.mcpAccess = 'write';
    let request: unknown;
    const app = createMcpRoutes({
      readSettings: () => settings,
      request: async (path, init) => {
        if (path === '/api/workspaces/default')
          return Response.json({ id: 'default', name: 'Default' });
        if (
          path === '/api/catalog/base' ||
          path === '/api/catalog/mask' ||
          path === '/api/catalog/ref'
        ) {
          const id = path.split('/').at(-1)!;
          return Response.json({ id, mimeType: 'image/png', filePath: `/managed/${id}.png` });
        }
        if (path === '/api/jobs/batches') {
          request = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
          return Response.json({ ok: true });
        }
        return Response.json({}, { status: 404 });
      },
    });
    const input = {
      requestId: 'batch-nb3-mask',
      task: 'image_edit',
      prompt: 'Recolor only this area',
      workspaceId: 'default',
      tags: ['edit'],
      collection: null,
      providerId: 'google',
      model: 'gemini-nano-banana-3',
      referenceIds: ['base'],
      maskReferenceId: 'mask',
      imageSize: '8K',
      outputBackground: 'transparent',
      googleOptions: { thinkingLevel: 'high' },
    };
    const call = (args: unknown) =>
      app.request('/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'studio_generate', arguments: args }),
      });
    expect((await call({ ...input, model: 'gemini-nano-banana-2.1' })).status).toBe(400);
    expect(
      (
        await call({
          ...input,
          providerId: 'openai',
          model: undefined,
          googleOptions: undefined,
          imageSize: undefined,
          outputBackground: undefined,
          referenceIds: ['base', 'ref'],
        })
      ).status,
    ).toBe(200);
    expect(request).toMatchObject({
      items: [
        { sourceSpec: { assets: [{ role: 'input' }, { role: 'reference' }, { role: 'mask' }] } },
      ],
    });
    const edit = {
      ...input,
      providerId: 'neon',
      model: 'gemini-nano-banana-2-1',
      referenceIds: ['base', 'ref'],
      maskReferenceId: undefined,
      googleOptions: undefined,
      outputBackground: undefined,
      imageSize: '1K',
    };
    expect((await call(edit)).status).toBe(200);
    expect(request).toMatchObject({
      items: [
        {
          sourceSpec: {
            assets: [{ role: 'input' }, { role: 'reference' }],
            quality: { referenceRoles: [{ role: 'input' }, { role: 'reference' }] },
          },
        },
      ],
    });
    request = null;
    const blocked = await call({
      ...edit,
      referenceIds: Array.from({ length: 15 }, (_, index) => `ref-${index}`),
    });
    expect(blocked.status).toBe(400);
    expect(await blocked.text()).toContain('Choose gpt-image-2.');
    expect(request).toBeNull();
    const portrait = { ...edit, model: 'gpt-image-2', aspectRatio: '3:4' };
    expect((await call({ ...portrait, aspectRatio: '1:8' })).status).toBe(400);
    expect((await call(portrait)).status).toBe(200);
    expect(request).toMatchObject({
      items: [{ sourceSpec: { output: { aspectRatio: '3:4', imageSize: '1K' } } }],
    });
    expect((await call(input)).status).toBe(200);
    expect(request).toMatchObject({
      items: [
        {
          execution: {
            model: 'gemini-nano-banana-3',
            providerOptions: { google: { thinkingLevel: 'high' } },
          },
          sourceSpec: {
            output: { imageSize: '8K', background: 'transparent' },
            assets: [
              { role: 'input', localPath: '/managed/base.png' },
              { role: 'mask', localPath: '/managed/mask.png' },
            ],
          },
        },
      ],
    });
  });

  it('supports Antigravity model/effort overrides and exposes Google/Antigravity capabilities in MCP', async () => {
    const settings = createDefaultEditableStudioSettings();
    settings.mcpAccess = 'write';
    let submitted: unknown;
    const antigravityUsage = {
      available: true,
      checkedAt: '2026-12-08T20:00:00.000Z',
      tightestPercentLeft: 98.7,
      tightestWindowLabel: '5h',
      resetsAt: 1796791891,
      buckets: [
        {
          id: 'gemini-5h',
          label: '5h',
          window: '5h',
          remainingPercent: 98.7,
          resetTime: '2026-12-09T04:51:31Z',
        },
      ],
      remainingCredits: 0,
      upgradeUri: null,
      error: null,
    };
    const app = createMcpRoutes({
      readSettings: () => settings,
      request: async (path, init) => {
        if (path === '/api/workspaces/default')
          return Response.json({ id: 'default', name: 'Default' });
        if (path === '/api/providers') {
          return Response.json({
            providers: [
              {
                providerId: 'antigravity',
                label: 'Antigravity',
                runtimeKind: 'agent_cli',
                status: 'active',
                isDefault: false,
                hasAdapter: true,
                canExecute: true,
                secretState: 'not_required',
                subscriptionAuthState: 'not_applicable',
                detail: 'Ready',
              },
            ],
          });
        }
        if (path === '/api/providers/preflight') {
          return Response.json({
            providers: [
              {
                providerId: 'antigravity',
                runtimeKind: 'agent_cli',
                secretState: 'not_required',
                secretSource: null,
                localRuntimeState: 'configured',
                localRuntimeSource: 'agy',
                canAttemptExecution: true,
                diagnostics: ['Ready'],
                availableModels: ['gemini-4-hydrogen-low', 'gemini-4-carbon-low'],
                availableModelOptions: [
                  { id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low)' },
                  { id: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (Low)' },
                ],
                defaultModel: 'gemini-4-hydrogen-low',
                cliVersion: '1.5.26',
              },
            ],
          });
        }
        if (path === '/api/providers/antigravity/usage')
          return Response.json(projectAntigravityUsage(antigravityUsage));
        if (path === '/api/jobs/batches/plan') {
          const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
          const [item] = body.items;
          return Response.json({
            items: [
              {
                providerId: item.providerId,
                kind: item.kind,
                recipeId: 'default',
                prompt: item.prompt,
                model: item.execution?.model ?? 'gemini-4-hydrogen-low',
              },
            ],
          });
        }
        if (path === '/api/jobs/batches') {
          submitted = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
          return Response.json({ ok: true });
        }
        return Response.json({}, { status: 404 });
      },
    });
    const call = (name: string, args: unknown = {}) =>
      app.request('/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, arguments: args }),
      });

    const providersRes = await call('studio_providers');
    expect(providersRes.status).toBe(200);
    expect(await providersRes.json()).toMatchObject({
      providers: [
        {
          providerId: 'antigravity',
          defaultModel: 'gemini-4-hydrogen-low',
          cliVersion: '1.5.26',
          availableModels: ['gemini-4-hydrogen-low', 'gemini-4-carbon-low'],
          usage: { providerId: 'antigravity', state: 'window', percentLeft: 98.7 },
        },
      ],
      googleModels: expect.arrayContaining([
        expect.objectContaining({
          id: 'gemini-nano-banana-3',
          supportsHardMask: true,
          supportsPerceptionMaps: true,
          supportsUpscale: true,
          supportsSvgLayering: true,
        }),
      ]),
    });

    const planRes = await call('studio_plan_generation', {
      prompt: 'A brass astrolabe',
      workspaceId: 'default',
      tags: ['study'],
      collection: null,
      providerId: 'antigravity',
      model: 'gemini-4-carbon-low',
      antigravityOptions: { reasoningEffort: 'xhigh' },
    });
    expect(planRes.status).toBe(200);
    expect(await planRes.json()).toMatchObject({
      ready: true,
      providerId: 'antigravity',
      model: 'gemini-4-carbon-low',
      antigravityOptions: { reasoningEffort: 'xhigh' },
      usage: { providerId: 'antigravity', detail: { available: true, tightestPercentLeft: 98.7 } },
    });

    const badOpts = await call('studio_generate', {
      requestId: 'batch-bad-agy-opts',
      prompt: 'A brass astrolabe',
      workspaceId: 'default',
      tags: ['study'],
      collection: null,
      providerId: 'chatgpt',
      providerOptions: { antigravity: { reasoningEffort: 'low' } },
    });
    expect(badOpts.status).toBe(400);

    const genRes = await call('studio_generate', {
      requestId: 'batch-agy-override',
      prompt: 'A brass astrolabe',
      workspaceId: 'default',
      tags: ['study'],
      collection: null,
      providerId: 'antigravity',
      model: 'gemini-4-hydrogen-low',
      providerOptions: { antigravity: { reasoningEffort: 'medium' } },
    });
    expect(genRes.status).toBe(200);
    expect(submitted).toMatchObject({
      items: [
        {
          providerId: 'antigravity',
          execution: { model: 'gemini-4-hydrogen-low', reasoningEffort: 'medium' },
        },
      ],
    });
  });

  it('saves smart collections with organize access and refuses manual name collisions', async () => {
    const settings = createDefaultEditableStudioSettings();
    const collections: {
      id: string;
      name: string;
      kind: 'manual' | 'smart';
      rule?: unknown;
      imageCount: number;
      emoji?: string | null;
    }[] = [{ id: 'manual', name: 'Manual', kind: 'manual', imageCount: 1 }];
    const writes: string[] = [];
    const app = createMcpRoutes({
      readSettings: () => settings,
      request: async (path, init) => {
        if (!init?.method) return Response.json(collections);
        writes.push(init.method);
        const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}');
        if (init.method === 'POST') {
          const created = { ...body, id: 'smart', kind: 'smart' as const, imageCount: 2 };
          collections.push(created);
          return Response.json(created, { status: 201 });
        }
        const saved = collections.find((item) => path.endsWith(`/${item.id}`))!;
        Object.assign(saved, body);
        return Response.json(saved);
      },
    });
    const call = (args: unknown) =>
      app.request('/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'studio_save_smart_collection', arguments: args }),
      });
    const input = {
      workspaceId: 'default',
      name: 'Live picks',
      emoji: '⭐',
      rule: { favorite: true, withinDays: 30 },
    };
    expect((await call(input)).status).toBe(403);
    settings.mcpAccess = 'organize';
    expect(await (await call(input)).json()).toEqual({
      id: 'smart',
      name: 'Live picks',
      created: true,
      imageCount: 2,
      rule: input.rule,
    });
    expect(
      await (await call({ ...input, name: 'live picks', rule: { q: '#pick' } })).json(),
    ).toMatchObject({ id: 'smart', created: false, rule: { q: '#pick' } });
    expect(writes).toEqual(['POST', 'PATCH']);
    expect((await call({ ...input, name: 'manual' })).status).toBe(400);
    for (const rule of [{}, { unsupported: true }, { withinDays: 0 }])
      expect((await call({ ...input, rule })).status).toBe(400);
    expect(writes).toEqual(['POST', 'PATCH']);
    expect(collections[0]).toEqual({ id: 'manual', name: 'Manual', kind: 'manual', imageCount: 1 });
  });

  it('enforces live access, validates arguments and routes generation through persistent intake', async () => {
    const settings = createDefaultEditableStudioSettings();
    const requests: { path: string; body: unknown }[] = [];
    const workspaces = [{ id: 'default', name: 'Default' }];
    const images: Record<string, object> = {
      'reference-1': {
        id: 'reference-1',
        workspaceId: null,
        tags: [],
        isDeleted: false,
        filePath: '/managed/reference.png',
      },
    };
    const collections: object[] = [];
    const operationId = 'organize-00000000-0000-0000-0000-000000000001';
    const recentChanges = [
      {
        operationId,
        source: 'agent',
        createdAt: '2026-11-02',
        undoneAt: null,
        counts: { tagsAdded: { pick: 1 }, tagsRemoved: {}, collection: null, removedFrom: null },
      },
    ];
    const organized = {
      operationId,
      workspaceId: 'default',
      imageCount: 2,
      tags: { added: { pick: ['image-1'] }, removed: {} },
      collection: {
        id: 'collection-1',
        name: 'Picks',
        created: true,
        imageCount: 2,
        addedImageIds: ['image-1', 'image-2'],
      },
      removedFrom: null,
    };
    let workspacesDown = false;
    let runtimeBody = JSON.stringify(runtimePack);
    const parsed = parseCodeExtensionManifest(fixture);
    if (!parsed.ok) throw new Error(parsed.issues.join(', '));
    const [poster, sketch] = parsed.manifest.code.contributes!.workflows!;
    sketch.aliases = ['fixture-outline'];
    sketch.views = [{ mode: 'outline', alias: 'fixture-outline', labels: sketch.labels }];
    const owner = {
      extensionId: fixture.id,
      extensionTitle: fixture.title,
      version: fixture.version,
    };
    const disabled = { ...owner, enabled: false, reason: 'is off', workflow: poster };
    const installed: ExtensionWorkflowListing[] = [
      disabled,
      { ...owner, enabled: true, reason: null, workflow: sketch },
    ];
    const buildWorkflowSpec = vi.fn();
    const workflowSchema = vi.fn(async () => ({
      json: posterSchema,
      schema: compileWorkflowParamsSchema(posterSchema)!,
    }));
    const jobsSummary = {
      counts: { queued: 2, running: 1, needs_review: 0 },
      active: [{ batchId: 'batch-1', jobId: 'job-3', counts: { queued: 2, running: 1 } }],
      recentFailures: [],
      reviewGroups: 0,
    };
    const app = new Hono().route(
      '/api/mcp',
      createMcpRoutes({
        readSettings: () => settings,
        extensionHost: {
          listWorkflows: async () => installed,
          workflowSchema,
          buildWorkflowSpec,
          findWorkflow: vi.fn(),
          listTools: vi.fn(),
          findTool: vi.fn(),
          callTool: vi.fn(),
          isCodeExtension: vi.fn(),
        },
        request: async (path, init) => {
          const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
          requests.push({ path, body });
          if (path === '/api/updates')
            return Response.json({
              source: 'release',
              channel: 'releases',
              currentVersion: '0.1.1',
              latestVersion: '0.1.2',
              latestCommit: 'a'.repeat(64),
              behind: 1,
              canUpdate: true,
            });
          const catalogImage = images[path.slice('/api/catalog/'.length)];
          if (path.startsWith('/api/catalog/') && catalogImage && !init?.method)
            return Response.json(catalogImage);
          if (path === '/api/catalog/collections?workspace_id=default')
            return Response.json(collections);
          if (path === `/api/catalog/commands/organize/${operationId}/undo`)
            return Response.json({ operationId, alreadyUndone: false });
          if (path === '/api/catalog/commands/organize/history?workspace_id=default')
            return Response.json(recentChanges);
          if (path === '/api/catalog/commands/organize') {
            if (body.imageIds.includes('foreign'))
              return Response.json(
                { error: 'Every image must be live and in workspaceId.', imageIds: ['foreign'] },
                { status: 400 },
              );
            collections.splice(0, 1, {
              id: 'collection-1',
              workspaceId: 'default',
              name: body.addToCollection,
              emoji: null,
              kind: 'manual',
              imageCount: 2,
            });
            return Response.json(organized);
          }
          if (path === '/api/jobs/summary') return Response.json(jobsSummary);
          if (path === '/api/catalog/unorganized-counts')
            return Response.json([
              ...workspaces.map(({ id }) => ({ workspaceId: id, count: 3 })),
              { workspaceId: 'unlisted', count: 9 },
            ]);
          if (path.startsWith('/api/catalog?')) return Response.json({ images: [], total: 3 });
          if (path === '/api/workspaces')
            return init?.method === 'POST'
              ? Response.json(workspaces[workspaces.push(body) - 1], { status: 201 })
              : Response.json(workspacesDown ? { error: 'Unavailable' } : workspaces, {
                  status: workspacesDown ? 500 : 200,
                });
          if (path === '/api/jobs/batches/batch-mcp-named/summary' && workspaces.length > 1)
            return Response.json({ workspaceId: workspaces[1]!.id });
          if (path === '/api/workspaces/default/recent-styles')
            return Response.json({
              styles:
                init?.method === 'DELETE'
                  ? []
                  : [
                      { packId: 'example.missing', presetId: 'missing' },
                      { packId: headshot.packId, presetId: headshot.id },
                    ],
            });
          if (path.startsWith('/api/workspaces/')) {
            const workspace = workspaces.find(({ id }) => path.endsWith(`/${id}`));
            return Response.json(workspace ?? { error: 'Workspace not found' }, {
              status: workspace ? 200 : 404,
            });
          }
          if (path === '/api/catalog/tags?workspace_id=default')
            return Response.json([
              { name: 'cover', color: null, imageCount: 2, lastUsedAt: '2026-11-01' },
            ]);
          if (path === '/api/extensions') return Response.json({ extensions: [styleExtension] });
          if (path === '/api/extensions/cozy.fixture/files/runtime%20pack.json')
            return new Response(runtimeBody);
          if (path === '/api/providers/chatgpt/usage') return Response.json(chatgptUsageStatus);
          if (path === '/api/wildcards/resolve')
            return Response.json({
              combinations: {
                ...countCombinations(body.prompt, { lookup: () => null }),
                limit: 16,
              },
            });
          if (body?.items?.[0]?.wildcards?.mode === 'everyCombination') {
            const items = body.items.map((item: CreateJobRequest, index: number) => {
              const result = applyWildcards(item, {
                reader: { lookup: () => null, isKnownPath: () => false },
                seed: item.wildcards!.seed!,
                index,
                batchSize: body.items.length,
                preview: path === '/api/jobs/batches/plan',
              });
              if (!result.ok) throw new Error(String(result.error.body.error));
              const prompt = result.request.prompt;
              return {
                providerId: item.providerId,
                prompt,
                wildcards: { ...result.wildcards, resolvedPrompt: prompt },
              };
            });
            return Response.json({ items });
          }
          if (path === '/api/jobs/batches/plan') {
            const [item] = body.items;
            return body.items.length === 1 && item.providerId === 'chatgpt'
              ? Response.json({
                  items: [
                    { ...item, recipeId: 'styles', prompt: 'Planned prompt', model: 'gpt-image-2' },
                  ],
                })
              : Response.json(
                  { error: 'Not ready', code: 'provider_unavailable' },
                  { status: 400 },
                );
          }
          return Response.json({ ok: true });
        },
      }),
    );
    const call = (name: string, args = {}) =>
      app.request('/api/mcp/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, arguments: args }),
      });
    const input = {
      requestId: 'batch-mcp-test',
      prompt: 'A quiet forest',
      task: 'image_edit',
      count: 2,
      referenceIds: ['reference-1'],
      workspaceId: 'default',
      tags: ['#Cover', 'cover', 'forest'],
      collection: 'Covers',
    };
    const denied = await call('studio_generate', input);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({
      error:
        'This tool needs Full control access. Agent access is Read only. Ask the user to change Agent access (MCP) in Studio Settings > Agents. Do not work around this with HTTP calls.',
      access: 'read',
      required: 'write',
    });
    expect((await call('studio_cancel', { jobId: 'job-1' })).status).toBe(403);
    // studio_image reads a file outside the Library only inside Allowed import folders.
    const beforeInspect = requests.length;
    expect((await call('studio_image', { path: 'C:/outside/image.png' })).status).toBe(400);
    expect(requests).toHaveLength(beforeInspect);
    const organize = {
      workspaceId: 'default',
      imageIds: ['image-1', 'image-2'],
      addTags: ['#Pick'],
      addToCollection: 'Picks',
    };
    expect(await (await call('studio_organize_images', organize)).json()).toMatchObject({
      access: 'read',
      required: 'organize',
    });
    expect(requests).toHaveLength(0);
    expect((await call('studio_recipes')).status).toBe(200);
    settings.mcpAccess = 'organize';
    expect((await call('studio_recipes')).status).toBe(200);
    const organizeDenied = await call('studio_generate', input);
    expect(organizeDenied.status).toBe(403);
    expect(await organizeDenied.json()).toMatchObject({ access: 'organize', required: 'write' });
    expect(requests).toHaveLength(0);
    settings.mcpAccess = 'write';
    expect((await call('studio_generate', { ...input, localPath: '/secret' })).status).toBe(400);
    expect(
      (await call('studio_extension_json', { extensionId: 'test', path: '../secret.json' })).status,
    ).toBe(400);
    const missing = await call('studio_generate', {
      ...input,
      recipeId: 'example.fixture-workflow/missing',
    });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ code: 'workflow_unavailable' });
    const { workspaceId: _workspaceId, ...withoutWorkspace } = input;
    const { tags: _tags, ...withoutTags } = input;
    for (const rejected of [
      withoutTags,
      withoutWorkspace,
      { ...input, workspaceName: 'Comic' },
      { ...input, workspaceId: 'missing' },
      { ...input, recipeId: sketch.recipeId },
      { ...input, recipeParams: { selectedStyles: [] } },
    ])
      expect((await call('studio_generate', rejected)).status).toBe(400);
    expect(requests.some(({ path }) => path === '/api/jobs/batches')).toBe(false);
    expect((await call('studio_generate', input)).status).toBe(200);
    const accepted = requests.at(-1);
    expect(accepted?.path).toBe('/api/jobs/batches');
    const filed = {
      workspaceId: 'default',
      sourceSpec: {
        metadata: { libraryOrganization: { tags: ['cover', 'forest'], collection: 'Covers' } },
      },
    };
    expect(accepted?.body).toMatchObject({
      requestId: input.requestId,
      items: [
        {
          providerId: 'chatgpt',
          kind: 'image_edit',
          ...filed,
          sourceSpec: { ...filed.sourceSpec, assets: [{ localPath: '/managed/reference.png' }] },
        },
        { providerId: 'chatgpt', kind: 'image_edit', ...filed },
      ],
    });
    await call('studio_generate', input);
    expect(requests.at(-1)).toEqual(accepted);

    // A new workspace gets an id derived from its name, so a replay sends the same batch.
    const named = {
      ...withoutWorkspace,
      requestId: 'batch-mcp-named',
      workspaceName: 'Comic Book',
    };
    const namedId = `ws-${createHash('sha256').update('comic book').digest('hex').slice(0, 12)}`;
    await call('studio_generate', named);
    const namedBatch = requests.at(-1);
    await call('studio_generate', named);
    expect(requests.at(-1)).toEqual(namedBatch);
    expect(requests.filter(({ path, body }) => path === '/api/workspaces' && body)).toHaveLength(1);
    expect(workspaces.at(-1)).toEqual({ id: namedId, name: 'Comic Book' });
    expect(namedBatch?.body).toMatchObject({ items: [{ workspaceId: namedId }, {}] });
    // Without the workspace list, a name never becomes a second workspace.
    workspacesDown = true;
    expect((await call('studio_generate', { ...named, workspaceName: 'Default' })).status).toBe(
      400,
    );
    workspacesDown = false;
    expect(requests.filter(({ path, body }) => path === '/api/workspaces' && body)).toHaveLength(1);

    // A rename frees the name for a new project, even though the first one keeps its id.
    workspaces.at(-1)!.name = 'Archive';
    const created = await (await call('studio_create_workspace', { name: 'Comic Book' })).json();
    expect(created).toMatchObject({ created: true, workspace: { name: 'Comic Book' } });
    expect(created.workspace.id).not.toBe(namedId);
    await call('studio_generate', { ...named, requestId: 'batch-mcp-new' });
    expect(requests.at(-1)?.body).toMatchObject({
      items: [{ workspaceId: created.workspace.id }, {}],
    });

    await call('studio_generate', named);
    expect(requests.at(-1)).toEqual(namedBatch);

    // styles compile on the server as in the Studio UI; model applies to this call only.
    const styles = [{ packId: headshot.packId, presetId: headshot.id }];
    const styled = {
      ...input,
      requestId: 'batch-mcp-styled',
      task: 'image_generate',
      referenceIds: [],
      styles,
      styleMode: 'generate',
      model: 'gpt-image-2',
    };
    for (const intentionalStylesV1 of [true, false]) {
      settings.intentionalStylesV1 = intentionalStylesV1;
      expect((await call('studio_generate', styled)).status).toBe(200);
      expect(requests.at(-1)?.body).toMatchObject({
        items: [
          {
            execution: { providerOptions: { chatgpt: { imageModel: 'gpt-image-2' } } },
            sourceSpec: {
              recipeId: 'styles',
              recipeParams: intentionalStylesV1
                ? { compilerVersion: expect.stringMatching(/^intentional-styles\//) }
                : { mode: 'DIRECT_STYLE_SYNTHESIS', selectedStyles: [{ presetId: headshot.id }] },
            },
          },
          {},
        ],
      });
    }
    installed.push({ ...disabled, enabled: true, reason: null });
    const batchesBefore = requests.filter(({ path }) => path === '/api/jobs/batches').length;
    for (const [rejected, error] of [
      [{ ...styled, styles: [{ ...styles[0], presetId: 'missing' }] }, 'is not installed'],
      [{ ...styled, recipeId: poster.recipeId }, 'styles uses the styles workflow'],
      [{ ...styled, model: 'gpt-image-9' }, 'Unknown ChatGPT image model'],
      [{ ...styled, providerId: 'grok' }, 'This provider uses its Settings default model'],
    ] as const) {
      const response = await call('studio_generate', rejected);
      expect(response.status).toBe(400);
      expect((await response.json()).error).toContain(error);
    }
    expect(requests.filter(({ path }) => path === '/api/jobs/batches')).toHaveLength(batchesBefore);

    installed.pop();
    // A plan runs at Read only and never queues a batch or creates a workspace.
    settings.mcpAccess = 'read';
    const {
      requestId: _requestId,
      workspaceId: _id,
      ...planInput
    } = {
      ...styled,
      workspaceName: 'Poster Run',
      tags: ['#Poster'],
    };
    const planStart = requests.length;
    expect(await (await call('studio_plan_generation', planInput)).json()).toEqual({
      ready: true,
      jobCount: 2,
      providerId: 'chatgpt',
      model: 'gpt-image-2',
      imageInputs: { maxInputImages: 16, mask: 'prompt-guided' },
      task: 'image_generate',
      recipeId: 'styles',
      workspace: {
        id: `ws-${createHash('sha256').update('poster run').digest('hex').slice(0, 12)}`,
        name: 'Poster Run',
        willCreate: true,
      },
      filing: { tags: ['poster'], collection: { name: 'Covers', exists: false } },
      usage: chatgptUsageStatus,
      // Two images at the measured 1.21 credits per image of the planned model.
      creditEstimate: {
        imageModel: 'gpt-image-2',
        creditsPerImage: 1.21,
        credits: 2.42,
        measuredImages: 40,
        appliesWhen: 'The ChatGPT usage window is used up and jobs spend credits.',
      },
      providerPrompt: 'Planned prompt',
      promptChars: 14,
      styles: { compiler: 'legacy', mode: 'preserve', issues: [] },
    });
    const { model: _model, ...unplannable } = { ...planInput, providerId: 'dry_run' };
    expect(await (await call('studio_plan_generation', unplannable)).json()).toEqual({
      ready: false,
      blocker: { error: 'Not ready', code: 'provider_unavailable' },
    });
    const planned = requests.slice(planStart);
    expect(planned.filter(({ path }) => path === '/api/jobs/batches/plan')).toHaveLength(2);
    expect(planned.some(({ path }) => path === '/api/jobs/batches')).toBe(false);
    expect(planned.some(({ path, body }) => path === '/api/workspaces' && body)).toBe(false);

    const combinations = {
      ...unplannable,
      workspaceName: 'Default',
      prompt: '{sol|luna}',
      count: 1,
      wildcards: { mode: 'everyCombination', seed: 0 },
    };
    const preview = await (await call('studio_plan_generation', combinations)).json();
    expect(preview).toMatchObject({
      ready: true,
      jobCount: 2,
      wildcards: {
        seed: 0,
        confirmJobs: 2,
        jobs: [{ resolvedPrompt: 'sol' }, { resolvedPrompt: 'luna' }],
      },
    });
    expect(preview).not.toHaveProperty('creditEstimate');
    expect(requests.find(({ path }) => path === '/api/wildcards/resolve')?.body).toMatchObject({
      context: { packIds: [headshot.packId], presetIds: [`${headshot.packId}/${headshot.id}`] },
    });
    settings.mcpAccess = 'write';
    const generate = { ...combinations, requestId: 'batch-combinations' };
    expect(await (await call('studio_generate', generate)).json()).toMatchObject({
      code: 'wildcard_unconfirmed',
      jobs: 2,
    });
    const sent = await call('studio_generate', {
      ...generate,
      wildcards: { ...generate.wildcards, confirmJobs: preview.jobCount },
    });
    expect(await sent.json()).toMatchObject({ items: [{ prompt: 'sol' }, { prompt: 'luna' }] });
    settings.mcpAccess = 'read';

    const recipeId = poster.recipeId;
    const plan = {
      prompt: 'A poster',
      recipeId,
      workspaceId: 'default',
      tags: [],
      collection: null,
    };
    const summaries = await (await call('studio_recipes', { q: fixture.id })).json();
    expect(summaries.recipes).toMatchObject([
      {
        id: recipeId,
        extensionId: fixture.id,
        version: fixture.version,
        enabled: false,
        mcp: 'generate',
        maxReferences: 1,
      },
      { id: sketch.recipeId, enabled: true, mcp: 'ui-only', maxReferences: 0 },
    ]);
    expect(workflowSchema).not.toHaveBeenCalled();
    const details = await (await call('studio_recipes', { id: recipeId })).json();
    expect(details).toMatchObject({
      enabled: false,
      hint: expect.stringContaining('Settings > Extensions'),
      parameters: posterSchema,
      defaultParams: { mood: 'calm', columns: 1 },
      paramsVersion: 1,
    });
    const start = requests.length;
    expect(await (await call('studio_plan_generation', plan)).json()).toMatchObject({
      code: 'workflow_unavailable',
    });
    expect(
      (await call('studio_plan_generation', { ...plan, recipeId: sketch.recipeId })).status,
    ).toBe(400);
    installed.push({ ...disabled, extensionId: 'example.owner', reason: null, enabled: true });
    expect((await (await call('studio_recipes', { q: recipeId })).json()).recipes).toMatchObject([
      { id: recipeId, extensionId: 'example.owner', enabled: true },
    ]);
    expect(
      await (
        await call('studio_plan_generation', { ...plan, recipeParams: { columns: 5 } })
      ).json(),
    ).toMatchObject({ code: 'workflow_params_invalid' });
    const generatePoster = { ...plan, requestId: 'batch-fixture-poster' };
    expect((await call('studio_generate', generatePoster)).status).toBe(403);
    expect(buildWorkflowSpec).not.toHaveBeenCalled();
    settings.mcpAccess = 'write';
    buildWorkflowSpec.mockResolvedValueOnce({ providerId: 'unexpected' });
    expect(await (await call('studio_generate', generatePoster)).json()).toMatchObject({
      code: 'workflow_spec_invalid',
    });
    buildWorkflowSpec.mockRejectedValueOnce(
      new ExtensionHostError('deadline_exceeded', 'Timeout', 504),
    );
    expect(await (await call('studio_generate', generatePoster)).json()).toMatchObject({
      code: 'deadline_exceeded',
    });
    expect(requests).toHaveLength(start);
    settings.mcpAccess = 'read';
    buildWorkflowSpec.mockResolvedValueOnce({
      task: 'image_generate',
      prompt: plan.prompt,
      directives: {
        protocol: 'recipe-provider-directives/v1',
        recipeId,
        title: 'Poster',
        sections: [],
      },
    });
    expect(await (await call('studio_plan_generation', plan)).json()).toMatchObject({
      ready: true,
    });
    expect(
      requests
        .slice(start)
        .filter(({ path }) => path.startsWith('/api/jobs/'))
        .map(({ path }) => path),
    ).toEqual(['/api/jobs/batches/plan']);

    installed.pop();
    const { recipes } = await (await call('studio_recipes')).json();
    expect(recipes.find(({ id }: { id: string }) => id === sketch.recipeId)).toMatchObject({
      enabled: true,
      aliases: ['fixture-outline'],
      mcp: 'ui-only',
    });
    expect(recipes.find(({ id }: { id: string }) => id === poster.recipeId)).toMatchObject({
      enabled: false,
    });
    expect(recipes.find(({ id }: { id: string }) => id === 'styles')).not.toHaveProperty('enabled');
    expect(recipes.some((recipe: object) => 'parameters' in recipe)).toBe(false);
    expect(
      (await (await call('studio_recipes', { q: 'sketch' })).json()).recipes.map(
        ({ id }: { id: string }) => id,
      ),
    ).toEqual([sketch.recipeId]);
    expect(await (await call('studio_recipes', { id: 'styles' })).json()).toHaveProperty(
      'parameters',
    );
    expect(await (await call('studio_find_styles', { q: 'portrait' })).json()).toEqual({
      styles: [
        {
          packId: headshot.packId,
          presetId: headshot.id,
          name: headshot.name,
          category: 'Portrait',
          hasIntentionalPolicy: true,
          summary: headshot.snapshot.dna.aesthetic.slice(0, 160),
        },
      ],
    });
    const history = { workspaceId: 'default' };
    expect(await (await call('studio_recent_styles', history)).json()).toEqual({
      styles: [{ packId: headshot.packId, presetId: headshot.id }],
    });
    expect((await call('studio_clear_recent_styles', history)).status).toBe(403);
    settings.mcpAccess = 'write';
    expect(await (await call('studio_clear_recent_styles', history)).json()).toEqual({
      styles: [],
    });
    settings.mcpAccess = 'read';
    Object.assign(workspaces[0], { styleScope: [{ packId: headshot.packId }] });
    expect(
      (await (await call('studio_find_styles', { q: 'portrait', workspaceId: 'default' })).json())
        .styles[0],
    ).toMatchObject({ presetId: headshot.id, inWorkspaceStyles: true });
    expect(
      (await call('studio_find_styles', { q: 'portrait', workspaceId: 'missing' })).status,
    ).toBe(400);
    delete (workspaces[0] as { styleScope?: unknown }).styleScope;
    runtimeBody = 'not json';
    const unreadable = await call('studio_find_styles', { q: 'portrait' });
    expect(unreadable.status).toBe(400);
    expect((await unreadable.json()).error).toContain(`${headshot.packId} cannot be read`);
    runtimeBody = JSON.stringify(runtimePack);

    settings.mcpAccess = 'organize';
    // The fake counts 3 unorganized images in every listed workspace, plus an unlisted one.
    const total = 3 * workspaces.length;
    expect(await (await call('studio_status')).json()).toMatchObject({
      mcpAccessLabel: 'Organize',
      jobs: jobsSummary,
      update: {
        source: 'release',
        channel: 'releases',
        currentVersion: '0.1.1',
        latestVersion: '0.1.2',
      },
      notice: expect.stringContaining('Studio version 0.1.2 is available.'),
      unorganized: {
        total,
        workspaces: workspaces.map(({ id, name }) => ({ id, name, count: 3 })),
      },
      organizeNotice: expect.stringContaining(
        `${total} images in ${workspaces.length} workspaces have no tags or collection`,
      ),
    });
    // One grouped count, not one request per workspace.
    expect(requests.at(-1)?.path).toBe('/api/catalog/unorganized-counts');
    // A catalog read names its workspace, so a #tag search never spans workspaces.
    expect((await call('studio_catalog', { q: '#pick' })).status).toBe(400);
    // The tool checks its arguments; the server command checks images and writes in one transaction.
    const requestsBefore = requests.length;
    for (const invalid of [
      { removeTags: ['pick'] },
      { addToCollection: 'Best  Picks', removeFromCollection: 'best picks' },
      { imageIds: Array.from({ length: 101 }, (_, index) => `image-${index}`) },
    ]) {
      const response = await call('studio_organize_images', { ...organize, ...invalid });
      expect(await response.json()).toMatchObject({ error: 'Invalid tool arguments' });
    }
    expect(requests).toHaveLength(requestsBefore);
    const rejected = await call('studio_organize_images', {
      ...organize,
      imageIds: ['image-1', 'foreign'],
    });
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({ imageIds: ['foreign'] });
    expect(await (await call('studio_organize_images', organize)).json()).toEqual(organized);
    expect(requests.at(-1)).toEqual({
      path: '/api/catalog/commands/organize',
      body: { ...organize, source: 'agent' },
    });
    expect(await (await call('studio_undo_organize', { operationId })).json()).toEqual({
      operationId,
      alreadyUndone: false,
    });
    expect(requests.at(-1)).toEqual({
      path: `/api/catalog/commands/organize/${operationId}/undo`,
      body: {},
    });
    expect(await (await call('studio_workspaces', { workspaceId: 'default' })).json()).toEqual({
      workspace: { id: 'default', name: 'Default' },
      tags: [{ name: 'cover', color: null, imageCount: 2 }],
      collections: [
        { id: 'collection-1', name: 'Picks', emoji: null, imageCount: 2, kind: 'manual' },
      ],
      unorganized: 3,
      recentChanges,
    });
    expect(requests.at(-1)?.path).toBe(
      '/api/catalog/commands/organize/history?workspace_id=default',
    );
    expect((await call('studio_workspaces', { workspaceId: 'missing' })).status).toBe(400);

    settings.mcpAccess = 'write';
    const beforePreferences = requests.length;
    expect(
      (await call('studio_update_settings', { preferredWorkflow: poster.recipeId })).status,
    ).toBe(400);
    expect(requests).toHaveLength(beforePreferences);
    for (const preferredWorkflow of [sketch.recipeId, 'fixture-outline']) {
      const body = { preferredWorkflow };
      expect((await call('studio_update_settings', body)).status).toBe(200);
      expect(requests.at(-1)).toEqual({ path: '/api/settings', body });
    }
    expect((await call('studio_cancel', { jobId: 'job-1' })).status).toBe(200);
    expect(requests.at(-1)?.path).toBe('/api/jobs/job-1/cancel');
    settings.mcpAccess = 'off';
    expect((await call('studio_recipes')).status).toBe(403);
    expect((await call('studio_generate', input)).status).toBe(403);
  });

  it('routes onboarding, settings, jobs, packs and updates with an agent settings allowlist', async () => {
    const settings = createDefaultEditableStudioSettings();
    settings.mcpAccess = 'read';
    const requests: { method: string; path: string; body: unknown }[] = [];
    const job = (id: string, status: JobStatus, attempt = 1) =>
      ({ id, status, attempt, providerId: 'dry_run', execution: null }) as Job;
    const batch = (id: string, jobs: Job[]) => ({
      ...summarizeJobBatch(
        { id, workspaceId: 'default', requestedCount: jobs.length, createdAt: '' },
        jobs,
      ),
      jobs,
    });
    const event = (type: string, message: string, createdAt: string) => ({
      id: 0,
      jobId: 'job-1',
      type,
      message,
      metadata: { provider: 'raw' },
      createdAt,
    });
    const detail = {
      job: {
        ...job('job-1', 'completed', 2),
        kind: 'image_generate',
        providerId: 'chatgpt',
        workspaceId: 'default',
        batchId: 'batch-1',
        execution: { providerOptions: { chatgpt: { imageModel: 'gpt-image-2.6-sunburst' } } },
        remoteExecution: {
          providerId: 'chatgpt',
          phase: 'completed',
          startedAt: 1,
          reportedImageModel: 'gpt-image-2-codex',
        },
        sourceSpec: createGenerationTaskSpec({
          id: 'job-1',
          task: 'image_generate',
          providerId: 'chatgpt',
          prompt: 'Private prompt',
          metadata: { libraryOrganization: { tags: ['cover'], collection: 'Covers' } },
        }),
        finalPromptUsed: 'Private prompt',
        error: null,
        createdAt: 'created',
        updatedAt: 'updated',
        completedAt: 'completed',
      },
      events: [
        event('asset.dimensions.info', 'Provider returned 1024x1536.', 'notice'),
        ...Array.from({ length: 20 }, (_, index) => event('job.progress', `Step ${index}`, '')),
      ],
      turn: { id: 'turn-1', transcriptPath: '/private/transcript.jsonl' },
      transcriptEntries: [{ text: 'private' }],
      catalogImages: [
        {
          id: 'image-1',
          filePath: '/a.png',
          thumbnailPath: '/a.webp',
          tags: ['cover'],
          prompt: 'Private prompt',
        },
      ],
      metrics: {},
      traceSummary: {},
    };
    const fixtures: Record<string, unknown> = {
      '/api/jobs/job-1': detail,
      '/api/jobs/batches/batch-1': batch('batch-1', [
        job('job-failed', 'failed', 2),
        job('job-done', 'completed'),
      ]),
      '/api/jobs/batches/batch-done': batch('batch-done', [job('job-done', 'completed')]),
    };
    const app = new Hono().route(
      '/api/mcp',
      createMcpRoutes({
        readSettings: () => settings,
        request: async (path, init) => {
          requests.push({
            method: init?.method ?? 'GET',
            path,
            body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
          });
          if (init?.method === 'DELETE') return new Response(null, { status: 204 });
          if (path === '/api/workspaces/missing')
            return Response.json({ error: 'Workspace not found' }, { status: 404 });
          if (path === '/api/output-sources/src-1/import')
            return Response.json(
              {
                sourceId: 'src-1',
                imported: [
                  {
                    sourceFile: 'a.png',
                    catalogId: 'image-9',
                    filePath: '/a.png',
                    publicUrl: '/a',
                  },
                ],
                skipped: [],
              },
              { status: 201 },
            );
          // Studio queued nothing: the job's attempt changed after the batch was read.
          if (path === '/api/jobs/batches/batch-1/retry')
            return Response.json({ ...fixtures['/api/jobs/batches/batch-1']!, queuedJobIds: [] });
          return Response.json((!init?.method && fixtures[path]) || { path });
        },
      }),
    );
    const call = (name: string, args = {}) =>
      app.request('/api/mcp/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, arguments: args }),
      });
    const commit = 'a'.repeat(40);

    expect(await (await call('studio_onboarding')).json()).toMatchObject({
      probe: { path: '/api/onboarding/probe' },
      readiness: { path: '/api/readiness' },
      chatgptAuth: { path: '/api/auth/codex' },
      progress: { lastStep: 'welcome', skipped: [] },
      steps: [
        { id: 'library', state: 'todo' },
        { id: 'providers', state: 'todo' },
        { id: 'styles', state: 'todo' },
        { id: 'workflows', state: 'todo' },
        { id: 'agents', state: 'todo' },
      ],
    });
    for (const name of ['studio_settings', 'studio_available_extensions', 'studio_updates'])
      expect((await call(name)).status).toBe(200);
    expect((await call('studio_updates', { check: true })).status).toBe(200);
    expect(requests.slice(-4).map(({ method, path }) => `${method} ${path}`)).toEqual([
      'GET /api/settings',
      'GET /api/extensions/available',
      'GET /api/updates',
      'POST /api/updates/check',
    ]);
    await call('studio_jobs', { summary: true });
    expect(requests.at(-1)?.path).toBe('/api/jobs/summary');
    await call('studio_jobs', { status: 'active' });
    expect(requests.at(-1)?.path).toBe('/api/jobs?limit=30&status=active');
    expect((await call('studio_jobs', { status: 'stuck' })).status).toBe(400);
    await call('studio_job', { jobId: 'job-1' });
    expect(requests.at(-1)?.path).toBe('/api/jobs/job-1/status');
    // detail is an allowlist: prompts, transcripts and event metadata stay in Studio.
    expect(await (await call('studio_job', { jobId: 'job-1', detail: true })).json()).toEqual({
      id: 'job-1',
      status: 'completed',
      kind: 'image_generate',
      providerId: 'chatgpt',
      recipeId: null,
      workspaceId: 'default',
      batchId: 'batch-1',
      attempt: 2,
      createdAt: 'created',
      updatedAt: 'updated',
      completedAt: 'completed',
      error: null,
      notices: ['Provider returned 1024x1536.'],
      model: 'gpt-image-2.6-sunburst',
      reportedImageModel: 'gpt-image-2-codex',
      libraryOrganization: { tags: ['cover'], collection: 'Covers' },
      events: Array.from({ length: 20 }, (_, index) => ({
        type: 'job.progress',
        message: `Step ${index}`,
        createdAt: '',
      })),
      catalogImages: [
        { id: 'image-1', filePath: '/a.png', thumbnailPath: '/a.webp', tags: ['cover'] },
      ],
    });

    const retry = { batchId: 'batch-1', requestId: 'retry-batch-1' };
    const writes: [string, object][] = [
      ['studio_update_settings', { notifyOnUpdates: false }],
      ['studio_retry_batch', retry],
      ['studio_install_extension', { sourceId: 'styles', extensionId: 'fixture-a' }],
      ['studio_remove_extension', { extensionId: 'fixture-a' }],
      ['studio_apply_update', { commit }],
    ];
    const before = requests.length;
    for (const [name, args] of writes) expect((await call(name, args)).status).toBe(403);
    expect(requests).toHaveLength(before);

    settings.mcpAccess = 'write';
    for (const forbidden of [
      { mcpAccess: 'write' },
      { mcpAllowedImportRoots: ['C:/'] },
      { defaultProviderId: 'codex' },
      { outputDirectory: 'C:/' },
      { disabledWorkflowModules: ['styles'] },
      { toolsPanelSide: 'left' },
      { preferredWorkflow: 'not-a-workflow' },
      { updateChannel: 'nightly' },
      {},
    ])
      expect((await call('studio_update_settings', forbidden)).status).toBe(400);
    expect(requests).toHaveLength(before);

    const patch = {
      language: 'es',
      updateChannel: 'releases',
      preferredWorkflow: 'default',
      outputOrganization: { subfolderTokens: ['date'] },
    };
    expect((await call('studio_update_settings', patch)).status).toBe(200);
    expect(requests.at(-1)).toEqual({ method: 'PATCH', path: '/api/settings', body: patch });

    // An unknown workspace copies nothing; an import files the images it copied.
    const source = { sourceId: 'src-1', importAllNew: true };
    const beforeImport = requests.length;
    expect(
      (await call('studio_import_from_source', { ...source, workspaceId: 'missing' })).status,
    ).toBe(400);
    expect(requests.slice(beforeImport).map(({ method }) => method)).toEqual(['GET']);
    const imported = await call('studio_import_from_source', {
      ...source,
      workspaceId: 'default',
      tags: ['comfy'],
    });
    expect(await imported.json()).toMatchObject({ imported: [{ catalogId: 'image-9' }] });
    expect(requests.slice(-2).map(({ path, body }) => ({ path, body }))).toEqual([
      {
        path: '/api/output-sources/src-1/import',
        body: { workspaceId: 'default', importAllNew: true, limit: 100 },
      },
      {
        path: '/api/catalog/commands/organize',
        body: {
          workspaceId: 'default',
          imageIds: ['image-9'],
          addTags: ['comfy'],
          source: 'agent',
        },
      },
    ]);

    // Only the failed job is sent, with its current attempt; retried counts what Studio queued.
    expect(await (await call('studio_retry_batch', retry)).json()).toMatchObject({
      retried: 0,
      batch: { id: 'batch-1' },
    });
    expect(requests.at(-1)).toEqual({
      method: 'POST',
      path: '/api/jobs/batches/batch-1/retry',
      body: { requestId: retry.requestId, items: [{ jobId: 'job-failed', attempt: 2 }] },
    });
    const beforeRetry = requests.length;
    const nothingFailed = await call('studio_retry_batch', { ...retry, batchId: 'batch-done' });
    expect(await nothingFailed.json()).toMatchObject({ retried: 0, batch: { id: 'batch-done' } });
    expect(requests.slice(beforeRetry).map(({ method }) => method)).toEqual(['GET']);
    await call('studio_install_extension', {
      sourceId: 'styles',
      extensionId: 'fixture-a',
      layers: ['cards'],
    });
    expect(requests.at(-1)).toEqual({
      method: 'POST',
      path: '/api/extensions/install',
      body: { sourceId: 'styles', id: 'fixture-a', layers: ['cards'] },
    });
    expect(
      await (await call('studio_remove_extension', { extensionId: 'fixture-a' })).json(),
    ).toEqual({ removed: 'fixture-a' });
    expect(requests.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/extensions/fixture-a' });
    expect((await call('studio_apply_update', { commit: 'main' })).status).toBe(400);
    expect((await call('studio_apply_update', { commit })).status).toBe(200);
    expect(requests.at(-1)).toEqual({
      method: 'POST',
      path: '/api/updates/apply',
      body: { commit, force: false },
    });
    await call('studio_apply_update', { commit, force: true });
    expect(requests.at(-1)).toMatchObject({ body: { commit, force: true } });
    const digest = 'b'.repeat(64);
    expect((await call('studio_apply_update', { commit: digest })).status).toBe(200);
    expect(requests.at(-1)).toMatchObject({ path: '/api/updates/apply', body: { commit: digest } });
  });
});
