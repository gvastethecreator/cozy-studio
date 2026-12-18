import { serverText } from '../../../packages/shared/src/serverMessages';
import { Hono, type Context } from 'hono';
import {
  LIBRARY_LOCATION_WAITING_MESSAGE,
  LIBRARY_WAITING_CODE,
  LIBRARY_WORKING_MESSAGE,
  type LibraryChoice,
  type LibraryQuestion,
  type LibraryWork,
  type LibraryWorkStep,
} from '../../../packages/shared/src/libraryLocation';
import {
  libraryProblem,
  libraryQuestion,
  readStoredLibraryFolder,
  type LibraryLocation,
} from './libraryLocation';
import { createLocalApiSecurityMiddleware, isLocalStudioAction } from './localApiSecurity';
import { createUiStaticHandler, resolveUiDistDir, uiDistIsReady } from './uiStaticRoutes';

const CHOICES: Record<LibraryQuestion['state'], LibraryChoice[]> = {
  copy: ['use-this', 'use-original', 'check-again'],
  incomplete: ['use-this', 'check-again'],
  'original-missing': ['use-this', 'check-again'],
  unconfirmed: ['use-this', 'check-again'],
  failed: ['use-this', 'use-original', 'check-again'],
};

/** A page of an earlier version gives up on a restart after eight minutes. */
const OLD_PAGE_PATIENCE_MS = 5 * 60_000;

type Ready = Extract<LibraryLocation, { waiting: false }>;

/**
 * All that Studio serves while it works on the data folder or waits for the user: the page, the
 * state, the question and the answer. This process has no Library open; every other call is
 * refused.
 */
export function createLibraryHoldApp(options: {
  opened: string;
  language?: LibraryWork['language'];
  run: (
    choice: LibraryChoice | 'start',
    onStep: (step: LibraryWorkStep) => void,
  ) => Promise<LibraryLocation>;
  /** The folder is settled and up to date: the full Studio can start. */
  onReady: (result: Ready) => void;
  /** A repair or a database update failed. */
  onFailed?: (question: LibraryQuestion) => void;
}) {
  const { opened } = options;
  const working: LibraryWork = {
    state: 'working',
    step: 'checking',
    opened: { path: opened },
    language: options.language ?? 'en',
  };
  let status: LibraryWork | LibraryQuestion = working;
  const startedAt = Date.now();
  const busy = () => status.state === 'working' || status.busy;

  async function work(choice: LibraryChoice | 'start') {
    const onStep = (step: LibraryWorkStep) => {
      status = { ...status, step } as typeof status;
    };
    try {
      const next = await options.run(choice, onStep);
      if (next.waiting) status = next.status;
      else {
        // The page waits for the full Studio to answer, so this app never says "ready" itself.
        status = { ...working, step: 'opening' };
        options.onReady(next);
        return;
      }
    } catch (error) {
      const failed = libraryQuestion(
        opened,
        readStoredLibraryFolder(opened) ?? opened,
        'failed',
        libraryProblem(error),
      );
      if (failed.waiting) status = failed.status;
    }
    if (status.state === 'failed') options.onFailed?.(status);
  }

  const app = new Hono();
  app.use('*', createLocalApiSecurityMiddleware());

  app.get('/api/library-location', (c) => c.json(status));
  app.post('/api/library-location', async (c) => {
    if (!isLocalStudioAction(c.req))
      return c.json(
        {
          error: 'Choose in the Studio page on this computer.',
          errorText: serverText('maintenance.localChoice'),
        },
        403,
      );
    const body = (await c.req.json().catch(() => null)) as { choice?: LibraryChoice } | null;
    const choice = body?.choice;
    if (status.state === 'working' || status.busy)
      return c.json(
        {
          error: 'Studio is already working on it.',
          errorText: serverText('maintenance.alreadyWorking'),
        },
        409,
      );
    if (!choice || !CHOICES[status.state].includes(choice))
      return c.json(
        { error: 'This choice is not offered.', errorText: serverText('maintenance.noChoice') },
        400,
      );
    // Keeping the original and looking again only look; the page says so.
    status = { ...status, busy: true, step: 'checking', error: null };
    void work(choice);
    return c.json(status, 202);
  });

  app.get('/api/health', (c) =>
    c.json({ ok: true, libraryDir: opened, libraryLocation: status.state }),
  );
  // A page of an earlier version waits for a restart by reading this. It keeps waiting while the
  // work runs, and reloads into this page when the user must answer or the wait gets long.
  app.get('/api/updates', (c) =>
    busy() && Date.now() - startedAt < OLD_PAGE_PATIENCE_MS
      ? refuse(c)
      : c.json({
          instanceId: `library-${process.pid}`,
          phase: 'idle',
          error: null,
          behind: 0,
          channel: 'releases',
          checkedAt: new Date().toISOString(),
          latestVersion: null,
          latestCommit: null,
          canUpdate: false,
        }),
  );
  app.get('/api/mcp/extension-tools', (c) => c.json({ tools: [] }));
  app.post('/api/mcp/call', async (c) => {
    const call = (await c.req.json().catch(() => null)) as { name?: string } | null;
    if (call?.name !== 'studio_status') return refuse(c);
    const server = { dataFolder: opened };
    if (status.state === 'working' || status.busy)
      return c.json({ server, updating: { reason: LIBRARY_WORKING_MESSAGE, step: status.step } });
    return c.json({
      server,
      waitingForUser: {
        reason: LIBRARY_LOCATION_WAITING_MESSAGE,
        state: status.state,
        openedFolder: status.opened,
        originalFolder: status.original,
      },
    });
  });
  function refuse(c: Context) {
    const working = busy();
    const error = working ? LIBRARY_WORKING_MESSAGE : LIBRARY_LOCATION_WAITING_MESSAGE;
    return c.json(
      {
        error,
        code: LIBRARY_WAITING_CODE,
        errorText: serverText(working ? 'maintenance.updatingFolder' : 'maintenance.chooseFolder'),
      },
      409,
    );
  }
  app.all('/api/*', refuse);
  app.all('/library/*', refuse);

  const rootDir = resolveUiDistDir();
  if (uiDistIsReady(rootDir)) app.on(['GET', 'HEAD'], '*', createUiStaticHandler({ rootDir }));
  return Object.assign(app, { begin: () => void work('start') });
}
