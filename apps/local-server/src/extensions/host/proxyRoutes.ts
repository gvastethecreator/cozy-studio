import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { Hono, type Context } from 'hono';
import type {
  ExtensionRuntimeStatus,
  ExtensionRuntimeUiStatus,
} from '../../../../../packages/shared/src/extensionApi/runtime';
import type { ComfyStartEnv } from '../../comfyStatusRoutes';
import type { ExtensionHost } from './extensionHost';
import { RuntimeError } from './runtime/errors';
import type { ExtensionRuntimeManager, RuntimeExtension } from './runtime/manager';
import { isLocalStudioAction } from '../../localApiSecurity';
import { answerError, EXTENSION_ID } from './routes';

/** One `bytes=` range of a file of `size` bytes: `null` when absent or not understood, `'bad'` when unsatisfiable. */
export function parseByteRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | 'bad' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '');
  if (!match || (match[1] === '' && match[2] === '')) return null;
  let start: number;
  let end: number;
  if (match[1] === '') {
    // A suffix range: the last N bytes.
    const length = Number(match[2]);
    if (length === 0) return 'bad';
    start = Math.max(0, size - length);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  return start >= size || start > end ? 'bad' : { start, end };
}

const toUiStatus = (status: ExtensionRuntimeStatus): ExtensionRuntimeUiStatus => ({
  kind: status.kind,
  models: status.models.map((model) => ({
    id: model.id,
    label: model.label,
    license: model.license,
    bytes: model.bytes,
    installed: model.installed,
    files: model.files,
  })),
  job: status.job
    ? {
        state: status.job.state,
        phase: status.job.phase,
        modelId: status.job.modelId,
        bytesDone: status.job.bytesDone,
        totalBytes: status.job.totalBytes,
        bytesPerSecond: status.job.bytesPerSecond,
        error: status.job.error,
      }
    : null,
});

/**
 * The model files of a `files` runtime (API 1.19.0), for the owning extension's own UI.
 * Caller check: the same one as `ui/` and `assets/` below. Studio's local API middleware accepts
 * only loopback hosts and allowed origins, and the extension id is part of the path (`api.url`
 * builds it). The id must name an enabled extension with the `runtime` permission and the `files`
 * kind, and the file name must be one of that extension's catalog files. Anything else is a 404.
 */
function runtimeFileRoutes(
  app: Hono<ComfyStartEnv>,
  host: ExtensionHost,
  runtime: ExtensionRuntimeManager,
) {
  const notFound = (c: Context) => c.json({ error: 'Not found' }, 404);
  /** The extension when it is enabled with a `files` runtime; any refusal reads as unknown. */
  async function filesTarget(id: string): Promise<RuntimeExtension | null> {
    if (!EXTENSION_ID.test(id)) return null;
    try {
      const ext = await host.runtimeTarget(id);
      return ext.kind === 'files' ? ext : null;
    } catch {
      return null;
    }
  }
  const answerStatus = (c: Context, status: ExtensionRuntimeStatus) => {
    c.header('Cache-Control', 'no-store');
    return c.json(toUiStatus(status));
  };
  const modelIdOf = async (c: Context) => {
    const body = (await c.req.json().catch(() => null)) as { modelId?: unknown } | null;
    if (typeof body?.modelId !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,63}$/.test(body.modelId))
      throw new RuntimeError('unknown_model');
    return body.modelId;
  };

  app.get('/:id/runtime', async (c) => {
    const ext = await filesTarget(c.req.param('id'));
    if (!ext) return notFound(c);
    try {
      return answerStatus(c, await runtime.status(ext));
    } catch (error) {
      return answerError(c, error);
    }
  });
  // The click on "Download" in the view is the user's confirmation; the catalog fixes what is fetched.
  app.post('/:id/runtime/download', async (c) => {
    const ext = await filesTarget(c.req.param('id'));
    if (!ext) return notFound(c);
    try {
      return answerStatus(c, await runtime.download(ext, await modelIdOf(c)));
    } catch (error) {
      return answerError(c, error);
    }
  });
  app.post('/:id/runtime/cancel', async (c) => {
    const ext = await filesTarget(c.req.param('id'));
    if (!ext) return notFound(c);
    try {
      return answerStatus(c, await runtime.cancel(ext));
    } catch (error) {
      return answerError(c, error);
    }
  });
  app.get('/:id/runtime/files/:fileName', async (c) => {
    const ext = await filesTarget(c.req.param('id'));
    // Only a file that passed its size and SHA-256 check; never a `.part` file.
    const file = ext ? await runtime.verifiedFile(ext, c.req.param('fileName')) : null;
    if (!file) return notFound(c);
    const range = parseByteRange(c.req.header('range'), file.size);
    const headers: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Cross-Origin-Resource-Policy': 'same-site',
    };
    if (range === 'bad')
      return c.body(null, 416, { ...headers, 'Content-Range': `bytes */${file.size}` });
    const { start, end } = range ?? { start: 0, end: file.size - 1 };
    const body = Readable.toWeb(createReadStream(file.path, { start, end })) as ReadableStream;
    return new Response(body, {
      status: range ? 206 : 200,
      headers: {
        ...headers,
        'Content-Length': String(end - start + 1),
        ...(range ? { 'Content-Range': `bytes ${start}-${end}/${file.size}` } : {}),
      },
    });
  });
}

/** `/api/ext/<id>/*`: static UI and asset files without a process, everything else to the child. */
export function createExtensionProxyRoutes(host: ExtensionHost, runtime?: ExtensionRuntimeManager) {
  const app = new Hono<ComfyStartEnv>();
  if (runtime) runtimeFileRoutes(app, host, runtime);
  app.all('/:id/*', async (c) => {
    const id = c.req.param('id');
    if (!EXTENSION_ID.test(id))
      return c.json({ error: 'Unknown extension', code: 'extension_not_found' }, 404);
    const prefix = `/api/ext/${id}/`;
    const rest = c.req.path.startsWith(prefix) ? c.req.path.slice(prefix.length) : '';
    // Read the path as the child's URL parser does: `search%5Caction` reaches `search/action` too.
    const target = new URL(`http://localhost/${rest}`).pathname;
    if (target.endsWith('/search/action') && !isLocalStudioAction(c.req))
      return c.json({ error: 'Use the local Library controls.' }, 403);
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
