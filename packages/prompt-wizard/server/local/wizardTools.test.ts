import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';
import type { CozyCatalogAccess } from './cozyCatalog';
import { openLibrary, type LocalLibrary } from './library';
import { runWizardTool, type WizardToolName } from './wizardTools';

vi.mock('bun:sqlite', async () => ({ Database: (await import('node:sqlite')).DatabaseSync }));

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1kAAAAASUVORK5CYII=';
const PNG_SHA = createHash('sha256').update(Buffer.from(PNG, 'base64')).digest('hex');
const libraries: LocalLibrary[] = [];
const directories: string[] = [];

/** Cozy's catalog with one Library image, `cat-1`. */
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

async function tempLibrary() {
  const directory = await mkdtemp(path.join(tmpdir(), 'pw-wizard-tools-'));
  directories.push(directory);
  const library = openLibrary(path.join(directory, 'library.sqlite'));
  libraries.push(library);
  return library;
}

afterEach(async () => {
  for (const library of libraries.splice(0)) library.close();
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const call = (
  library: LocalLibrary,
  name: WizardToolName,
  input: Record<string, unknown> = {},
  now?: number,
) =>
  runWizardTool(library, name, { libraryId: library.status().libraryId, ...input }, catalog, now);

async function sessionWithPrompt(library: LocalLibrary) {
  const created = (await call(library, 'wizard_create_project', { name: 'Estudio' })) as {
    project: { id: string };
  };
  const opened = (await call(library, 'wizard_create_session', {
    workspaceId: created.project.id,
    name: 'Retrato',
  })) as { session: { id: string } };
  return { workspaceId: created.project.id, sessionId: opened.session.id };
}

describe('Prompt Wizard MCP tools', () => {
  it('needs the libraryId of this library, except for wizard_status', async () => {
    const library = await tempLibrary();
    await expect(runWizardTool(library, 'wizard_status', {})).resolves.toMatchObject({
      libraryId: library.status().libraryId,
      workspaceCount: 0,
    });
    await expect(
      call(library, 'wizard_create_project', { name: 'Otra', libraryId: crypto.randomUUID() }),
    ).rejects.toThrow(/libraryId/);
    expect(library.listWorkspaces()).toEqual([]);
  });

  it('composes a chat turn without a session and keeps saved prompts new', async () => {
    const library = await tempLibrary();
    // A compose turn may carry the user's prompt and run without an image.
    const composed = (await call(library, 'wizard_compose_request', {
      scope: 'compose',
      providerId: 'claude-code',
      message: 'Make it rain',
      prompt: 'A lighthouse at dusk',
      styleNames: ['Ink wash'],
    })) as { request: { scope: string; systemInstruction: string; image?: unknown } };
    expect(composed.request.scope).toBe('compose');
    expect(composed.request.image).toBeUndefined();
    expect(composed.request.systemInstruction).toContain('A lighthouse at dusk');
    await expect(
      call(library, 'wizard_compose_request', {
        scope: 'question',
        providerId: 'claude-code',
        message: 'What lens?',
      }),
    ).rejects.toThrow();

    const first = (await call(library, 'wizard_save_prompts', {
      prompts: [{ text: 'Rain on the lighthouse', tags: ['rain'] }],
    })) as { saved: { id: string }[] };
    // An id in the input never replaces the stored prompt.
    await call(library, 'wizard_save_prompts', {
      sourceKind: 'chat',
      prompts: [{ id: first.saved[0]!.id, text: 'Other' }],
    });
    const listed = (await call(library, 'wizard_prompts', { tag: 'rain' })) as {
      prompts: { text: string; source: { kind: string } }[];
      total: number;
    };
    expect(listed.prompts).toEqual([
      expect.objectContaining({ text: 'Rain on the lighthouse', source: { kind: 'manual' } }),
    ]);
    expect(((await call(library, 'wizard_prompts', {})) as { total: number }).total).toBe(2);
  });

  it('attaches a Library image by id, binds a report to its bytes and joins pieces on a re-analysis', async () => {
    const library = await tempLibrary();
    const ids = await sessionWithPrompt(library);
    await expect(
      call(library, 'wizard_attach_image', { ...ids, catalogImageId: 'gone' }),
    ).rejects.toThrow(/not in Cozy's library/);
    const attached = (await call(library, 'wizard_attach_image', {
      ...ids,
      catalogImageId: 'cat-1',
    })) as { imageSha256: string };
    expect(attached.imageSha256).toBe(PNG_SHA);

    // The session keeps the catalog id; `get` never returns bytes.
    const project = (await call(library, 'wizard_projects', {
      action: 'get',
      id: ids.workspaceId,
    })) as { project: { sessions: { media: Record<string, unknown> }[] } };
    expect(project.project.sessions[0]!.media).toEqual({
      name: 'reference',
      catalogImageId: 'cat-1',
      mimeType: 'image/png',
      type: 'IMAGE',
      width: 1,
      height: 1,
    });
    expect(JSON.stringify(project)).not.toContain(PNG);

    const revision = library.revision();
    await expect(call(library, 'wizard_compose_request', { ...ids, count: 1 })).rejects.toThrow(
      /not inferred/i,
    );
    type Composed = {
      request: { providerId: string; options: Record<string, unknown>; image: { base64: string } };
      sessionVersion: number;
      imageSha256: string;
    };
    const compose = async () =>
      (await call(library, 'wizard_compose_request', {
        ...ids,
        providerId: 'claude-code',
        count: 1,
      })) as Composed;
    const composed = await compose();
    expect(library.revision()).toBe(revision);
    // The server read the bytes from the catalog by id.
    expect(composed.imageSha256).toBe(PNG_SHA);
    expect(composed.request.image.base64).toBe(PNG);
    const save = (from: Composed, report: unknown) =>
      call(library, 'wizard_save_report', {
        ...ids,
        providerId: from.request.providerId,
        options: from.request.options,
        sessionVersion: from.sessionVersion,
        imageSha256: from.imageSha256,
        report,
      });

    await expect(
      save(composed, [{ op: 'replace', path: '/technicalAnalysis', value: 'parche' }]),
    ).rejects.toThrow(/not a patch/);
    const session = () =>
      library.readSession(ids.workspaceId, ids.sessionId) as {
        name: string;
        isAnalyzed: boolean;
        technicalAnalysis: string;
        elements: { id: string; prompt: string }[];
        results: { id: string; editedAt?: number; cozyGenerations?: unknown[] }[];
      };
    expect(session().isAnalyzed).toBe(false);

    const report = () => structuredClone(validVisualAnalysisOutput);
    expect(((await save(composed, report())) as { analyzedAt: number }).analyzedAt).toBeGreaterThan(
      0,
    );
    expect(session().isAnalyzed).toBe(true);
    expect(session().technicalAnalysis).toContain('hoja crema');
    // The agent's title does not rename a named session.
    expect(session().name).toBe('Retrato');

    // The save raised the session version, so the same request is now stale.
    await expect(save(composed, report())).rejects.toThrow(/changed after the analysis/);
    await expect(
      save({ ...(await compose()), imageSha256: 'f'.repeat(64) }, report()),
    ).rejects.toThrow(/does not match/);
    await expect(
      call(library, 'wizard_save_report', {
        workspaceId: ids.workspaceId,
        sessionId: 'otra-sesion',
        providerId: 'claude-code',
        options: composed.request.options,
        sessionVersion: 1,
        imageSha256: composed.imageSha256,
        report: report(),
      }),
    ).rejects.toThrow(/session/i);

    // A second analysis joins its pieces with the stored ones by kind and name.
    const pieces = session().elements;
    expect(pieces.length).toBeGreaterThan(0);
    const edited = { ...session(), elements: pieces.map((piece) => ({ ...piece, prompt: 'mío' })) };
    library.saveSession(ids.workspaceId, edited);
    await save(await compose(), report());
    expect(session().elements.map(({ id }) => id)).toEqual(pieces.map(({ id }) => id));
    expect(session().elements.every(({ prompt }) => prompt === 'mío')).toBe(true);

    // The second analysis replaced the untouched prompts: still one analysis' worth.
    const promptCount = session().results.length;
    expect(promptCount).toBeGreaterThan(0);
    // An edited prompt and then a generated one stay through the next analyses.
    const mark = (index: number, change: object) =>
      library.saveSession(ids.workspaceId, {
        ...session(),
        results: session().results.map((item, at) =>
          at === index ? { ...item, ...change } : item,
        ),
      });
    const [mine] = session().results;
    mark(0, { editedAt: 1 });
    await save(await compose(), report());
    expect(session().results).toHaveLength(promptCount + 1);
    expect(session().results[0].id).toBe(mine.id);
    const generated = session().results[1];
    mark(1, { cozyGenerations: [{ requestId: 'r' }] });
    await save(await compose(), report());
    expect(session().results).toHaveLength(promptCount + 2);
    expect(
      session()
        .results.slice(0, 2)
        .map(({ id }) => id),
    ).toEqual([mine.id, generated.id]);
  });
});
