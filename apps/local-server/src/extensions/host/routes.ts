import { Hono, type Context } from 'hono';
import type { CodeExtensionsResponse } from '../../../../../packages/shared/src/extensionApi/api';
import type { ExtensionHost } from './extensionHost';
import { ExtensionHostError } from './supervisor';

// Settings → Extensions management of code extensions and the React shim modules for extension UI
// bundles (ADR 0016). `proxyRoutes.ts` holds the `/api/ext/<id>/*` door to each extension.

export const EXTENSION_ID = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const ID = EXTENSION_ID;

export function answerError(c: Context, error: unknown) {
  if (error instanceof ExtensionHostError)
    return c.json({ error: error.message, code: error.code }, error.status);
  throw error;
}

const SHIM_MODULES: Record<string, { specifier: string; load: () => Promise<object> }> = {
  react: { specifier: 'react', load: () => import('react') },
  'react-jsx-runtime': { specifier: 'react/jsx-runtime', load: () => import('react/jsx-runtime') },
  'react-jsx-dev-runtime': {
    specifier: 'react/jsx-dev-runtime',
    load: async () => ({ jsxDEV: null, Fragment: null }),
  },
  'react-dom': { specifier: 'react-dom', load: () => import('react-dom') },
  'react-dom-client': { specifier: 'react-dom/client', load: () => import('react-dom/client') },
};
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const shimCache = new Map<string, string>();

/**
 * A module that re-exports the page's own copy of a React module from the registry the extension
 * loader sets on `globalThis`, so every extension shares Studio's React and hooks keep working.
 * The export names come from the server's copy, which is the same package version.
 */
async function shimSource(name: string) {
  const cached = shimCache.get(name);
  if (cached) return cached;
  const shim = SHIM_MODULES[name];
  if (!shim) return null;
  const names = Object.keys(await shim.load()).filter(
    (key) => key !== 'default' && IDENTIFIER.test(key),
  );
  const source = [
    `const m = globalThis.__COZY_EXTENSION_HOST__?.modules?.[${JSON.stringify(shim.specifier)}];`,
    `if (!m) throw new Error('Cozy Studio has not loaded ${shim.specifier} for extensions.');`,
    'export default m.default ?? m;',
    names.length ? `export const { ${names.join(', ')} } = m;` : '',
    '',
  ].join('\n');
  shimCache.set(name, source);
  return source;
}

export function createExtensionHostRoutes(host: ExtensionHost) {
  const app = new Hono();
  app.get('/extensions', async (c) => c.json<CodeExtensionsResponse>(await host.list()));
  app.post('/extensions/:id/enable', async (c) => {
    const id = c.req.param('id');
    if (!ID.test(id)) return c.json({ error: 'Unknown extension' }, 404);
    const body = (await c.req.json().catch(() => null)) as {
      version?: unknown;
      permissions?: unknown;
    } | null;
    if (
      typeof body?.version !== 'string' ||
      !Array.isArray(body.permissions) ||
      !body.permissions.every((permission) => typeof permission === 'string')
    )
      return c.json({ error: 'Send the version and permissions the user approved' }, 400);
    try {
      return c.json(
        await host.enable(id, { version: body.version, permissions: body.permissions }),
      );
    } catch (error) {
      return answerError(c, error);
    }
  });
  for (const action of ['disable', 'reload'] as const) {
    app.post(`/extensions/:id/${action}`, async (c) => {
      const id = c.req.param('id');
      if (!ID.test(id)) return c.json({ error: 'Unknown extension' }, 404);
      await host[action](id);
      return c.body(null, 204);
    });
  }
  app.post('/extensions/:id/erase-data', async (c) => {
    try {
      return c.json(await host.eraseData(c.req.param('id')));
    } catch (error) {
      return answerError(c, error);
    }
  });
  app.delete('/extensions/:id', async (c) => {
    try {
      await host.remove(c.req.param('id'));
      return c.body(null, 204);
    } catch (error) {
      return answerError(c, error);
    }
  });
  app.get('/shims/:file', async (c) => {
    const file = c.req.param('file');
    const source = file.endsWith('.js') ? await shimSource(file.slice(0, -3)) : null;
    if (!source) return c.json({ error: 'Not found' }, 404);
    return c.body(source, 200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
  });
  return app;
}
