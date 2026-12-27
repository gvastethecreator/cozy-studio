import { errorServerText } from '../../../../../packages/shared/src/serverMessages';
import { bodyLimit } from 'hono/body-limit';
import { Hono, type Context } from 'hono';
import type { CodeExtensionsResponse } from '../../../../../packages/shared/src/extensionApi/api';
import { COMFY_INSTALL_ID_PATTERN } from '../../../../../packages/shared/src/extensionApi/comfyLauncher';
import { ComfyLaunchError, type ComfyLauncher } from './comfyLauncher';
import { publishEvent } from '../../events';
import type { ExtensionHost } from './extensionHost';
import { RuntimeError } from './runtime/errors';
import type { ExtensionRuntimeManager } from './runtime/manager';
import { cleanText } from './librarySave';
import { ExtensionHostError } from './supervisor';
import { ExtensionTrustError } from './trustStore';

// Settings → Extensions management of code extensions and the React shim modules for extension UI
// bundles (ADR 0016). `proxyRoutes.ts` holds the `/api/ext/<id>/*` door to each extension.

export const EXTENSION_ID = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const ID = EXTENSION_ID;
const MODEL_ID = /^[a-z0-9][a-z0-9.-]{0,63}$/;
const REQUEST_ID = /^rtq_[a-f0-9-]{1,36}$/;

export function answerError(c: Context, error: unknown) {
  if (error instanceof ExtensionTrustError)
    return c.json({ error: error.message, code: 'extension_unavailable' }, 503);
  if (
    error instanceof ExtensionHostError ||
    error instanceof RuntimeError ||
    error instanceof ComfyLaunchError
  )
    return c.json(
      { error: error.message, code: error.code, errorText: errorServerText(error) },
      error.status,
    );
  throw error;
}

const GRANT_REQUEST_ID = /^cgr_[a-f0-9-]{36}$/;

/**
 * The per-install grant of `comfy.launch` (API 1.6.0): the card's Allow and Not now, and Revoke.
 * Each is the user's click; agents only cause a card by asking to start and read it in studio_comfy.
 */
function comfyGrantRoutes(app: Hono, host: ExtensionHost, comfy: ComfyLauncher) {
  const requestId = (c: Context) => {
    const id = c.req.param('requestId') ?? '';
    if (!GRANT_REQUEST_ID.test(id)) throw new ComfyLaunchError('request_not_found');
    return id;
  };
  const state = async () => comfy.state(await host.comfyLaunchTitles());
  app.get('/comfy', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await state());
  });
  app.post('/comfy/requests/:requestId/allow', async (c) => {
    try {
      await comfy.allow(requestId(c));
      return c.json(await state());
    } catch (error) {
      return answerError(c, error);
    }
  });
  app.delete('/comfy/requests/:requestId', async (c) => {
    try {
      comfy.dismiss(requestId(c));
      return c.json(await state());
    } catch (error) {
      return answerError(c, error);
    }
  });
  app.delete('/extensions/:id/comfy/grants/:installId', async (c) => {
    const id = c.req.param('id');
    const installId = c.req.param('installId');
    if (!ID.test(id) || !COMFY_INSTALL_ID_PATTERN.test(installId))
      return answerError(c, new ComfyLaunchError('unknown_install'));
    await comfy.revoke(id, installId);
    return c.json(await state());
  });
}

/**
 * The model runtime of an enabled extension (`ctx.runtime`). Status, folder options and agent
 * requests are agent paths; the folder, download, cancel, removal and request confirmation are the
 * user's clicks in Settings → Extensions.
 */
function runtimeRoutes(app: Hono, host: ExtensionHost, runtime: ExtensionRuntimeManager) {
  const target = (c: Context) => {
    const id = c.req.param('id') ?? '';
    if (!ID.test(id)) throw new ExtensionHostError('extension_not_found', 'Unknown extension', 404);
    return host.runtimeTarget(id);
  };
  const handle =
    (run: (c: Context, ext: Awaited<ReturnType<typeof target>>) => Promise<unknown>) =>
    async (c: Context) => {
      try {
        return c.json(await run(c, await target(c)));
      } catch (error) {
        return answerError(c, error);
      }
    };
  const body = async (c: Context) =>
    ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const modelId = (value: unknown) => {
    if (typeof value !== 'string' || !MODEL_ID.test(value)) throw new RuntimeError('unknown_model');
    return value;
  };
  const requestId = (value: unknown) => {
    if (typeof value !== 'string' || !REQUEST_ID.test(value))
      throw new RuntimeError('request_not_found');
    return value;
  };

  app.get(
    '/extensions/:id/runtime',
    handle((_c, ext) => runtime.status(ext)),
  );
  app.get(
    '/extensions/:id/runtime/folders',
    handle((c, ext) => {
      const model = c.req.query('modelId');
      return runtime.folderOptions(ext, model ? modelId(model) : undefined);
    }),
  );
  app.put(
    '/extensions/:id/runtime/folder',
    handle(async (c, ext) => {
      const { folder } = await body(c);
      if (folder !== null && typeof folder !== 'string') throw new RuntimeError('folder_invalid');
      return runtime.setFolder(ext, folder);
    }),
  );
  app.post(
    '/extensions/:id/runtime/download',
    handle(async (c, ext) => runtime.download(ext, modelId((await body(c)).modelId))),
  );
  app.post(
    '/extensions/:id/runtime/cancel',
    handle((_c, ext) => runtime.cancel(ext)),
  );
  app.delete(
    '/extensions/:id/runtime/models/:modelId',
    handle((c, ext) => runtime.remove(ext, modelId(c.req.param('modelId')))),
  );
  app.post(
    '/extensions/:id/runtime/requests',
    handle(async (c, ext) => {
      const input = await body(c);
      if (input.action !== 'download' && input.action !== 'remove')
        throw new ExtensionHostError('invalid_arguments', 'action is download or remove', 400);
      if (input.folder !== undefined && input.folder !== null && typeof input.folder !== 'string')
        throw new RuntimeError('folder_invalid');
      return runtime.request(ext, {
        action: input.action,
        modelId: modelId(input.modelId),
        folder: (input.folder as string | null | undefined) ?? null,
        ...(typeof input.note === 'string' ? { note: input.note } : {}),
      });
    }),
  );
  app.post(
    '/extensions/:id/runtime/requests/:requestId/confirm',
    handle((c, ext) => runtime.confirmRequest(ext, requestId(c.req.param('requestId')))),
  );
  app.delete(
    '/extensions/:id/runtime/requests/:requestId',
    handle((c, ext) => runtime.dismissRequest(ext, requestId(c.req.param('requestId')))),
  );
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

export function createExtensionHostRoutes(
  host: ExtensionHost,
  runtime?: ExtensionRuntimeManager,
  comfy?: ComfyLauncher,
) {
  const app = new Hono();
  if (runtime) runtimeRoutes(app, host, runtime);
  if (comfy) comfyGrantRoutes(app, host, comfy);
  app.get('/extensions', async (c) => c.json<CodeExtensionsResponse>(await host.list()));
  app.post('/extensions/:id/output-review', async (c) => {
    const id = c.req.param('id');
    if (!ID.test(id)) return c.json({ error: 'Unknown extension' }, 404);
    c.header('Cache-Control', 'no-store');
    try {
      return c.json(await host.reviewOutput(id, await c.req.json().catch(() => null)));
    } catch (error) {
      return answerError(c, error);
    }
  });
  const fromStudioPage = (c: Context) => {
    const site = c.req.header('sec-fetch-site');
    return site === 'same-origin' || site === 'same-site';
  };
  app.post(
    '/extensions/:id/analysis/authorize',
    bodyLimit({ maxSize: 24 * 1024 * 1024 }),
    async (c) => {
      const id = c.req.param('id');
      if (!ID.test(id)) return c.json({ error: 'Unknown extension' }, 404);
      c.header('Cache-Control', 'no-store');
      try {
        if (!fromStudioPage(c))
          throw new ExtensionHostError('permission_denied', "Use Studio's page.", 403);
        if (c.req.header('content-type')?.split(';')[0]?.trim() !== 'application/json')
          throw new ExtensionHostError('invalid_arguments', 'Send a JSON analysis request.', 400);
        const input = await c.req.json().catch(() => null);
        return c.json(await host.authorizeAnalysis(id, input));
      } catch (error) {
        return answerError(c, error);
      }
    },
  );
  // API 1.20.0: save one PNG a view made. Studio's dialog calls these two routes; a review id
  // never goes to the extension, and every answer is bound to the review it came from.
  app.post('/extensions/:id/library-save/review', async (c) => {
    const id = c.req.param('id');
    if (!ID.test(id)) return c.json({ error: 'Unknown extension' }, 404);
    c.header('Cache-Control', 'no-store');
    try {
      if (!fromStudioPage(c))
        throw new ExtensionHostError('permission_denied', "Use Studio's page.", 403);
      if (c.req.header('content-type')?.split(';')[0]?.trim() !== 'image/png')
        throw new ExtensionHostError('invalid_arguments', 'Send one PNG.', 400);
      const sourceImageId = c.req.query('sourceImageId') ?? null;
      const workspaceId = c.req.query('workspaceId');
      if (!workspaceId || workspaceId.length > 200 || (sourceImageId?.length ?? 0) > 200)
        throw new ExtensionHostError(
          'invalid_arguments',
          'Name the workspace and the source.',
          400,
        );
      return c.json(
        await host.reviewLibrarySave(id, {
          bytes: new Uint8Array(await c.req.arrayBuffer()),
          workspaceId,
          sourceImageId: sourceImageId || null,
          title: cleanText(c.req.query('title'), 120),
          relation: cleanText(c.req.query('relation'), 32),
        }),
      );
    } catch (error) {
      return answerError(c, error);
    }
  });
  app.post('/extensions/:id/library-save/answer', async (c) => {
    const id = c.req.param('id');
    if (!ID.test(id)) return c.json({ error: 'Unknown extension' }, 404);
    c.header('Cache-Control', 'no-store');
    try {
      if (!fromStudioPage(c))
        throw new ExtensionHostError('permission_denied', "Use Studio's page.", 403);
      const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
      // Exactly the review id and the answer: nothing else can change what the dialog showed.
      if (
        !body ||
        Object.keys(body).sort().join() !== 'accept,reviewId' ||
        typeof body.reviewId !== 'string' ||
        typeof body.accept !== 'boolean'
      )
        throw new ExtensionHostError('invalid_arguments', 'Send reviewId and accept.', 400);
      return c.json(await host.answerLibrarySave(id, body.reviewId, body.accept));
    } catch (error) {
      return answerError(c, error);
    }
  });
  app.post('/extensions/:id/enable', async (c) => {
    const id = c.req.param('id');
    if (!ID.test(id)) return c.json({ error: 'Unknown extension' }, 404);
    const body = (await c.req.json().catch(() => null)) as {
      version?: unknown;
      permissions?: unknown;
      workflowSha256?: unknown;
      providerApprovalId?: unknown;
    } | null;
    if (
      typeof body?.version !== 'string' ||
      (body.workflowSha256 !== undefined && typeof body.workflowSha256 !== 'string') ||
      (body.providerApprovalId !== undefined && typeof body.providerApprovalId !== 'string') ||
      !Array.isArray(body.permissions) ||
      !body.permissions.every((permission) => typeof permission === 'string')
    )
      return c.json({ error: 'Send the version and permissions the user approved' }, 400);
    try {
      const extension = await host.enable(id, {
        version: body.version,
        permissions: body.permissions,
        workflowSha256: body.workflowSha256,
        providerApprovalId: body.providerApprovalId,
      });
      publishEvent('extensions.changed', { id });
      return c.json(extension);
    } catch (error) {
      return answerError(c, error);
    }
  });
  for (const action of ['disable', 'reload'] as const) {
    app.post(`/extensions/:id/${action}`, async (c) => {
      const id = c.req.param('id');
      if (!ID.test(id)) return c.json({ error: 'Unknown extension' }, 404);
      try {
        await host[action](id);
        if (action === 'disable') publishEvent('extensions.changed', { id });
        return c.body(null, 204);
      } catch (error) {
        return answerError(c, error);
      }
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
