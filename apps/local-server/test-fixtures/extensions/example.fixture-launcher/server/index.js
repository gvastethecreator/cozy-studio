// Synthetic fixture launcher extension (Extension API 1.6.0). Plain JavaScript with no
// dependencies, so it runs as a built bundle would. It never spawns anything: it asks Studio's
// host through `ctx.comfy`, which builds the command line and owns the process. Its routes let
// tests and demos read installs, start, check and stop, and try what the host must refuse.

export default function defineFixtureLauncher(ctx) {
  const json = (value, status = 200) => Response.json(value, { status });
  const failure = (error) =>
    json({ error: error.message, code: error.code ?? 'failed' }, error.status ?? 409);

  /** Create's Start ComfyUI: the first install the host can start, else the first one. */
  async function start(input) {
    const installs = await ctx.comfy.installs();
    const target = input?.installId
      ? installs.find((install) => install.installId === input.installId)
      : (installs.find((install) => install.startable) ?? installs[0]);
    if (!target) {
      const error = new Error('Studio did not detect a ComfyUI install.');
      error.code = 'unknown_install';
      error.status = 404;
      throw error;
    }
    return ctx.comfy.start(target.installId, input?.options);
  }

  const routes = {
    async fetch(request) {
      const url = new URL(request.url);
      const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
      try {
        switch (`${request.method} ${url.pathname}`) {
          case 'GET /installs':
            return json({ installs: await ctx.comfy.installs() });
          case 'POST /start':
            return json(await start(body));
          case 'GET /status':
            return json({ server: await ctx.comfy.status(url.searchParams.get('handle')) });
          case 'POST /stop':
            await ctx.comfy.stop(body.handle);
            return json({ stopped: true });
          default:
            return json({ error: 'Not found' }, 404);
        }
      } catch (error) {
        return failure(error);
      }
    },
  };

  return { routes, comfyLauncher: { start } };
}
