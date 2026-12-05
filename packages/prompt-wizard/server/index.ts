// The one server door between Cozy and Prompt Wizard. Cozy imports this file lazily, only
// while the Prompt Wizard workflow module is on, so a turned-off module loads none of this code.
import { Database } from 'bun:sqlite';
import { existsSync, rmSync } from 'node:fs';
import { Hono } from 'hono';
import type { PromptWizardEvent } from '../../shared/src/types';
import { LibraryError, libraryHttpStatus } from './local/errors';
import { createLibraryHolder, type LibraryHolder } from './local/libraryHolder';
import { resolveLibraryFile } from './local/paths';
import { runWizardTool, WIZARD_TOOL_NAMES, type WizardToolName } from './local/wizardTools';
import { PROMPT_WIZARD_API_ROOT } from './requestTimeouts';
import { createPromptWizardRoutes } from './routes';
import { VisualAnalysisRuntime } from './visual/analysisRuntime';
import { executeVisualAnalysis, inspectVisualProviders } from './visual/providers';

export interface PromptWizardServerOptions {
  /** Cozy's own Codex executable (`resolveCodexExecutable`); the package imports nothing from apps/. */
  codexExecutable: string | null | undefined;
  /** Cozy's event channel, for `prompt_wizard.library_changed` and `prompt_wizard.analysis_progress`. */
  publishEvent?: (event: PromptWizardEvent) => void;
}

export interface PromptWizardToolResult {
  status: number;
  body: unknown;
}

export interface EraseLibraryResult {
  /** False when there was no library file to erase. */
  erased: boolean;
  /** The checked copy written before the erase, or null when nothing was erased. */
  backupPath: string | null;
}

export interface PromptWizardServer {
  /** Hono app with full paths under `/api/prompt-wizard/v1`; Cozy forwards the raw request to it. */
  routes: Hono;
  toolNames: readonly WizardToolName[];
  runTool(name: WizardToolName, args: Record<string, unknown>): Promise<PromptWizardToolResult>;
  /** Backs up `library.sqlite`, checks that the copy reads back, then deletes the library. */
  eraseLibrary(): Promise<EraseLibraryResult>;
  close(): Promise<void>;
}

export function createPromptWizardServer(options: PromptWizardServerOptions): PromptWizardServer {
  // One owner of the library for the UI routes and the wizard_ tools. eraseLibrary swaps it for a
  // fresh holder, so the routes keep a stable handle that forwards to the current one.
  let holder = createLibraryHolder();
  const library: LibraryHolder = {
    get: () => holder.get(),
    run: (operation) => holder.run(operation),
    close: () => holder.close(),
  };
  const runtime = new VisualAnalysisRuntime(
    { inspect: inspectVisualProviders, analyze: executeVisualAnalysis },
    { codexExecutable: options.codexExecutable ?? undefined },
  );
  const wizard = createPromptWizardRoutes(runtime, library);
  let erasing: Promise<EraseLibraryResult> | null = null;

  const routes = new Hono();
  routes.post(`${PROMPT_WIZARD_API_ROOT}/library/erase`, async (context) => {
    if (context.req.header('X-Requested-With') !== 'PromptWizard') {
      return context.json({ schemaVersion: 1, code: 'forbidden' }, 403);
    }
    try {
      return context.json({ schemaVersion: 1, ...(await eraseLibrary()) });
    } catch (error) {
      const message = error instanceof LibraryError ? error.message.slice(0, 500) : undefined;
      return context.json({ schemaVersion: 1, code: 'erase_failed', message }, 500);
    }
  });
  routes.route(PROMPT_WIZARD_API_ROOT, wizard.routes);

  function eraseLibrary() {
    erasing ??= (async () => {
      // Waits for running operations and closes the file; calls that arrive meanwhile fail
      // instead of opening it again.
      await holder.close();
      try {
        const file = resolveLibraryFile();
        if (!existsSync(file)) return { erased: false, backupPath: null };
        const backupPath = backupLibraryFile(file);
        try {
          for (const suffix of ['', '-wal', '-shm']) rmSync(`${file}${suffix}`, { force: true });
        } catch (error) {
          const reason = error instanceof Error ? ` (${error.message})` : '';
          throw new LibraryError(
            'invalid',
            `No se pudo borrar la biblioteca${reason}. La copia de seguridad está en ${backupPath}.`,
          );
        }
        return { erased: true, backupPath };
      } finally {
        holder = createLibraryHolder();
      }
    })().finally(() => {
      erasing = null;
    });
    return erasing;
  }

  return {
    routes,
    toolNames: WIZARD_TOOL_NAMES,
    async runTool(name, args) {
      try {
        return {
          status: 200,
          body: await library.run((opened) => runWizardTool(opened, name, args)),
        };
      } catch (error) {
        if (error instanceof LibraryError) {
          return { status: libraryHttpStatus(error), body: { error: error.message.slice(0, 500) } };
        }
        return {
          status: 500,
          body: { error: 'The Prompt Wizard library could not complete the call.' },
        };
      }
    },
    eraseLibrary,
    async close() {
      await wizard.close();
      await holder.close();
    },
  };
}

/** Writes `<file>.bak-<date>` with VACUUM INTO and checks the copy before anything is deleted. */
function backupLibraryFile(file: string): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  let target = `${file}.bak-${stamp}`;
  for (let index = 2; existsSync(target); index += 1) target = `${file}.bak-${stamp}-${index}`;
  try {
    const source = new Database(file, { readonly: true });
    let expected: number[];
    try {
      expected = countRows(source);
      source.prepare('VACUUM INTO ?').run(target);
    } finally {
      source.close(true);
    }
    const copy = new Database(target, { readonly: true });
    try {
      const check = copy.prepare('PRAGMA integrity_check').get() as Record<string, unknown> | null;
      if (!check || Object.values(check)[0] !== 'ok') throw new Error('integrity_check');
      if (countRows(copy).join() !== expected.join()) throw new Error('row counts');
    } finally {
      copy.close(true);
    }
    return target;
  } catch (error) {
    try {
      rmSync(target, { force: true });
    } catch {
      /* A locked partial copy must not hide the error below. */
    }
    const reason = error instanceof Error ? ` (${error.message})` : '';
    throw new LibraryError(
      'invalid',
      `No se pudo crear la copia de seguridad ${target}${reason}. La biblioteca no se borró.`,
    );
  }
}

function countRows(database: Database): number[] {
  return ['documents', 'meta'].map((table) => {
    const row = database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
    return Number(row.n);
  });
}
