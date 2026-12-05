import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';
import { openLibrary, type LocalLibrary } from './library';
import { runWizardTool, type WizardToolName } from './wizardTools';

vi.mock('bun:sqlite', async () => ({ Database: (await import('node:sqlite')).DatabaseSync }));

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1kAAAAASUVORK5CYII=';
const libraries: LocalLibrary[] = [];
const directories: string[] = [];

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
) => runWizardTool(library, name, { libraryId: library.status().libraryId, ...input }, now);

async function sessionWithPrompt(library: LocalLibrary) {
  const created = call(library, 'wizard_create_project', { name: 'Estudio' }) as {
    project: { id: string };
  };
  const opened = call(library, 'wizard_create_session', {
    workspaceId: created.project.id,
  }) as { session: { id: string } };
  return { workspaceId: created.project.id, sessionId: opened.session.id };
}

describe('Prompt Wizard MCP tools', () => {
  it('needs the libraryId of this library, except for wizard_status', async () => {
    const library = await tempLibrary();
    expect(runWizardTool(library, 'wizard_status', {})).toMatchObject({
      libraryId: library.status().libraryId,
      workspaceCount: 0,
    });
    expect(() =>
      call(library, 'wizard_create_project', { name: 'Otra', libraryId: crypto.randomUUID() }),
    ).toThrow(/libraryId/);
    expect(library.listWorkspaces()).toEqual([]);
  });

  it('binds a full report to the original image and rejects patches, mismatches and huge images', async () => {
    const library = await tempLibrary();
    const ids = await sessionWithPrompt(library);
    const wide = Buffer.from(PNG, 'base64');
    wide.writeUInt32BE(2561, 16);
    expect(() =>
      call(library, 'wizard_attach_image', {
        ...ids,
        bytes: wide.toString('base64'),
        mimeType: 'image/png',
      }),
    ).toThrow(/2560/);
    call(library, 'wizard_attach_image', { ...ids, bytes: PNG, mimeType: 'image/png' });

    const revision = library.revision();
    expect(() => call(library, 'wizard_compose_request', { ...ids, count: 1 })).toThrow(
      /no se infiere/i,
    );
    const composed = call(library, 'wizard_compose_request', {
      ...ids,
      providerId: 'claude-code',
      count: 1,
    }) as { request: { image: { base64: string } }; imageSha256: string };
    expect(library.revision()).toBe(revision);
    expect(composed.imageSha256).toHaveLength(64);

    expect(() =>
      call(library, 'wizard_save_report', {
        ...ids,
        request: composed.request,
        report: [{ op: 'replace', path: '/technicalAnalysis', value: 'parche' }],
      }),
    ).toThrow(/parche/);
    const session = () =>
      (
        library.readWorkspace(ids.workspaceId)!.sessions as {
          isAnalyzed: boolean;
          technicalAnalysis: string;
        }[]
      )[0];
    expect(session().isAnalyzed).toBe(false);

    const report = () => structuredClone(validVisualAnalysisOutput);
    expect(
      (
        call(library, 'wizard_save_report', {
          ...ids,
          request: composed.request,
          report: report(),
        }) as {
          analyzedAt: number;
        }
      ).analyzedAt,
    ).toBeGreaterThan(0);
    expect(session().isAnalyzed).toBe(true);
    expect(session().technicalAnalysis).toContain('hoja crema');

    // The save bumped the project version, so the same request is now stale.
    expect(() =>
      call(library, 'wizard_save_report', { ...ids, request: composed.request, report: report() }),
    ).toThrow(/cambió/);
    const swapped = {
      ...composed.request,
      image: { ...composed.request.image, base64: PNG.replace('A', 'B') },
    };
    expect(() =>
      call(library, 'wizard_save_report', { ...ids, request: swapped, report: report() }),
    ).toThrow(/no coincide/);
    expect(() =>
      call(library, 'wizard_save_report', {
        workspaceId: ids.workspaceId,
        sessionId: 'otra-sesion',
        request: composed.request,
        report: report(),
      }),
    ).toThrow(/sesión/);
  });
});
