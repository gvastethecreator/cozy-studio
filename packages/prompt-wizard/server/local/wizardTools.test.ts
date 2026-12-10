import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';
import type { CozyCatalogAccess } from './cozyCatalog';
import { openLibrary, type LocalLibrary } from './library';
import { confirmOrganizerPlan } from './organizer';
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

  it('applies an organizer plan only after confirm, drops drifted images, tags per image and undoes as a unit', async () => {
    const library = await tempLibrary();
    // A fake Cozy catalog: 105 live images in one workspace and its organize history.
    const live = new Map(
      Array.from({ length: 105 }, (_, index) => [`img-${index}`, { tags: [] as string[] }]),
    );
    const history: { id: string; undone: boolean }[] = [];
    const applied: { imageIds: string[]; addTags?: string[]; addToCollection?: string }[] = [];
    const undone: string[] = [];
    const organizer: CozyCatalogAccess = {
      ...catalog,
      queryForOrganizer: ({ imageIds = [] }) => ({
        images: imageIds
          .filter((id) => live.has(id))
          .map((id) => ({
            id,
            workspaceId: 'ws-a',
            prompt: null,
            origin: 'generated',
            tags: live.get(id)!.tags,
            thumbnailUrl: null,
          })),
        existingTagsByWorkspace: {},
        existingCollectionsByWorkspace: {},
        truncated: false,
      }),
      applyOrganizeBatch: (input) => {
        applied.push(input);
        history.push({ id: `op-${history.length + 1}`, undone: false });
        return { operationId: history.at(-1)!.id, changedCount: input.imageIds.length };
      },
      checkOrganizeUndo: (ids) => {
        const oldest = Math.min(...ids.map((id) => history.findIndex((op) => op.id === id)));
        const blocker = history.slice(oldest).find((op) => !op.undone && !ids.includes(op.id));
        return { blockingOperationId: blocker?.id ?? null, missingOperationIds: [] };
      },
      undoOrganizeBatch: (opId) => {
        const op = history.find((entry) => entry.id === opId);
        if (!op) return null;
        op.undone = true;
        undone.push(opId);
        return { alreadyUndone: false, skippedImageIds: [] };
      },
    };
    const run = (name: WizardToolName, input: Record<string, unknown>) =>
      runWizardTool(library, name, { libraryId: library.status().libraryId, ...input }, organizer);

    const plan = (await run('organizer_propose_plan', {
      groups: [
        {
          workspaceId: 'ws-a',
          collection: 'Props',
          tags: ['prop'],
          imageIds: [...live.keys()],
          imageTags: { 'img-0': ['umbrella'] },
          reason: 'Props',
        },
      ],
    })) as { id: string; status: string };
    expect(plan.status).toBe('pending_review');
    // Without planId the tool lists plans, so an agent finds a plan the user made in Studio.
    expect(await run('organizer_get_plan', {})).toMatchObject({
      plans: [{ planId: plan.id, status: 'pending_review', groupCount: 1 }],
    });
    // An agent cannot apply what the user has not confirmed in Studio.
    await expect(run('organizer_apply_plan', { planId: plan.id })).rejects.toMatchObject({
      params: { code: 'plan_not_confirmed' },
    });
    expect(applied).toEqual([]);

    confirmOrganizerPlan(library, organizer, plan.id);
    // An image trashed after the preview leaves the plan before anything is written.
    live.delete('img-104');
    await expect(run('organizer_apply_plan', { planId: plan.id })).rejects.toMatchObject({
      params: { code: 'plan_stale', count: 1 },
    });
    expect(applied).toEqual([]);
    expect(library.readOrganizerPlan(plan.id)!.skippedImageIds).toEqual(['img-104']);

    await run('organizer_apply_plan', { planId: plan.id });
    // The group's tags go to every image in <=100 chunks; an extra tag only to its image.
    expect(
      applied.map((call) => [call.imageIds.length, call.addTags, call.addToCollection]),
    ).toEqual([
      [100, ['prop'], 'Props'],
      [4, ['prop'], 'Props'],
      [1, ['umbrella'], undefined],
    ]);
    expect(applied[2]!.imageIds).toEqual(['img-0']);
    expect(library.readOrganizerPlan(plan.id)).toMatchObject({
      status: 'applied',
      operationIds: ['op-1', 'op-2', 'op-3'],
    });

    // A newer manual change blocks the run undo before anything is reversed.
    organizer.applyOrganizeBatch!({ source: 'ui', workspaceId: 'ws-a', imageIds: ['img-1'] });
    await expect(run('organizer_undo_run', { planId: plan.id })).rejects.toMatchObject({
      params: { code: 'newer_change', operationId: 'op-4' },
    });
    expect(undone).toEqual([]);
    history.at(-1)!.undone = true;
    await expect(run('organizer_undo_run', { planId: plan.id })).resolves.toMatchObject({
      status: 'undone',
    });
    expect(undone).toEqual(['op-3', 'op-2', 'op-1']);
  });
});
