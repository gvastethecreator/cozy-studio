import { comfyLaunchErrorText } from './extensions/host/comfyLauncher';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Hono, type Context } from 'hono';
import { createComfyServerReader } from './comfyServerState';
import { isLocalStudioAction } from './localApiSecurity';
import { ComfyModelDownloadError, type ComfyModelDownloads } from './comfyModelDownloads';
import { readExternalOutputSourceRegistry } from './outputSources';
import { readComfyConnection } from './providers/comfy/comfyConnection';
import { checkComfyProvider, type ComfyServerFetch } from './providers/comfy/comfyModelCheck';
import { resolveComfyRuntime } from './providers/comfy/comfyRuntime';
import { readCustomWorkflow } from './providers/custom/customComfyWorkflow';
import { listCustomProviderRecords } from './providers/custom/customProviderStore';
import type { ProviderPresetSource } from './customProviderRoutes';
import type { StudioSettingsStorage } from './studioSettingsStore';
import type { ComfyLauncherSummary } from '../../../packages/shared/src/extensionApi/comfyLauncher';
import { serverText, errorServerText } from '../../../packages/shared/src/serverMessages';

/** Bun sets an idle deadline on this request only, after Studio identifies a launcher start. */
export type ComfyStartEnv = { Bindings: { waitForComfyStart?: () => void } };

/** The enabled launcher extension (API 1.6.0), through the extension host. */
export interface ComfyLauncherSource {
  comfyLauncher(): Promise<ComfyLauncherSummary | null>;
  startComfyLauncher(input: { installId?: string }): Promise<unknown>;
  stopComfyStart(): Promise<void>;
  stopComfyServer(handle: string, force: boolean): Promise<'stopped' | 'busy'>;
  holdComfyServer(handle: string): void;
  comfyStartLog(): string | null | Promise<string | null>;
}

/** Detection and, with `probe`, the running server: the same read as the ComfyUI card. */
export function readComfyConnectionFor(
  storage: StudioSettingsStorage,
  libraryDir: string,
  probe: boolean,
) {
  const registeredPaths = new Set(
    readExternalOutputSourceRegistry(storage).sources.map((source) => {
      const resolved = path.resolve(source.path);
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    }),
  );
  return readComfyConnection({ storage, libraryDir, registeredPaths, probe });
}

/** Each ComfyUI provider with the server it uses; the built-in one only when it has an address. */
function comfyProviderServers() {
  const servers = listCustomProviderRecords().flatMap(({ descriptor }) =>
    descriptor.kind === 'comfy-workflow' ? [{ id: descriptor.id, url: descriptor.baseUrl }] : [],
  );
  try {
    return [...servers, { id: 'comfy', url: resolveComfyRuntime(process.env).base }];
  } catch {
    return servers;
  }
}

async function jsonBody(c: Context): Promise<Record<string, unknown>> {
  try {
    const body = (await c.req.json()) as unknown;
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : '');

/** A coded answer for a known error; anything else stays a 500. */
function answer(c: Context, error: unknown) {
  if (error instanceof ComfyModelDownloadError)
    return c.json(
      { error: error.message, code: error.code, errorText: serverText(`download.${error.code}`) },
      error.status,
    );
  const coded = error as {
    status?: number;
    code?: string;
    reason?: string | null;
    message?: string;
  } | null;
  // A launcher's own refusal (`start_failed`) travels as the reason of a host error.
  if (coded?.status && coded.code)
    return c.json(
      {
        error: coded.message,
        code: coded.reason || coded.code,
        errorText: errorServerText(error) ?? comfyLaunchErrorText(coded.reason || coded.code),
      },
      coded.status as 400 | 404,
    );
  throw error;
}

/**
 * `GET /api/comfy/status` (`studio_comfy`): detected installs, the running server, presets from
 * enabled extensions and, for each ComfyUI provider, its missing model files and nodes. It reads
 * only and spends nothing. `launcher` names the enabled extension that starts ComfyUI (API 1.6.0),
 * its started servers and a pending grant card, or is null.
 *
 * `POST /launcher/start` is Create's Start ComfyUI: the launcher extension picks the install and
 * the host starts it. Agents start ComfyUI with that extension's own tools.
 *
 * `GET /server`, `DELETE /launcher/servers/:handle` and `POST /launcher/servers/:handle/hold` serve
 * the status widget, the embedded interface and the state of ComfyUI providers (`offProviders`
 * and `incompleteProviders`, which `studio_providers` also reads): state, the user's Stop of a server Studio started
 * (409 `comfy_busy` until `?force=1`), and no idle stop once the user opened the interface.
 *
 * `POST /launcher/open-log` opens the log of the launcher's failed start on this computer. The
 * server knows the file; the request names none and the answer never holds its path or text.
 *
 * `GET /models` serves the ComfyUI models list of Create and Settings: each preset with its
 * provider, what ComfyUI still lacks, the folder and the free space.
 *
 * The model setup routes serve the setup dialog: the plan, the download the user confirms there,
 * cancel and Open folder. Agents only ask with `POST /setup-requests` (`studio_request_comfy_setup`).
 */
export function createComfyStatusRoutes({
  readConnection,
  presets,
  downloads,
  openFolder,
  launcher,
  fetch: fetchFn = fetch as ComfyServerFetch,
}: {
  readConnection: () => ReturnType<typeof readComfyConnectionFor>;
  presets?: ProviderPresetSource;
  launcher?: ComfyLauncherSource;
  downloads?: ComfyModelDownloads;
  openFolder?: (folder: string) => Promise<void>;
  fetch?: ComfyServerFetch;
}) {
  const routes = new Hono<ComfyStartEnv>();
  const readServer = createComfyServerReader({
    detect: readConnection,
    providers: comfyProviderServers,
    lacksFiles: async (id, signal) => {
      const descriptor = listCustomProviderRecords().find(
        (record) => record.descriptor.id === id,
      )?.descriptor;
      if (descriptor?.kind !== 'comfy-workflow') return false;
      const { code } = await checkComfyProvider(
        descriptor,
        readCustomWorkflow(id),
        fetchFn,
        signal,
      );
      return code === 'comfy_not_running' ? null : code !== 'ready';
    },
    fetch: fetchFn,
  });
  routes.get('/server', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(
      await readServer(
        launcher ? await launcher.comfyLauncher() : null,
        c.req.query('detect') === '1',
      ),
    );
  });
  routes.get('/status', async (c) => {
    c.header('Cache-Control', 'no-store');
    const [{ comfyInstalls, comfy }, presetListings, setupRequest, launcherSummary] =
      await Promise.all([
        readConnection(),
        presets ? presets.listProviderPresets() : Promise.resolve([]),
        downloads ? downloads.readRequest() : Promise.resolve(null),
        launcher ? launcher.comfyLauncher() : Promise.resolve(null),
      ]);
    const download = downloads?.status() ?? null;
    const providers = await Promise.all(
      listCustomProviderRecords()
        .filter((record) => record.descriptor.kind === 'comfy-workflow')
        .map(async ({ descriptor }) => {
          if (descriptor.kind !== 'comfy-workflow') throw new Error('unreachable');
          // Agents never get a key: a keyed server reports what it answers without one.
          const check = await checkComfyProvider(
            descriptor,
            readCustomWorkflow(descriptor.id),
            fetchFn,
          );
          return {
            id: descriptor.id,
            label: descriptor.label,
            baseUrl: descriptor.baseUrl,
            origin: descriptor.origin ?? null,
            code: check.code,
            message: check.message,
            ...(check.choices ? { workflowChoices: check.choices } : {}),
            missingModels: check.models
              .filter((entry) => entry.state === 'missing')
              .map(({ directory, file }) => ({
                name: file.name,
                directory,
                size: file.size ?? null,
                license: file.license ?? null,
                commercial: file.commercial ?? null,
              })),
            missingNodes: check.missingNodes,
          };
        }),
    );
    return c.json({
      server: {
        state: comfy.server.state,
        url: comfy.server.url,
        version: comfy.server.version,
        source: comfy.server.source,
      },
      installs: comfyInstalls.map(({ id, flavor, label, version, status, runningUrl }) => ({
        id,
        flavor,
        label,
        version,
        status,
        runningUrl: runningUrl ?? null,
      })),
      launcher: launcherSummary,
      presets: presetListings.map((listing) => ({
        extensionId: listing.extensionId,
        presetId: listing.presetId,
        labels: listing.labels,
        task: listing.meta?.task ?? null,
        profile: listing.meta?.profile ?? null,
        minVramGb: listing.meta?.minVramGb ?? null,
        license: listing.meta?.license ?? null,
        commercial: listing.meta?.commercial ?? null,
        files: [
          ...(listing.descriptor?.modelFiles ?? []).map((requirement) => {
            const file =
              requirement.files.find((entry) => entry.name === requirement.offer) ??
              requirement.files[0]!;
            return { name: file.name, directory: requirement.directory, size: file.size ?? null };
          }),
          ...(listing.descriptor?.requires?.files ?? []).map((path) => ({
            name: path.slice(path.indexOf('/') + 1),
            directory: path.slice(0, path.indexOf('/')),
            size: null,
          })),
        ],
        issues: listing.issues,
      })),
      providers,
      // Agents see progress and the pending request, never the folder path.
      download: download
        ? {
            providerId: download.providerId,
            state: download.state,
            fileName: download.fileName,
            bytesDone: download.bytesDone,
            totalBytes: download.totalBytes,
            error: download.error,
          }
        : null,
      setupRequest,
    });
  });

  routes.get('/launcher', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ launcher: launcher ? await launcher.comfyLauncher() : null });
  });
  routes.post('/launcher/start', async (c) => {
    if (!launcher)
      return c.json(
        {
          error: 'No extension starts ComfyUI.',
          code: 'launcher_unavailable',
          errorText: serverText('comfyLaunch.launcher_unavailable'),
        },
        404,
      );
    try {
      c.env?.waitForComfyStart?.();
      // After Allow, the start continues with the install the user allowed.
      const installId = text((await jsonBody(c)).installId);
      return c.json({ result: await launcher.startComfyLauncher(installId ? { installId } : {}) });
    } catch (error) {
      // The extension answers with its own general text; the host knows why, in the user's words.
      const failure = (await launcher.comfyLauncher())?.failure;
      if (failure)
        return c.json(
          { error: failure.message, errorText: failure.text, code: 'start_failed' },
          503,
        );
      return answer(c, error);
    }
  });

  routes.delete('/launcher/start', async (c) => {
    if (launcher) await launcher.stopComfyStart();
    return c.json({ launcher: launcher ? await launcher.comfyLauncher() : null });
  });

  routes.post('/launcher/open-log', async (c) => {
    if (!isLocalStudioAction(c.req))
      return c.json(
        {
          error: 'Open the log from Studio on this computer.',
          code: 'local_action_unavailable',
          errorText: serverText('comfyLaunch.localLog'),
        },
        403,
      );
    const file = launcher ? await launcher.comfyStartLog() : null;
    const found = file
      ? await stat(file).then(
          (entry) => entry.isFile(),
          () => false,
        )
      : false;
    if (!file || !found)
      return c.json(
        {
          error: 'The log is no longer there.',
          code: 'log_missing',
          errorText: serverText('comfyLaunch.logGone'),
        },
        404,
      );
    try {
      if (!openFolder) throw new Error('unavailable');
      // The OS opener shows a file in its default app, here a text editor.
      await openFolder(file);
    } catch {
      return c.json(
        {
          error: 'Studio could not open the log.',
          code: 'log_open_failed',
          errorText: serverText('comfyLaunch.logOpenFailed'),
        },
        500,
      );
    }
    return c.json({ ok: true });
  });
  routes.delete('/launcher/servers/:handle', async (c) => {
    if (!launcher)
      return c.json(
        {
          error: 'No extension starts ComfyUI.',
          code: 'launcher_unavailable',
          errorText: serverText('comfyLaunch.launcher_unavailable'),
        },
        404,
      );
    try {
      const result = await launcher.stopComfyServer(
        c.req.param('handle'),
        c.req.query('force') === '1',
      );
      if (result === 'busy')
        return c.json(
          {
            error: 'ComfyUI has work queued or running.',
            code: 'comfy_busy',
            errorText: serverText('comfyLaunch.queueBusy'),
          },
          409,
        );
      return c.json({ launcher: await launcher.comfyLauncher() });
    } catch (error) {
      return answer(c, error);
    }
  });
  routes.post('/launcher/servers/:handle/hold', async (c) => {
    if (!launcher)
      return c.json(
        {
          error: 'No extension starts ComfyUI.',
          code: 'launcher_unavailable',
          errorText: serverText('comfyLaunch.launcher_unavailable'),
        },
        404,
      );
    try {
      launcher.holdComfyServer(c.req.param('handle'));
      return c.json({ launcher: await launcher.comfyLauncher() });
    } catch (error) {
      return answer(c, error);
    }
  });

  if (!downloads) return routes;

  routes.get('/models', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await downloads.list());
  });
  routes.get('/setup/:providerId', async (c) => {
    c.header('Cache-Control', 'no-store');
    try {
      return c.json(
        await downloads.plan(c.req.param('providerId'), c.req.query('installId') || null),
      );
    } catch (error) {
      return answer(c, error);
    }
  });
  routes.post('/setup/:providerId/open-folder', async (c) => {
    try {
      const folder = await downloads.folderOf(
        c.req.param('providerId'),
        text((await jsonBody(c)).installId),
      );
      if (!openFolder)
        return c.json(
          {
            error: 'Opening folders is unavailable.',
            errorText: serverText('download.openFolder'),
          },
          501,
        );
      await openFolder(folder);
      return c.json({ ok: true });
    } catch (error) {
      return answer(c, error);
    }
  });
  routes.get('/downloads', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ download: downloads.status() });
  });
  routes.post('/downloads', async (c) => {
    const body = await jsonBody(c);
    const providerId = text(body.providerId);
    const installId = text(body.installId);
    if (!providerId || !installId)
      return c.json({ error: 'Send providerId and installId.', code: 'invalid_arguments' }, 400);
    try {
      return c.json({ download: await downloads.start(providerId, installId) }, 202);
    } catch (error) {
      return answer(c, error);
    }
  });
  routes.post('/downloads/cancel', async (c) => c.json({ download: await downloads.cancel() }));
  routes.get('/setup-requests', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ request: await downloads.readRequest() });
  });
  routes.post('/setup-requests', async (c) => {
    const body = await jsonBody(c);
    try {
      const request = await downloads.request({
        ...(text(body.providerId) ? { providerId: text(body.providerId) } : {}),
        ...(text(body.extensionId) ? { extensionId: text(body.extensionId) } : {}),
        ...(text(body.presetId) ? { presetId: text(body.presetId) } : {}),
        ...(typeof body.note === 'string' ? { note: body.note } : {}),
      });
      return c.json(
        {
          request,
          message:
            'Studio shows the request in Settings > Providers > Custom providers. The user adds the preset if needed and confirms the download there; nothing downloads until then.',
        },
        201,
      );
    } catch (error) {
      return answer(c, error);
    }
  });
  routes.delete('/setup-requests/:id', async (c) => {
    try {
      await downloads.dismissRequest(c.req.param('id'));
      return c.json({ request: null });
    } catch (error) {
      return answer(c, error);
    }
  });
  return routes;
}
