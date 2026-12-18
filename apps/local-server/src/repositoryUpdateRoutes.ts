import { Hono } from 'hono';
import { errorServerText, serverText } from '../../../packages/shared/src/serverMessages';
import type { RepositoryUpdates } from './repositoryUpdates';

/** `stop` shuts Studio down the way Ctrl+C does; without it, Studio cannot stop itself. */
export function createRepositoryUpdateRoutes(updates: RepositoryUpdates, stop?: () => void) {
  const routes = new Hono();
  routes.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    // A browser form cannot send this header across sites, so it guards these POSTs against CSRF.
    if (c.req.method === 'POST' && !c.req.header('Content-Type')?.startsWith('application/json')) {
      return c.json(
        {
          error:
            'Send the header Content-Type: application/json. The body can be empty or {}; only /apply and /restart read it.',
        },
        415,
      );
    }
    await next();
  });
  routes.get('/', (c) => c.json(updates.status()));
  // The checked scenes of the releases that the status lists. JSON only: the art is a string inside
  // it, never a file of its own, so it cannot be opened as an image from this address.
  routes.get('/showcase', (c) => {
    c.header('X-Content-Type-Options', 'nosniff');
    return c.json({ showcases: updates.showcase() });
  });
  routes.post('/check', async (c) => c.json(await updates.check()));
  routes.post('/apply', async (c) => {
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    if (!body || typeof body.commit !== 'string' || !/^[a-f0-9]{40,64}$/.test(body.commit)) {
      return c.json(
        { error: 'Check for updates before updating.', errorText: serverText('update.checkFirst') },
        400,
      );
    }
    try {
      return c.json(updates.apply(body.commit, body.force === true), 202);
    } catch (error) {
      return c.json({ error: (error as Error).message, errorText: errorServerText(error) }, 409);
    }
  });
  routes.post('/restart', async (c) => {
    const body = await c.req.json<Record<string, unknown>>().catch(() => null);
    try {
      return c.json(updates.restart(body?.force === true), 202);
    } catch (error) {
      return c.json({ error: (error as Error).message, errorText: errorServerText(error) }, 409);
    }
  });
  routes.post('/stop', (c) => {
    if (!stop)
      return c.json(
        { error: 'This Studio cannot stop itself.', errorText: serverText('update.cannotStop') },
        409,
      );
    // Stopping mid-update would cut the merge, the install or the staging of the new app.
    if (updates.status().phase === 'updating') {
      return c.json(
        {
          error: 'An update operation is already running.',
          errorText: serverText('update.running'),
        },
        409,
      );
    }
    // Allow the accepted response to reach the caller before closing HTTP.
    setTimeout(stop, 500);
    return c.json({ stopping: true }, 202);
  });
  return routes;
}
