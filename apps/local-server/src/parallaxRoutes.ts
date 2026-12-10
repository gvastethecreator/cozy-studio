import { Hono } from 'hono';
import type { ParallaxDepthModelFolderRequest } from '../../../packages/shared/src/parallax';
import { ParallaxDepthModelError, type ParallaxDepthModelService } from './parallaxDepthModel';

function errorBody(error: unknown) {
  if (error instanceof ParallaxDepthModelError)
    return { body: { error: error.message, code: error.code }, status: 400 as const };
  return {
    body: { error: 'The depth model request failed.', code: 'failed' },
    status: 500 as const,
  };
}

/** `/api/parallax`: the Parallax workflow's local depth model. Downloads only on a user click. */
export function createParallaxRoutes({ depthModel }: { depthModel: ParallaxDepthModelService }) {
  const routes = new Hono();

  routes.get('/depth-model', async (c) => c.json(await depthModel.status()));

  routes.put('/depth-model/folder', async (c) => {
    let body: ParallaxDepthModelFolderRequest;
    try {
      body = await c.req.json<ParallaxDepthModelFolderRequest>();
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

  routes.post('/depth-model/download', async (c) => {
    try {
      return c.json(await depthModel.startDownload(), 202);
    } catch (error) {
      const { body: payload, status } = errorBody(error);
      return c.json(payload, status);
    }
  });

  routes.post('/depth-model/cancel', async (c) => c.json(await depthModel.cancelDownload()));

  routes.delete('/depth-model', async (c) => {
    try {
      return c.json(await depthModel.removeModel());
    } catch (error) {
      const { body: payload, status } = errorBody(error);
      return c.json(payload, status);
    }
  });

  routes.get('/depth-model/file', async (c) => {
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
