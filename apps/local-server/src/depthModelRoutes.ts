import { Hono } from 'hono';
import type { DepthModelFolderRequest } from '../../../packages/shared/src/depthModel';
import { DepthModelError, type DepthModelService } from './depthModel';

function errorBody(error: unknown) {
  if (error instanceof DepthModelError)
    return { body: { error: error.message, code: error.code }, status: 400 as const };
  return {
    body: { error: 'The depth model request failed.', code: 'failed' },
    status: 500 as const,
  };
}

/** `/api/depth-model`: the shared local depth model. Downloads only on a user click. */
export function createDepthModelRoutes({ depthModel }: { depthModel: DepthModelService }) {
  const routes = new Hono();

  routes.get('/', async (c) => c.json(await depthModel.status()));

  routes.put('/folder', async (c) => {
    let body: DepthModelFolderRequest;
    try {
      body = await c.req.json<DepthModelFolderRequest>();
    } catch {
      return c.json({ error: 'Invalid request body', code: 'invalid_json' }, 400);
    }
    if (body?.folder !== null && typeof body?.folder !== 'string')
      return c.json({ error: 'folder must be a string or null', code: 'folder_invalid' }, 400);
    try {
      return c.json(await depthModel.setFolder(body.folder));
    } catch (error) {
      const { body: payload, status } = errorBody(error);
      return c.json(payload, status);
    }
  });

  routes.post('/download', async (c) => {
    try {
      return c.json(await depthModel.startDownload(), 202);
    } catch (error) {
      const { body: payload, status } = errorBody(error);
      return c.json(payload, status);
    }
  });

  routes.post('/cancel', async (c) => c.json(await depthModel.cancelDownload()));

  routes.delete('/', async (c) => {
    try {
      return c.json(await depthModel.removeModel());
    } catch (error) {
      const { body: payload, status } = errorBody(error);
      return c.json(payload, status);
    }
  });

  routes.get('/file', async (c) => {
    const file = await depthModel.readVerifiedModelPath();
    if (!file)
      return c.json(
        { error: 'The depth model is not downloaded or does not match.', code: 'model_missing' },
        404,
      );
    return new Response(Bun.file(file), {
      headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' },
    });
  });

  return routes;
}
