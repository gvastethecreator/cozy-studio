import { serializeCatalogFileMoves } from './catalogFileMoves';
import { errorServerText } from '../../../packages/shared/src/serverMessages';
import { addAbortSignal, Readable } from 'node:stream';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { LIBRARY_ARCHIVE_MAX_BYTES } from '../../../packages/shared/src/libraryArchive';
import {
  exportLibraryArchive,
  importLibraryArchive,
  LibraryArchiveError,
  type LibraryArchiveDependencies,
} from './libraryArchive';

export function createLibraryArchiveRoutes(
  deps: LibraryArchiveDependencies & {
    publishEvent?: (type: string, payload: unknown) => void;
  } = {},
) {
  const routes = new Hono();
  routes.get('/:id/export', async (c) => {
    try {
      const signal = c.req.raw.signal;
      const plan = c.req.query('plan') === '1';
      const confirmOmissions = c.req.query('confirmOmissions');
      const result = await serializeCatalogFileMoves(null, () => {
        signal.throwIfAborted();
        return exportLibraryArchive(c.req.param('id'), deps, { plan, confirmOmissions });
      });
      if ('ready' in result) {
        c.header('Cache-Control', 'no-store');
        if (!result.ready) return c.json(result, plan ? 200 : 409);
        const url = new URL(c.req.url);
        url.searchParams.delete('plan');
        return c.json({ ...result, downloadPath: url.pathname + url.search });
      }
      addAbortSignal(signal, result.stream);
      return new Response(Readable.toWeb(result.stream) as ReadableStream<Uint8Array>, {
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(result.filename).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)}`,
          'X-Archive-Images': String(result.images),
          'X-Archive-Missing': String(result.missing),
          'Access-Control-Expose-Headers':
            'Content-Disposition, X-Archive-Images, X-Archive-Missing',
          'Cache-Control': 'no-store',
        },
      });
    } catch (error) {
      return c.json(
        { error: error instanceof Error ? error.message : 'Archive export failed.' },
        error instanceof LibraryArchiveError ? error.status : 500,
      );
    }
  });
  routes.post('/import', bodyLimit({ maxSize: LIBRARY_ARCHIVE_MAX_BYTES }), async (c) => {
    if (c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/zip')
      return c.json({ error: 'Choose a Library ZIP archive.' }, 400);
    try {
      const bytes = Buffer.from(await c.req.arrayBuffer());
      // The new workspace has fresh ids, but a model file can already belong
      // to another entry. Keep purges out until the new references commit.
      const result = await serializeCatalogFileMoves(null, () =>
        importLibraryArchive(bytes, { name: c.req.query('name') }, deps),
      );
      deps.publishEvent?.('catalog.batch_changed', {
        action: 'import',
        changedCount: result.imported,
        scope: { kind: 'workspace', workspaceId: result.workspace.id },
      });
      return c.json(result, 201);
    } catch (error) {
      return c.json(
        {
          error: error instanceof Error ? error.message : 'Invalid Library archive.',
          errorText: errorServerText(error),
        },
        error instanceof LibraryArchiveError ? error.status : 500,
      );
    }
  });
  return routes;
}
