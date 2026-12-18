import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildVisualAnalysisCall } from '../services/ai/analysisRequest';
import type { CozyCatalogAccess } from './local/cozyCatalog';
import { openLibrary } from './local/library';
import { createLibraryHolder } from './local/libraryHolder';
import type { VisualAnalysisRuntime } from './visual/analysisRuntime';
import { validVisualAnalysisOutput } from '../test/fixtures/visualAnalysis';
import { createPromptWizardRoutes, PROMPT_WIZARD_API_ROOT } from './routes';

vi.mock('bun:sqlite', async () => ({ Database: (await import('node:sqlite')).DatabaseSync }));

const origin = 'http://localhost:3000';
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1kAAAAASUVORK5CYII=';
// The call names a catalog image; the route reads its bytes from Cozy's catalog.
const catalog: CozyCatalogAccess = {
  readImage: async (id) =>
    id === 'cat-1'
      ? { mimeType: 'image/png', width: 1, height: 1, bytes: Buffer.from(PNG, 'base64') }
      : null,
  importImage: async () => {
    throw new Error('not used');
  },
  analysisCopy: async (image) => image,
};
const visualRequest = (providerId = 'claude-code', catalogImageId = 'cat-1') =>
  buildVisualAnalysisCall({
    providerId: providerId as never,
    image: { catalogImageId },
    count: 1,
  });
const directories: string[] = [];
const closers: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function start(runtime: Partial<VisualAnalysisRuntime> = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'pw-routes-'));
  directories.push(directory);
  const holder = createLibraryHolder(() => openLibrary(path.join(directory, 'library.sqlite')));
  const analyze = vi.fn(async () => structuredClone(validVisualAnalysisOutput));
  const fake = {
    inspect: vi.fn(async () => []),
    analyze,
    close: vi.fn(async () => undefined),
    ...runtime,
  } as unknown as VisualAnalysisRuntime;
  const publishEvent = vi.fn();
  const wizard = createPromptWizardRoutes(fake, holder, { publishEvent, catalog });
  closers.push(async () => {
    await wizard.close();
    await holder.close();
  });
  const send = (
    route: string,
    {
      headers = {},
      ...init
    }: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {},
  ) =>
    wizard.routes.request(`${origin}${route}`, {
      ...init,
      headers: {
        'X-Requested-With': 'PromptWizard',
        ...(init.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
    });
  return { send, analyze, holder, publishEvent };
}

describe('Prompt Wizard routes', () => {
  it('needs the Wizard header, serves the shared library and announces its writes', async () => {
    const { send, holder, publishEvent } = await start();
    const body = JSON.stringify({ operation: 'status', input: {} });
    const forbidden = await send('/library', {
      method: 'POST',
      body,
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ code: 'forbidden', retryable: false });
    const ok = await send('/library', { method: 'POST', body });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ schemaVersion: 1, result: { workspaceCount: 0 } });
    // A read publishes nothing; a write announces the new revision on Cozy's channel.
    expect(publishEvent).not.toHaveBeenCalled();
    const write = await send('/library', {
      method: 'POST',
      body: JSON.stringify({ operation: 'settings.patch', input: { enableHighFidelity: true } }),
    });
    expect(write.status).toBe(200);
    const { revision: written } = (await write.json()) as { revision: number };
    expect(publishEvent).toHaveBeenCalledWith({
      type: 'prompt_wizard.library_changed',
      payload: { revision: written },
    });
    const revision = await send('/library/revision');
    // The routes read the library the MCP tools also use.
    expect(await revision.json()).toEqual({
      schemaVersion: 1,
      revision: await holder.run((library) => library.revision()),
    });
    expect(
      (
        await send('/library', {
          method: 'POST',
          body: '{"operation":"status","operation":"x"}',
        })
      ).status,
    ).toBe(400);
  });

  it('reads the session image by id, runs it and returns a validated report', async () => {
    const { send, analyze, publishEvent } = await start();
    const response = await send('/visual/analyze', {
      method: 'POST',
      body: JSON.stringify({ ...visualRequest(), sessionId: 'session-1' }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      providerId: 'claude-code',
      report: validVisualAnalysisOutput,
    });
    expect(analyze).toHaveBeenCalledOnce();
    // The agent receives the catalog bytes, never an id or a path.
    expect((analyze.mock.calls[0] as unknown[])[0]).toMatchObject({
      image: { mimeType: 'image/png', base64: PNG },
    });
    expect(publishEvent).toHaveBeenCalledWith({
      type: 'prompt_wizard.analysis_progress',
      payload: {
        sessionId: 'session-1',
        phase: 'starting',
        elapsedMs: expect.any(Number),
        image: {
          sentBytes: Buffer.from(PNG, 'base64').length,
          originalBytes: Buffer.from(PNG, 'base64').length,
          width: 1,
          height: 1,
        },
      },
    });
    // An image gone from the Library is a code the UI translates; nothing runs.
    const missing = await send('/visual/analyze', {
      method: 'POST',
      body: JSON.stringify(visualRequest('claude-code', 'gone')),
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: 'image_missing' });
    expect(analyze).toHaveBeenCalledOnce();
  });

  it('refuses invalid requests and retired clients before running anything', async () => {
    const { send, analyze } = await start();
    const valid = visualRequest();
    const candidates = [
      { ...valid, image: { path: '/etc/passwd' } },
      // Bytes from the browser are no longer accepted: the image goes by id.
      { ...valid, image: { mimeType: 'image/png', base64: PNG } },
      { ...valid, image: { imageId: 'not-a-sha' } },
      { ...valid, outputSchema: { ...valid.outputSchema, $ref: 'file:///etc/passwd' } },
      { ...valid, providerId: 'grok' },
      { ...valid, providerId: 'antigravity' },
      // The schema must match the options and the scope it travels with.
      { ...valid, options: { ...valid.options, generateTechnicalReport: false } },
      { ...valid, scope: 'comparison' },
    ];
    for (const candidate of candidates) {
      const response = await send('/visual/analyze', {
        method: 'POST',
        body: JSON.stringify(candidate),
      });
      expect(response.status).toBe(400);
    }
    expect(analyze).not.toHaveBeenCalled();
  });

  it('does not publish malformed provider output and rejects a second active analysis', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const analyze = vi.fn().mockImplementationOnce(async () => {
      await gate;
      return { sessionTitle: 'incomplete' };
    });
    const { send } = await start({ analyze } as never);
    const first = send('/visual/analyze', {
      method: 'POST',
      body: JSON.stringify(visualRequest()),
    });
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
    const second = await send('/visual/analyze', {
      method: 'POST',
      body: JSON.stringify(visualRequest()),
    });
    expect(second.status).toBe(409);
    release();
    const done = await first;
    expect(done.status).toBe(502);
    expect(await done.text()).not.toContain('incomplete');
  });

  it('lets a replacement analysis in once the aborted run finishes unwinding', async () => {
    // The first run unwinds for a moment after the client aborts, as a real agent process
    // takes time to stop; the replacement must not bounce off that cleanup with a 409.
    const analyze = vi
      .fn()
      .mockImplementationOnce(
        (_request: unknown, signal: AbortSignal) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener(
              'abort',
              () => setTimeout(() => reject(new Error('aborted')), 150),
              { once: true },
            ),
          ),
      )
      .mockImplementation(async () => structuredClone(validVisualAnalysisOutput));
    const { send } = await start({ analyze } as never);
    const controller = new AbortController();
    const first = send('/visual/analyze', {
      method: 'POST',
      body: JSON.stringify(visualRequest()),
      signal: controller.signal,
    });
    void Promise.resolve(first).catch(() => undefined);
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
    controller.abort();
    // The replacement POSTs at once, while the first run is still stopping.
    const second = await send('/visual/analyze', {
      method: 'POST',
      body: JSON.stringify(visualRequest()),
    });
    expect(second.status).toBe(200);
  });

  it('aborts a running analysis when Cozy shuts down', async () => {
    const analyze = vi.fn(
      (_request: unknown, signal: AbortSignal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }),
        ),
    );
    const { send } = await start({ analyze } as never);
    const running = send('/visual/analyze', {
      method: 'POST',
      body: JSON.stringify(visualRequest()),
    });
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
    await closers.shift()!();
    expect((await running).status).toBe(409);
    expect(PROMPT_WIZARD_API_ROOT).toBe('/api/prompt-wizard/v1');
  });
});
