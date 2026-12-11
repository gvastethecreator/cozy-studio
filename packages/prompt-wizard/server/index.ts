// The one server door between Cozy and Prompt Wizard. Cozy imports this file lazily, only
// while the Prompt Wizard workflow module is on, so a turned-off module loads none of this code.
import { Database } from 'bun:sqlite';
import { existsSync, rmSync } from 'node:fs';
import { Hono } from 'hono';
import type { PromptWizardEvent } from '../../shared/src/types';
import type { CozyCatalogAccess } from './local/cozyCatalog';
import { LibraryError, libraryHttpStatus } from './local/errors';
import { createLibraryHolder, type LibraryHolder } from './local/libraryHolder';
import { resolveLibraryFile } from './local/paths';
import { runWizardTool, WIZARD_TOOL_NAMES, type WizardToolName } from './local/wizardTools';
import { PROMPT_WIZARD_API_ROOT } from '../domain/analysis/limits';
import { createLocalModelManager } from './localModels';
import { createPromptWizardRoutes } from './routes';
import { VisualAnalysisRuntime } from './visual/analysisRuntime';
import type { ChatgptChatAccess } from './visual/chatgptVisual';
import { executeVisualAnalysis, inspectVisualProviders } from './visual/providers';

export type { ChatgptChatAccess, ChatgptTurn } from './visual/chatgptVisual';

export interface PromptWizardServerOptions {
  /** Cozy's own Codex executable (`resolveCodexExecutable`); the package imports nothing from apps/. */
  codexExecutable: string | null | undefined;
  /** Cozy's event channel, for `prompt_wizard.library_changed` and `prompt_wizard.analysis_progress`. */
  publishEvent?: (event: PromptWizardEvent) => void;
  /** Cozy's server log: analysis outcomes, codes and time per phase, never image content. */
  log?: (level: 'info' | 'warn', message: string) => void;
  /** Cozy's catalog: reads a Library image by id and imports a new reference. */
  catalog?: CozyCatalogAccess;
  /** Cozy's Library roots; the local models folder may not be inside one. */
  protectedRoots?: () => string[];
  /** Running Cozy jobs that use the local GPU (ComfyUI), read only: the engine waits for them. */
  cozyGpuJobs?: () => number;
  /** Studio's ChatGPT sign-in, usage read and HTTP call, for chat turns only. */
  chatgpt?: ChatgptChatAccess;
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
  // The local model manager (plan 6.2). It starts no process and downloads nothing on its own.
  const localModels = createLocalModelManager({
    protectedRoots: options.protectedRoots,
    cozyGpuJobs: options.cozyGpuJobs,
    log: options.log,
  });
  // The local provider's client reaches the engine through `localModels.ensureEngine()`.
  const engineAccess = { localModels, chatgpt: options.chatgpt };
  const runtime = new VisualAnalysisRuntime(
    {
      inspect: (inspection) => inspectVisualProviders({ ...inspection, ...engineAccess }),
      analyze: (request, run) => executeVisualAnalysis(request, { ...run, ...engineAccess }),
    },
    { codexExecutable: options.codexExecutable ?? undefined },
  );
  const wizard = createPromptWizardRoutes(runtime, library, {
    publishEvent: options.publishEvent,
    log: options.log,
    catalog: options.catalog,
    localModels,
  });
  let erasing: Promise<EraseLibraryResult> | null = null;

  const routes = new Hono();
  routes.route(PROMPT_WIZARD_API_ROOT, wizard.routes);

  // Cozy serves the erase outside the module prefix, so it also works with the module off.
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
          throw new LibraryError('invalid', 'libraryDeleteFailed', {
            detail: reason,
            path: backupPath,
          });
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
        const { body, revision, changed } = await library.run(async (opened) => {
          const before = opened.revision();
          const result = await runWizardTool(opened, name, args, options.catalog);
          const after = opened.revision();
          return { body: result, revision: after, changed: after !== before };
        });
        // An agent's write reaches open Wizard tabs through Cozy's event channel.
        if (changed) {
          try {
            options.publishEvent?.({
              type: 'prompt_wizard.library_changed',
              payload: { revision },
            });
          } catch {
            /* Events are a hint; the tool call already succeeded. */
          }
        }
        return { status: 200, body };
      } catch (error) {
        if (error instanceof LibraryError) {
          return {
            status: libraryHttpStatus(error),
            body: {
              error: error.message.slice(0, 500),
              reason: error.reason,
              params: error.params,
              ...(typeof error.params.code === 'string' ? { code: error.params.code } : {}),
            },
          };
        }
        return {
          status: 500,
          body: { error: 'The Prompt Wizard library could not complete the call.' },
        };
      }
    },
    eraseLibrary,
    // Shutdown and turning the module off (V11): routes, analysis, downloads, the engine process
    // and the library all stop here.
    async close() {
      await wizard.close();
      await localModels.close();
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
    throw new LibraryError('invalid', 'backupWriteFailed', { detail: reason, path: target });
  }
}

function countRows(database: Database): number[] {
  const tables = new Set(
    (
      database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
        name: string;
      }[]
    ).map((row) => row.name),
  );
  // v4 adds `sessions` and `images`, v5 the chats and the shelf; an older file has fewer.
  return ['documents', 'meta', 'sessions', 'images', 'chats', 'chat_turns', 'saved_prompts']
    .filter((table) => tables.has(table))
    .map((table) => {
      const row = database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
      return Number(row.n);
    });
}
