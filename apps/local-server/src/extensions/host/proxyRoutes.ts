import { Hono } from 'hono';
import type { ComfyStartEnv } from '../../comfyStatusRoutes';
import type { ExtensionHost } from './extensionHost';
import { answerError, EXTENSION_ID } from './routes';

/** `/api/ext/<id>/*`: static UI and asset files without a process, everything else to the child. */
export function createExtensionProxyRoutes(host: ExtensionHost) {
  const app = new Hono<ComfyStartEnv>();
  app.all('/:id/*', async (c) => {
    const id = c.req.param('id');
    if (!EXTENSION_ID.test(id))
      return c.json({ error: 'Unknown extension', code: 'extension_not_found' }, 404);
    const prefix = `/api/ext/${id}/`;
    const rest = c.req.path.startsWith(prefix) ? c.req.path.slice(prefix.length) : '';
    try {
      if (c.req.method === 'GET' && (rest.startsWith('ui/') || rest.startsWith('assets/'))) {
        const file = await host.staticFile(id, decodeURIComponent(rest));
        if (!file) return c.json({ error: 'Not found' }, 404);
        return c.body(file.body as Uint8Array<ArrayBuffer>, 200, {
          'Content-Type': file.contentType,
          // A dev rebuild must reach the next load; the bundles are small.
          'Cache-Control': 'no-cache',
        });
      }
      return await host.proxy(id, c.req.raw, rest, c.env?.waitForComfyStart);
    } catch (error) {
      return answerError(c, error);
    }
  });
  return app;
}
