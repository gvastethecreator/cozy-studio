import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildVisualAnalysisRequest } from '../../../packages/prompt-wizard/services/ai/analysisRequest';
import { openLibrary } from '../../../packages/prompt-wizard/server/local/library';
import { createLibraryHolder } from '../../../packages/prompt-wizard/server/local/libraryHolder';
import type { VisualAnalysisRuntime } from '../../../packages/prompt-wizard/server/visual/analysisRuntime';
import { validVisualAnalysisOutput } from '../../../packages/prompt-wizard/test/fixtures/visualAnalysis';
import { createPromptWizardRoutes, PROMPT_WIZARD_API_ROOT } from './promptWizardRoutes';

vi.mock('bun:sqlite', async () => ({ Database: (await import('node:sqlite')).DatabaseSync }));

const origin = 'http://localhost:3000';
const image = {
  mimeType: 'image/png',
  base64:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1kAAAAASUVORK5CYII=',
};
const visualRequest = (providerId = 'claude-code') =>
  buildVisualAnalysisRequest({ providerId: providerId as never, image, count: 1 });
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
  const fake = {
    inspect: vi.fn(async () => []),
    analyze: vi.fn(async () => structuredClone(validVisualAnalysisOutput)),
    close: vi.fn(async () => undefined),
    ...runtime,
  } as unknown as VisualAnalysisRuntime;
  const wizard = createPromptWizardRoutes(fake, holder);
  closers.push(async () => {
    await wizard.close();
    await holder.close();
  });
  const send = (route: string, init: RequestInit & { headers?: Record<string, string> } = {}) =>
    wizard.routes.request(`${origin}${route}`, {
      ...init,
      headers: {
        Host: 'localhost:3000',
        'Sec-Fetch-Site': 'same-origin',
        'X-Requested-With': 'PromptWizard',
        ...(init.method === 'POST' ? { Origin: origin, 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  const session = await send('/session', { method: 'POST', body: '{}' });
  const { token } = (await session.json()) as { token: string };
  const auth = { Authorization: `Bearer ${token}` };
  return { send, auth, fake, holder };
}

describe('Prompt Wizard routes', () => {
  it('needs same-origin headers and the session bearer, then serves the shared library', async () => {
    const { send, auth, holder } = await start();
    const body = JSON.stringify({ operation: 'status', input: {} });
    expect((await send('/library', { method: 'POST', body })).status).toBe(401);
    expect(
      (
        await send('/library', {
          method: 'POST',
          body,
          headers: { ...auth, 'Sec-Fetch-Site': 'cross-site' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await send('/library', {
          method: 'POST',
          body,
          headers: { ...auth, Origin: 'https://attacker.example' },
        })
      ).status,
    ).toBe(403);
    const ok = await send('/library', { method: 'POST', body, headers: auth });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ schemaVersion: 1, result: { workspaceCount: 0 } });
    const revision = await send('/library/revision', { headers: auth });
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
          headers: auth,
        })
      ).status,
    ).toBe(400);
  });

  it('runs an explicit image and returns a validated report', async () => {
    const { send, auth, fake } = await start();
    const response = await send('/visual/analyze', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify(visualRequest()),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      providerId: 'claude-code',
      report: validVisualAnalysisOutput,
    });
    expect(fake.analyze).toHaveBeenCalledOnce();
  });

  it('refuses invalid requests and retired clients before running anything', async () => {
    const { send, auth, fake } = await start();
    const valid = visualRequest();
    const candidates = [
      { ...valid, image: { path: '/etc/passwd' } },
      { ...valid, image: { ...valid.image, mimeType: 'image/jpeg' } },
      { ...valid, outputSchema: { ...valid.outputSchema, $ref: 'file:///etc/passwd' } },
      { ...valid, providerId: 'grok' },
      { ...valid, providerId: 'antigravity' },
    ];
    for (const candidate of candidates) {
      const response = await send('/visual/analyze', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify(candidate),
      });
      expect(response.status).toBe(400);
    }
    expect(fake.analyze).not.toHaveBeenCalled();
  });

  it('does not publish malformed provider output and rejects a second active analysis', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const analyze = vi.fn().mockImplementationOnce(async () => {
      await gate;
      return { sessionTitle: 'incomplete' };
    });
    const { send, auth } = await start({ analyze } as never);
    const first = send('/visual/analyze', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify(visualRequest()),
    });
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
    const second = await send('/visual/analyze', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify(visualRequest()),
    });
    expect(second.status).toBe(409);
    release();
    const done = await first;
    expect(done.status).toBe(502);
    expect(await done.text()).not.toContain('incomplete');
  });

  it('aborts a running analysis when Cozy shuts down', async () => {
    const analyze = vi.fn(
      (_request: unknown, signal: AbortSignal) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }),
        ),
    );
    const { send, auth } = await start({ analyze } as never);
    const running = send('/visual/analyze', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify(visualRequest()),
    });
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
    await closers.shift()!();
    expect((await running).status).toBe(408);
    expect(PROMPT_WIZARD_API_ROOT).toBe('/api/prompt-wizard/v1');
  });
});
