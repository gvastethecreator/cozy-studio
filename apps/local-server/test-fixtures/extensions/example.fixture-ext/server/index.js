// Synthetic fixture code extension (ADR 0016). Plain JavaScript with no dependencies, so it runs
// as a built bundle would. It exercises routes (JSON, binary, streaming, request bodies), ctx
// calls, a refused permission, a tool, events, storage, a helper process and a crash.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

let helper = null;
let lingers = false;

export default function defineFixtureServer(ctx) {
  const json = (value, status = 200) => Response.json(value, { status });
  const routes = {
    async fetch(request) {
      const url = new URL(request.url);
      const route = `${request.method} ${url.pathname}`;
      switch (route) {
        case 'GET /hello':
          return json({
            id: ctx.id,
            version: ctx.version,
            apiVersion: ctx.apiVersion,
            permissions: ctx.permissions,
            base: request.headers.get('x-cozy-extension-base'),
          });
        case 'GET /binary':
          return new Response(
            Uint8Array.from({ length: 256 }, (_, index) => index),
            {
              headers: { 'content-type': 'application/octet-stream' },
            },
          );
        case 'GET /stream': {
          const encoder = new TextEncoder();
          let sent = 0;
          return new Response(
            new ReadableStream({
              async pull(controller) {
                await Bun.sleep(30);
                controller.enqueue(encoder.encode(`chunk-${sent}\n`));
                sent += 1;
                if (sent === 3) controller.close();
              },
            }),
            { headers: { 'content-type': 'text/plain; charset=utf-8' } },
          );
        }
        case 'POST /echo':
          return new Response(await request.arrayBuffer(), {
            headers: {
              'content-type': request.headers.get('content-type') ?? 'application/octet-stream',
            },
          });
        case 'GET /workspaces':
          return json({ workspaces: await ctx.catalog.workspaces() });
        case 'POST /image-round-trip':
          try {
            const png = await ctx.images.process({
              op: 'encode',
              format: 'png',
              source: { width: 1, height: 1, rgba: new Uint8Array([255, 0, 0, 255]) },
            });
            const { width, height, rgba } = await ctx.images.process({
              op: 'readRgba',
              source: { file: png.file },
            });
            const copy = await ctx.images.process({
              op: 'analysisCopy',
              source: { file: png.file },
              maxEdge: 64,
            });
            return json({
              width,
              height,
              mimeType: png.mimeType,
              rgba: Array.from(rgba),
              analysis: copy.bytes instanceof Uint8Array && copy.mimeType,
              source: await ctx.catalog.source('sample'),
            });
          } catch (error) {
            return json({ refused: true, code: error.code, message: error.message });
          }
        case 'GET /organize-denied':
          try {
            await ctx.catalog.organize({ workspaceId: 'default', imageIds: [] });
            return json({ refused: false });
          } catch (error) {
            return json({ refused: true, code: error.code, message: error.message });
          }
        case 'GET /settings':
          return json(await ctx.settings.get());
        case 'POST /settings':
          await ctx.settings.set(await request.json());
          return json({ saved: true });
        case 'GET /storage': {
          writeFileSync(ctx.storage.file('visits.txt'), new Date().toISOString());
          return json({ wrote: 'visits.txt' });
        }
        case 'GET /emit':
          ctx.events.emit('ping', { at: Date.now() });
          return json({ emitted: `ext.${ctx.id}.ping` });
        case 'GET /helper': {
          if (!helper) {
            helper = Bun.spawn(
              [process.execPath, fileURLToPath(new URL('./helper.js', import.meta.url))],
              { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
            );
          }
          return json({ pid: helper.pid, childPid: process.pid });
        }
        case 'POST /linger':
          lingers = true;
          return json({ lingers });
        case 'POST /crash':
          setTimeout(() => process.exit(3), 20);
          return json({ crashing: true });
        default:
          return json({ error: 'Not found' }, 404);
      }
    },
  };
  return {
    routes,
    tools: {
      fixture_echo: (args) => {
        if (args.message === 'timeout' || args.message === 'too_large')
          throw Object.assign(new Error('Refused'), {
            code: args.message,
            status: args.message === 'timeout' ? 408 : 413,
            details: { limit: 10 },
          });
        return { echo: args };
      },
    },
    async stop() {
      helper?.kill();
      helper = null;
      // A slow stop that still asks Studio for data.
      for (let call = 0; lingers && call < 5; call += 1) {
        await ctx.catalog.workspaces().catch(() => undefined);
        await Bun.sleep(20);
      }
    },
  };
}
